# Definitions/binding only; no product action and no admission ledger requirement.
$R17Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R17Config.run -cne 'full17-20261116-01' -or $R17Config.round -ne 17 -or $R17Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第17次'){throw 'R17_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R17Config.guestRunDir.TrimEnd('\')){throw 'R17_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R17Config.install -or $Install -ine $R17Config.install -or $Bundle -ine $R17Config.bundle){throw 'R17_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R17Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R17_DIGEST_UNBOUND '+$pin.Name)}}
