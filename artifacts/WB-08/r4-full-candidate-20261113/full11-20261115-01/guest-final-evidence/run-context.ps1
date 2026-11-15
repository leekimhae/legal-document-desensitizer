# Definitions/binding only; no product action and no admission ledger requirement.
$R11Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R11Config.run -cne 'full11-20261115-01' -or $R11Config.round -ne 11 -or $R11Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第11次'){throw 'R11_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R11Config.guestRunDir.TrimEnd('\')){throw 'R11_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R11Config.install -or $Install -ine $R11Config.install -or $Bundle -ine $R11Config.bundle){throw 'R11_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R11Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R11_DIGEST_UNBOUND '+$pin.Name)}}
