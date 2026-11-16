# Definitions/binding only; no product action and no admission ledger requirement.
$R15Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R15Config.run -cne 'full15-20261116-01' -or $R15Config.round -ne 15 -or $R15Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第15次'){throw 'R15_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R15Config.guestRunDir.TrimEnd('\')){throw 'R15_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R15Config.install -or $Install -ine $R15Config.install -or $Bundle -ine $R15Config.bundle){throw 'R15_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R15Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R15_DIGEST_UNBOUND '+$pin.Name)}}
