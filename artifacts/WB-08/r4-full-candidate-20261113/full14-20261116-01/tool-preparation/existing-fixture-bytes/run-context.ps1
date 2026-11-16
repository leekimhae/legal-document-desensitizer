# Definitions/binding only; no product action and no admission ledger requirement.
$R14Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R14Config.run -cne 'full14-20261116-01' -or $R14Config.round -ne 14 -or $R14Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第14次'){throw 'R14_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R14Config.guestRunDir.TrimEnd('\')){throw 'R14_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R14Config.install -or $Install -ine $R14Config.install -or $Bundle -ine $R14Config.bundle){throw 'R14_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R14Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R14_DIGEST_UNBOUND '+$pin.Name)}}
