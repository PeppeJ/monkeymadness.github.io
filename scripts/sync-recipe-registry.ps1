<#
.SYNOPSIS
  Uploads the Recipe Registry addon's saved data to the Monkey Madness site, so the Professions page
  shows who knows which recipe. Only uploads when the file has changed since the last upload.

.DESCRIPTION
  First time (in PowerShell):
      powershell -ExecutionPolicy Bypass -File sync-recipe-registry.ps1 -Install

  -Install    asks for a GitHub token once (stored encrypted for your Windows user only), copies this script to
              %LOCALAPPDATA%\MonkeyMadness, and adds a Windows scheduled task that runs it when you log in and
              every 2 hours. Then it runs an upload straight away.
  -Uninstall  removes the scheduled task, the stored token and the copied script.
  -Force      uploads even if the file hasn't changed.
  -Path       use this RecipeRegistry_Forever.lua instead of finding it automatically.
  -SetToken   replace the stored GitHub token (for example when it expires).

  The token needs access to only this repository, with "Contents: Read and write".
  Everything the script does is written to %LOCALAPPDATA%\MonkeyMadness\sync.log.
#>
[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$Force,
  [switch]$SetToken,
  [string]$Path
)

$ErrorActionPreference = "Stop"
$Repo       = "PeppeJ/monkeymadness.github.io"
$Branch     = "main"
$Target     = "raw/RecipeRegistry_Forever.lua"
$TaskName   = "Monkey Madness - Recipe Registry sync"
$Home2      = Join-Path $env:LOCALAPPDATA "MonkeyMadness"
$TokenFile  = Join-Path $Home2 "github-token.txt"
$StateFile  = Join-Path $Home2 "last-sync.txt"
$LogFile    = Join-Path $Home2 "sync.log"
$ScriptCopy = Join-Path $Home2 "sync-recipe-registry.ps1"
$WowRoots   = @(
  "${env:ProgramFiles(x86)}\World of Warcraft\_forever_",
  "$env:ProgramFiles\World of Warcraft\_forever_",
  "C:\World of Warcraft\_forever_", "D:\World of Warcraft\_forever_", "E:\World of Warcraft\_forever_"
)

New-Item -ItemType Directory -Force -Path $Home2 | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Log([string]$msg) {
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Add-Content -Path $LogFile -Value $line
  Write-Host $msg
}

function Read-Token {
  if (-not (Test-Path $TokenFile)) { return $null }
  $secure = Get-Content $TokenFile | ConvertTo-SecureString      # DPAPI: only this Windows user can read it
  return [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

function Save-Token {
  Write-Host ""
  Write-Host "Paste a GitHub fine-grained token with access to $Repo only, permission 'Contents: Read and write'."
  Write-Host "Create one at https://github.com/settings/personal-access-tokens/new"
  $secure = Read-Host "Token" -AsSecureString
  if ($secure.Length -lt 20) { throw "That doesn't look like a token." }
  $secure | ConvertFrom-SecureString | Set-Content $TokenFile
  Log "Token saved (encrypted for $env:USERNAME)."
}

function Find-AddonFile {
  if ($Path) { if (Test-Path $Path) { return Get-Item $Path } else { throw "File not found: $Path" } }
  $found = foreach ($root in $WowRoots) {
    if (Test-Path "$root\WTF\Account") {
      Get-ChildItem "$root\WTF\Account\*\SavedVariables\RecipeRegistry_Forever.lua" -ErrorAction SilentlyContinue
    }
  }
  $newest = $found | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $newest) { throw "Couldn't find RecipeRegistry_Forever.lua. Run with -Path ""<full path to the file>""." }
  return $newest
}

function Invoke-GitHub([string]$Method, [string]$Url, $Body, [string]$Token) {
  $headers = @{ Authorization = "Bearer $Token"; Accept = "application/vnd.github+json"; "User-Agent" = "MonkeyMadness-RecipeSync"; "X-GitHub-Api-Version" = "2022-11-28" }
  if ($Body) {
    return Invoke-RestMethod -Method $Method -Uri $Url -Headers $headers -ContentType "application/json" -Body ($Body | ConvertTo-Json -Compress)
  }
  return Invoke-RestMethod -Method $Method -Uri $Url -Headers $headers
}

function Sync {
  $token = Read-Token
  if (-not $token) { throw "No token stored yet. Run the script with -Install (or -SetToken) first." }

  $file = Find-AddonFile
  $hash = (Get-FileHash $file.FullName -Algorithm SHA256).Hash
  $last = if (Test-Path $StateFile) { (Get-Content $StateFile -Raw).Trim() } else { "" }
  if ($hash -eq $last -and -not $Force) { Log "No change since the last upload ($($file.LastWriteTime))."; return }

  $api = "https://api.github.com/repos/$Repo/contents/$Target"
  $sha = $null
  try { $sha = (Invoke-GitHub GET "$api`?ref=$Branch" $null $token).sha } catch { }   # usually gone: the import deletes it

  $body = @{
    message = "Recipe Registry upload from $env:COMPUTERNAME"
    content = [Convert]::ToBase64String([IO.File]::ReadAllBytes($file.FullName))
    branch  = $Branch
  }
  if ($sha) { $body.sha = $sha }
  try {
    Invoke-GitHub PUT $api $body $token | Out-Null
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    if ($code -eq 401) { throw "GitHub refused the token (expired or wrong). Run the script with -SetToken." }
    if ($code -eq 403 -or $code -eq 404) { throw "The token can't write to $Repo. It needs 'Contents: Read and write' on that repository." }
    throw
  }
  Set-Content $StateFile $hash
  Log ("Uploaded {0} ({1:N0} KB, saved {2}). The site updates in a minute or two." -f $file.Name, ($file.Length / 1KB), $file.LastWriteTime)
}

try {
  if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Remove-Item $TokenFile, $StateFile, $ScriptCopy -ErrorAction SilentlyContinue
    Write-Host "Removed the scheduled task, stored token and script copy. The log stays in $Home2."
    return
  }

  if ($SetToken) { Save-Token }

  if ($Install) {
    if (-not (Test-Path $TokenFile)) { Save-Token }
    if ($PSCommandPath -ne $ScriptCopy) { Copy-Item $PSCommandPath $ScriptCopy -Force }
    $action   = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptCopy`""
    $atLogon  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $repeat   = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddHours(1) -RepetitionInterval (New-TimeSpan -Hours 2)
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($atLogon, $repeat) -Settings $settings `
      -Description "Uploads the Recipe Registry addon data to the Monkey Madness site when it has changed." -Force | Out-Null
    Log "Scheduled task '$TaskName' installed: runs at log-in and every 2 hours."
    $Force = $true
  }

  Sync
} catch {
  Log "Error: $($_.Exception.Message)"
  if (-not $Install -and -not $SetToken) { exit 1 }
}
