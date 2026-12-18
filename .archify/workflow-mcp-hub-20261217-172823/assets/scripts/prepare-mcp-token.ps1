<#
.SYNOPSIS
Prepare a local MCP token file and Windows user environment variable for this repo.

.DESCRIPTION
Fetches the token from host 150 over SSH without printing its value, saves it to
%USERPROFILE%\.config\mcp-hub\<service>.token with a restricted ACL, and sets
the matching user-level environment variable.

.EXAMPLE
powershell -NoProfile -ExecutionPolicy Bypass -File .\prepare-mcp-token.ps1 -Service mysql -SshAlias company-test-01
powershell -NoProfile -ExecutionPolicy Bypass -File .\prepare-mcp-token.ps1 -Service skywalking -SshAlias company-test-01
#>
[CmdletBinding()]
param(
  [ValidateSet('mysql', 'skywalking')]
  [string]$Service = 'mysql',
  [string]$SshAlias
)

$ErrorActionPreference = 'Stop'

if (-not $SshAlias) {
  $SshAlias = Read-Host 'SSH alias for host 150 (for example company-test-01)'
}
if (-not $SshAlias -or $SshAlias.Trim().Length -eq 0) {
  throw 'SSH alias is required.'
}
$SshAlias = $SshAlias.Trim()

$ssh = Get-Command ssh.exe -ErrorAction SilentlyContinue
if (-not $ssh) {
  $candidate = Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe'
  if (Test-Path -LiteralPath $candidate) {
    $sshPath = $candidate
  } else {
    throw 'ssh.exe was not found. Install OpenSSH Client or add it to PATH.'
  }
} else {
  $sshPath = $ssh.Source
}

$specs = @{
  mysql = @{
    EnvName = 'MYSQL_MCP_TOKEN'
    LocalFile = 'mysql.token'
    RemoteCommand = "sed -n 's|^MYSQL_MCP_AUTH_TOKEN=||p' /home/data/mcp-hub/.env | tr ',' '\n' | sed '/^$/d' | head -n 1"
    SourceNote = '/home/data/mcp-hub/.env (MYSQL_MCP_AUTH_TOKEN)'
  }
  skywalking = @{
    EnvName = 'SKYWALKING_MCP_TOKEN'
    LocalFile = 'skywalking-mcp.token'
    RemoteCommand = 'cat /home/data/skw/.mcp-viewer-token'
    SourceNote = '/home/data/skw/.mcp-viewer-token'
  }
}
$spec = $specs[$Service]

$tokenDir = Join-Path $env:USERPROFILE '.config\mcp-hub'
New-Item -ItemType Directory -Force -Path $tokenDir | Out-Null
$tokenFile = Join-Path $tokenDir $spec.LocalFile

Write-Host "Service : $Service"
Write-Host "Source  : $($spec.SourceNote) on '$SshAlias'"
Write-Host 'Fetching token over SSH (value will not be printed)...'

$remoteOutput = & $sshPath -o BatchMode=yes -o ConnectTimeout=10 $SshAlias $spec.RemoteCommand 2>$null
if ($LASTEXITCODE -ne 0) {
  throw "SSH command failed for alias '$SshAlias'. Check the SSH alias, key login, network, and remote file permissions."
}

$token = (($remoteOutput | Out-String) -replace "`r", '').Trim()
if (-not $token) {
  throw "Remote token is empty ($($spec.SourceNote)). Check that the service is deployed and the key is readable on host 150."
}
if ($token -match '\s') {
  throw "Remote token contains whitespace. Check $($spec.SourceNote) format on host 150."
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($tokenFile, $token, $utf8NoBom)

$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls $tokenFile /inheritance:r /grant:r "${currentUser}:(R)" /grant:r '*S-1-5-18:(R)' | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Warning "icacls failed; verify the ACL on $tokenFile manually."
}

[Environment]::SetEnvironmentVariable($spec.EnvName, $token, 'User')

Write-Host ''
Write-Host "Saved token to : $tokenFile (length: $($token.Length), ACL: current user + SYSTEM)"
Write-Host "Set user env   : $($spec.EnvName) (value not printed)"
Write-Host ''
Write-Host 'Next steps:'
Write-Host '  1. Restart Magpie and the target agent (Hermes / Codex) so they inherit the user environment variable.'
Write-Host '  2. Keep the SSH tunnel running for HTTP MCP services (MySQL :18084 / SkyWalking :18082).'
Write-Host '  3. Do not copy the token value into chats, logs, or repository files.'
