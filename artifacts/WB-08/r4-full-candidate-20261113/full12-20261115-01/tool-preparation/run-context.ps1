# Definitions/binding only; no product action and no admission ledger requirement.
$R12Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R12Config.run -cne 'full12-20261115-01' -or $R12Config.round -ne 12 -or $R12Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第12次'){throw 'R12_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R12Config.guestRunDir.TrimEnd('\')){throw 'R12_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R12Config.install -or $Install -ine $R12Config.install -or $Bundle -ine $R12Config.bundle){throw 'R12_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R12Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R12_DIGEST_UNBOUND '+$pin.Name)}}
