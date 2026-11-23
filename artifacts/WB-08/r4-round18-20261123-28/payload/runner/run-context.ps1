# Definitions/binding only; no product action and no admission ledger requirement.
$R18Config=[IO.File]::ReadAllText((Join-Path $RunDir 'run-config.json'))|ConvertFrom-Json
if($R18Config.run -cne 'r4-round18-20261123-28' -or $R18Config.round -ne 18 -or $R18Config.outputName -cne 'WB08-R4-Round18-20261123-28'){throw 'R18_RUN_CONFIGURATION_DIFFERS'}
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -ine $R18Config.guestRunDir.TrimEnd('\')){throw 'R18_GUEST_RUN_DIRECTORY_DIFFERS'}
if(!$R18Config.install -or $Install -ine $R18Config.install -or $Bundle -ine $R18Config.bundle){throw 'R18_INSTALL_OR_BUNDLE_UNBOUND'}
foreach($pin in $R18Config.digests.PSObject.Properties){if($pin.Value -cnotmatch '^[a-f0-9]{64}$'){throw ('R18_DIGEST_UNBOUND '+$pin.Name)}}
