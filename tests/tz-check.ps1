# Run the whole test suite under five device time zones; every one must pass.
# Usage: powershell -File tests/tz-check.ps1   (ASCII only: Windows PowerShell 5.1 reads BOM-less files as ANSI)
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$fail = 0
foreach ($tz in 'America/Los_Angeles', 'Europe/London', 'Pacific/Kiritimati', 'UTC', 'Asia/Seoul') {
  $env:TZ = $tz
  $out = node --test 2>&1 | Out-String
  $code = $LASTEXITCODE
  $pass = [regex]::Match($out, 'pass (\d+)').Groups[1].Value
  $bad = [regex]::Match($out, 'fail (\d+)').Groups[1].Value
  Write-Output ("{0,-22} pass {1} / fail {2}" -f $tz, $pass, $bad)
  if ($code -ne 0 -or $bad -ne '0') { $fail++ }
}
Remove-Item Env:TZ
Pop-Location
if ($fail -gt 0) { Write-Output "FAILED in $fail time zone(s)"; exit 1 }
Write-Output 'OK: all 5 time zones pass'
