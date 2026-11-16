# Definitions/binding only; no product action and no admission ledger requirement.
$R16Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R16Config.run -cne 'full16-20261116-01' -or $R16Config.round -ne 16 -or $R16Config.outputName -cne 'WB08虚拟机输出-R4-20261113-第16次'){throw 'R16_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R16Config.guestRunDir.TrimEnd('\')){throw 'R16_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R16Config.install -or $Install -ine $R16Config.install -or $Bundle -ine $R16Config.bundle){throw 'R16_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R16Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R16_DIGEST_UNBOUND '+$pin.Name)}}
