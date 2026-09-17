# Hold one file open with FILE_SHARE_NONE for as long as this process lives.
#
# This is how the "antivirus interception" scenario gets a *real* condition: an
# anti-virus scanner that has opened a file for inspection denies sharing while
# it reads, and every other process in the system sees ERROR_SHARING_VIOLATION
# (Win32 32) on the same path.  The measured product never learns that the other
# process is a scanner; it only has to behave correctly when the operating system
# refuses it, so reproducing the refusal is enough to measure it - and unlike a
# mock, the refusal comes from the kernel.
#
# Takes ASCII paths only: the holder is the one component whose arguments cross a
# command line that Windows may re-encode, and a scenario about path handling is
# not the place to add a second variable.
param(
  [Parameter(Mandatory = $true)][string]$Target,
  [Parameter(Mandatory = $true)][string]$Ready,
  [Parameter(Mandatory = $true)][string]$Release,
  [int]$MaxSeconds = 90
)

$stream = [IO.File]::Open($Target, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None)
try {
  [IO.File]::WriteAllText($Ready, 'ready')
  $deadline = (Get-Date).AddSeconds($MaxSeconds)
  while (-not (Test-Path -LiteralPath $Release) -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 100
  }
} finally {
  $stream.Dispose()
}
