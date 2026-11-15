# Definitions/binding only; no product action and no admission ledger requirement.
$R13Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R13Config.run -cne 'full13-20261115-01' -or $R13Config.round -ne 13 -or $R13Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第13次'){throw 'R13_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R13Config.guestRunDir.TrimEnd('\')){throw 'R13_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R13Config.install -or $Install -ine $R13Config.install -or $Bundle -ine $R13Config.bundle){throw 'R13_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R13Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R13_DIGEST_UNBOUND '+$pin.Name)}}
