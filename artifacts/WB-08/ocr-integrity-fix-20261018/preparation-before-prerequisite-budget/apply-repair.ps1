param([switch]$DefinitionsOnly, [string]$TestInstallRoot, [int]$TestFailureAfterWrite=0)
$ErrorActionPreference='Stop'
$repairPaths=@('tools/mineru/integrity.py','out/native/MineruHost.exe','start-portable.cmd','自检.cmd','使用说明.txt','便携清单.json')
$prerequisitePaths=@('.runtime/mineru-3.4.5-cpu/python/python.exe','.runtime/mineru-3.4.5-cpu/python/python312._pth','.runtime/python/python.exe','.runtime/python/python312._pth','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-Bm_jXmpm.js','out/main/chunks/window-CRgHVNod.js','out/main/index.js','out/native/PathBroker.exe','out/native/SecretPrompt.exe','out/native/SidecarHost.exe','out/preload/index.js','out/renderer/assets/index-pw1gFk_b.css','out/renderer/assets/index-uxeVokJN.js','out/renderer/assets/styles-ByVS3RDp.css','out/renderer/assets/styles-CMEvOzeT.js','out/renderer/index.html','package.json','python-core/desensitizer_core/__main__.py','python-core/desensitizer_core/markitdown_adapter.py','python-core/desensitizer_core/markitdown_runtime.py','python-core/desensitizer_core/mineru_adapter.py','python-core/desensitizer_core/mineru_ocr.py','python-core/desensitizer_core/mineru_scored.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/ocr_quality.py','python-core/desensitizer_core/publish/__init__.py','python-core/desensitizer_core/publish/agent_access.py','python-core/desensitizer_core/publish/agent_index.py','python-core/desensitizer_core/publish/atomic_release.py','python-core/desensitizer_core/publish/final_text.py','python-core/desensitizer_core/publish/publication_v2.py','python-core/desensitizer_core/publish/release_allowlist.py','python-core/desensitizer_core/publish/safe_markdown.py','python-core/desensitizer_core/publish/signature_v2.py','python-core/desensitizer_core/publish/windows_acl.py','python-core/desensitizer_core/sensitive/__init__.py','python-core/desensitizer_core/sensitive/audit.py','python-core/desensitizer_core/sensitive/batch.py','python-core/desensitizer_core/sensitive/categories.py','python-core/desensitizer_core/sensitive/checked_io.py','python-core/desensitizer_core/sensitive/container.py','python-core/desensitizer_core/sensitive/context.py','python-core/desensitizer_core/sensitive/decisions.py','python-core/desensitizer_core/sensitive/folding.py','python-core/desensitizer_core/sensitive/manual.py','python-core/desensitizer_core/sensitive/migration_v2.py','python-core/desensitizer_core/sensitive/passphrase.py','python-core/desensitizer_core/sensitive/preview.py','python-core/desensitizer_core/sensitive/recovery.py','python-core/desensitizer_core/sensitive/regions.py','python-core/desensitizer_core/sensitive/resolution.py','python-core/desensitizer_core/sensitive/review.py','python-core/desensitizer_core/sensitive/rules/__init__.py','python-core/desensitizer_core/sensitive/rules/_checks.py','python-core/desensitizer_core/sensitive/rules/_claim.py','python-core/desensitizer_core/sensitive/rules/_entity.py','python-core/desensitizer_core/sensitive/rules/_evidence.py','python-core/desensitizer_core/sensitive/rules/_lexicon.py','python-core/desensitizer_core/sensitive/rules/account.py','python-core/desensitizer_core/sensitive/rules/address.py','python-core/desensitizer_core/sensitive/rules/bank_card.py','python-core/desensitizer_core/sensitive/rules/case_number.py','python-core/desensitizer_core/sensitive/rules/court.py','python-core/desensitizer_core/sensitive/rules/credit_code.py','python-core/desensitizer_core/sensitive/rules/email.py','python-core/desensitizer_core/sensitive/rules/id_card.py','python-core/desensitizer_core/sensitive/rules/name.py','python-core/desensitizer_core/sensitive/rules/organization.py','python-core/desensitizer_core/sensitive/rules/phone.py','python-core/desensitizer_core/sensitive/rules/plate.py','python-core/desensitizer_core/sensitive/scan.py','python-core/desensitizer_core/sensitive/signature.py','python-core/desensitizer_core/sensitive/source_binding.py','python-core/desensitizer_core/sensitive/unicode_text.py','python-core/desensitizer_core/sensitive/vault.py','python-core/desensitizer_core/sensitive/verify.py','python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/stdio_runtime.py','references/licenses/T00.2-license-baseline.json','references/markitdown/runtime-lock.json','references/mineru/acquisition.json','references/mineru/advisory-policy.json','references/mineru/licenses/cobble/BSD-2-Clause-template.txt','references/mineru/licenses/cobble/UPSTREAM-README.rst','references/mineru/licenses/et-xmlfile/LICENCE.python','references/mineru/licenses/et-xmlfile/LICENCE.rst','references/mineru/licenses/flatbuffers/LICENSE','references/mineru/licenses/loguru/LICENSE','references/mineru/licenses/magika/LICENSE','references/mineru/licenses/mineru-model/Apache-2.0.txt','references/mineru/licenses/mineru-model/UPSTREAM-README.md','references/mineru/licenses/mineru/Apache-2.0.txt','references/mineru/licenses/mineru/LICENSE.md','references/mineru/licenses/openpyxl/LICENCE.rst','references/mineru/licenses/tokenizers/LICENSE','references/mineru/ocr-policy.json','references/mineru/offline-bundle.json','references/mineru/README.md','references/mineru/runtime-lock.json','references/mineru/sbom.cdx.json','references/mineru/supplemental-licenses.json','references/mineru/vulnerability-review.json','references/runtime/python-3.12.10-embed-amd64.files.json','runtime/electron/electron.exe','tools/mineru/model_policy.py','tools/portable-start.mjs')
$baseZipHash='9e577beceb8071de2dbe11f48df9c62dfefeff2e1afa0ee868703f9bdb598f3f'
$verificationScope='six-existing-package-files-after-batch-ux-6f493677'
function Assert-RepairPlain([string]$Path) {
 $full=[IO.Path]::GetFullPath($Path)
 while($full){if(Test-Path -LiteralPath $full){if((Get-Item -LiteralPath $full -Force).Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'PATH_REPARSE'}};$parent=[IO.Path]::GetDirectoryName($full);if($parent-eq$full){break};$full=$parent}
}
function Get-RepairHash([string]$Path) {
 $stream=[IO.File]::OpenRead($Path);$hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose();$stream.Dispose()}
}
function Assert-RepairFile([string]$Path,$Fingerprint) {
 Assert-RepairPlain $Path
 if(-not(Test-Path -LiteralPath $Path -PathType Leaf)){throw 'FILE_MISSING'}
 if((Get-Item -LiteralPath $Path).Length-ne$Fingerprint.bytes-or(Get-RepairHash $Path)-cne$Fingerprint.sha256){throw 'HASH_MISMATCH'}
}
function Test-RepairFile([string]$Path,$Fingerprint) {
 Assert-RepairPlain $Path
 return (Test-Path -LiteralPath $Path -PathType Leaf)-and(Get-Item -LiteralPath $Path).Length-eq$Fingerprint.bytes-and(Get-RepairHash $Path)-ceq$Fingerprint.sha256
}
function Assert-RepairShape($Value,[string[]]$Names) {
 if($null-eq$Value-or$Value-isnot[pscustomobject]){throw 'CONTRACT_INVALID'}
 $actual=@($Value.PSObject.Properties|ForEach-Object{$_.Name})
 if($actual.Count-ne$Names.Count){throw 'CONTRACT_INVALID'}
 foreach($name in $actual){if($Names-cnotcontains$name){throw 'CONTRACT_INVALID'}}
}
function Assert-RepairFingerprint($Value) {
 Assert-RepairShape $Value @('bytes','sha256')
 if(($Value.bytes-isnot[int]-and$Value.bytes-isnot[long])-or$Value.bytes-lt0-or$Value.bytes-gt33554432-or$Value.sha256-isnot[string]-or$Value.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'CONTRACT_INVALID'}
}
function Get-RepairBase {
 return @{
  'tools/mineru/integrity.py'=@{bytes=12730;sha256='2837a384312b7795c1b38a8b1df20399fb913af5638f70bd7f506c2c6a194c95'}
  'out/native/MineruHost.exe'=@{bytes=66560;sha256='e10148c8d5ce5ae7317c3cb25a6a450f703ee4771dfa389a440eb5dafb6cb06f'}
  'start-portable.cmd'=@{bytes=295;sha256='f907c07fdb24dabfc3749d738777db661523ae240ec776d3f36444811819a1c6'}
  '自检.cmd'=@{bytes=312;sha256='71fb8417bb1ee01cc433faf192d1d883d3c0d322f7e12d348cdc1e3042f894c3'}
  '使用说明.txt'=@{bytes=2406;sha256='ec71cb363ab6dd45bc5ae7d84ab10d17c1a473792a388ce52ad8dcf414fbba44'}
  '便携清单.json'=@{bytes=7230988;sha256='19b29689ebefab57b991ad1606f97f1a9df7b153b598a064abbf0b39e56a1173'}
 }
}
function Get-RepairPrerequisiteBase {
 return @{
  '.runtime/mineru-3.4.5-cpu/python/python.exe'=@{bytes=104952;sha256='4d6f5f81a4bca11191c4c7c6b43632694d0a4ce74e068619d8fdc161d469859a'}
  '.runtime/mineru-3.4.5-cpu/python/python312._pth'=@{bytes=80;sha256='2820f241bc9d6810d4db21c21cca3845799367fbdf0199620fb37c86a74b945c'}
  '.runtime/python/python.exe'=@{bytes=104952;sha256='4d6f5f81a4bca11191c4c7c6b43632694d0a4ce74e068619d8fdc161d469859a'}
  '.runtime/python/python312._pth'=@{bytes=80;sha256='2820f241bc9d6810d4db21c21cca3845799367fbdf0199620fb37c86a74b945c'}
  'out/main/chunks/acceptance-material-DlOrjlWm.js'=@{bytes=1675;sha256='7571c1ae91dbe8dd4d73e05a4b8e2482d0805b6678d2806be22a561c0719fc03'}
  'out/main/chunks/acceptance-ocr-Bm_jXmpm.js'=@{bytes=5165;sha256='8574dabe8bbf5df0eb9f95e8550437d6cdead15e8050b32567bedce1069f618c'}
  'out/main/chunks/window-CRgHVNod.js'=@{bytes=1327909;sha256='9b02af1f5e876c9fef7633a84e5463dc88539f88841f3e89e34915962d3dbbd5'}
  'out/main/index.js'=@{bytes=1958;sha256='3f9b185118be24dca0dd701755eed154100c7521b212b9851f56bae075e2ef5b'}
  'out/native/PathBroker.exe'=@{bytes=41984;sha256='fbd0b30b6b852a87c33b00ec00e5ca394ca6853f02598d1f66d4c9fc4dce307f'}
  'out/native/SecretPrompt.exe'=@{bytes=10752;sha256='f2375485b2ebbf0d8b9a2f5600f747ff9e7fc9991faf231b6a81e449d672b43e'}
  'out/native/SidecarHost.exe'=@{bytes=78336;sha256='8a98890c2f2cc5d5ce84db2f64f8633339b2cc5f40a4259b9a4bc3558a4f094e'}
  'out/preload/index.js'=@{bytes=548847;sha256='3b05e25726bf5e2effbb59fd97132a7ed565a11a9bdfaaf4bf9727370946fc77'}
  'out/renderer/assets/index-pw1gFk_b.css'=@{bytes=15894;sha256='6866dd2965aa7bc155a7b6ee8a71a0091a686772eccb5d6850e6a712bc8743d0'}
  'out/renderer/assets/index-uxeVokJN.js'=@{bytes=480367;sha256='d82df296af9e5eac808455d218cdec197c6852af34078bc8f6d029a1d609570d'}
  'out/renderer/assets/styles-ByVS3RDp.css'=@{bytes=25110;sha256='b8a6959e26ea47d7ffe6ed29d86aecc824ed861a215474faf0a28eb77bfb27e1'}
  'out/renderer/assets/styles-CMEvOzeT.js'=@{bytes=749769;sha256='59617a110388743cd4c214165074c8dcb454873be8d6b7aa5a1788dded9608ed'}
  'out/renderer/index.html'=@{bytes=672;sha256='c9ed2763e6f55f027c25567b11027dbb7de4dc1767e69e7032e5082ceaf44b7e'}
  'package.json'=@{bytes=183;sha256='0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75'}
  'python-core/desensitizer_core/__main__.py'=@{bytes=458;sha256='b1e79206e987003bb51d0e28d440f0e81c7c90a00883b3ffddcc6c0159696d81'}
  'python-core/desensitizer_core/markitdown_adapter.py'=@{bytes=17169;sha256='1c0485b250fd7737a66d30c107b66b6778fd670e9b970bb1500bb7fc01a5038e'}
  'python-core/desensitizer_core/markitdown_runtime.py'=@{bytes=7139;sha256='3b9f549c3c6ec90a970a1c62fa2e39f4c05eebfbb11b4750760a372ed48e4777'}
  'python-core/desensitizer_core/mineru_adapter.py'=@{bytes=11082;sha256='c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86'}
  'python-core/desensitizer_core/mineru_ocr.py'=@{bytes=28572;sha256='36a301c8a3c14082f8fa52bd47bfdc0f37251f37d2181a8cb57f55340a8211dd'}
  'python-core/desensitizer_core/mineru_scored.py'=@{bytes=11100;sha256='e82d06cf0011a02069c8f90fa5d95c9b89cf01094a7483ab5f2b599659b0ed43'}
  'python-core/desensitizer_core/mineru_worker.py'=@{bytes=12203;sha256='a1948c957fd8da9114dabffffd3e8172b7e61dca87ce74ce9cc96318b18a129e'}
  'python-core/desensitizer_core/ocr_quality.py'=@{bytes=12523;sha256='8254ca3e437c115e910f5fadf4a20fcf15b925ed4eccc758ac8f5dc0d03a1d87'}
  'python-core/desensitizer_core/publish/__init__.py'=@{bytes=3809;sha256='f5f32b1d986cbc7431cea79ca9a005fd6f1fca3948918f4b67dbaa2647e8d4ea'}
  'python-core/desensitizer_core/publish/agent_access.py'=@{bytes=62675;sha256='21cb0cf35c1c189f87af19f42dc4f84539a0ebcf7a8b04469cbadb692f4b51f3'}
  'python-core/desensitizer_core/publish/agent_index.py'=@{bytes=46354;sha256='925d39fe4c9f36fb454ae961a201d97de68512c705771013ad4f9dfe73ffb919'}
  'python-core/desensitizer_core/publish/atomic_release.py'=@{bytes=93903;sha256='f85f462c841e5446c3b50a057fd1e41792ab3b8d43cf46e729ad0a3608bd58cb'}
  'python-core/desensitizer_core/publish/final_text.py'=@{bytes=8293;sha256='221259785efcde550a127d645550c24ab35f89e5031a9714b95dbbd53b558984'}
  'python-core/desensitizer_core/publish/publication_v2.py'=@{bytes=7539;sha256='ead109b2ecfbc3cfa1f70079fdeb1ab4bb5481bde0d81b93441e726292ace41e'}
  'python-core/desensitizer_core/publish/release_allowlist.py'=@{bytes=36097;sha256='74f89e57536bcf3ba3ec062422898a58cd012fd69c2089fb474350c26d8a2aca'}
  'python-core/desensitizer_core/publish/safe_markdown.py'=@{bytes=51314;sha256='cb2720566d76514c9e1727a00ba5ff592d22fe006f8dc36e705ed5ce3f0b28c2'}
  'python-core/desensitizer_core/publish/signature_v2.py'=@{bytes=5563;sha256='d58266181b718c2f7bf46e34937c0770b1f1d682c90e7515b47de60794c911ab'}
  'python-core/desensitizer_core/publish/windows_acl.py'=@{bytes=6567;sha256='7b78519888ca319c8f5ffcd0d3738689d24ee8a6d58be16e28ac9dcabffc5da1'}
  'python-core/desensitizer_core/sensitive/__init__.py'=@{bytes=16410;sha256='d2534cb64601982a2b19f3ff590a70529879fafa8cf3923ce906b5153f460f14'}
  'python-core/desensitizer_core/sensitive/audit.py'=@{bytes=29259;sha256='7b2ee293306380dc023face8c95175d05106a83f508c1445465fdebb666c18d1'}
  'python-core/desensitizer_core/sensitive/batch.py'=@{bytes=29466;sha256='4e771b056a57fc8c368d8a637a1745950bb574aee3d40540212acc4957a0ca2e'}
  'python-core/desensitizer_core/sensitive/categories.py'=@{bytes=9346;sha256='7232c921ad0e13442f8c10d3d2afd2a9884777bfea51958a3dc6d0b49223701d'}
  'python-core/desensitizer_core/sensitive/checked_io.py'=@{bytes=13883;sha256='d2e4d1a33778aa26324c2c6656d190231ed328bfb8b51dbc290c7d58eab488bd'}
  'python-core/desensitizer_core/sensitive/container.py'=@{bytes=6765;sha256='b4fd224cae09c5310c6bf077cfbecd813ff3d344bb226b1c63df11d986b81bd4'}
  'python-core/desensitizer_core/sensitive/context.py'=@{bytes=7804;sha256='ebbb5c7d87d90cadae4bf5a21e802c8d18c066a7ddc634d1d326a69355e546e2'}
  'python-core/desensitizer_core/sensitive/decisions.py'=@{bytes=38994;sha256='2d7916b7b7ee0138e6b55fd1608c7a957d027702e2cd102bc021f3d27937d037'}
  'python-core/desensitizer_core/sensitive/folding.py'=@{bytes=20543;sha256='5e975f9a88f0dd856f46133916fddd0a102294a3de6a020c308ac9316b2e78c8'}
  'python-core/desensitizer_core/sensitive/manual.py'=@{bytes=58467;sha256='d2c9f865beb1a4f85f447b2894f63543672ca0c7f3e6be1c1ced8ff0a9e0718d'}
  'python-core/desensitizer_core/sensitive/migration_v2.py'=@{bytes=3512;sha256='a62ffec622f41d62cf1ab6bce44c09b48c64897642648658e263373ec38a1299'}
  'python-core/desensitizer_core/sensitive/passphrase.py'=@{bytes=19606;sha256='a4cea7c9095d258c0ebc46a245855a0746c307b5497dce864025a449a1fc6ff6'}
  'python-core/desensitizer_core/sensitive/preview.py'=@{bytes=15907;sha256='eb646d3b0108ccefa3c43de9fdcc4eb84450c71b97efcfc4426fb4fee32b121a'}
  'python-core/desensitizer_core/sensitive/recovery.py'=@{bytes=30200;sha256='27d0bb9eeb13353fa4ed111a55731757957b4bff1360b90c157ca3aeb4a5ec67'}
  'python-core/desensitizer_core/sensitive/regions.py'=@{bytes=55194;sha256='6ac0610dd2f8dbd8c070e01e3334002d1b2d084206507e1d800a464ab12c6bbe'}
  'python-core/desensitizer_core/sensitive/resolution.py'=@{bytes=35414;sha256='f72aa3c963a97320b58bef0a0c200a0869c7da09495e2f27a27a0b8046765ea5'}
  'python-core/desensitizer_core/sensitive/review.py'=@{bytes=17302;sha256='1b97c0b8aff5b2a66b2d20e9eb001e4afdc909a243646c1ead8979e3161cd92e'}
  'python-core/desensitizer_core/sensitive/rules/__init__.py'=@{bytes=3215;sha256='89443dc6624b88bd40ead421a958b88dbec59ad93b57ce1e4221784a860f6290'}
  'python-core/desensitizer_core/sensitive/rules/_checks.py'=@{bytes=7029;sha256='8a1922c1c0badcb54183463858794885578bc6a2aeee91c82073347bbb3961f6'}
  'python-core/desensitizer_core/sensitive/rules/_claim.py'=@{bytes=1171;sha256='c09d1d2aca63b069e1edfb74d7292b1449ba8e270aa544e6299da5c28755208c'}
  'python-core/desensitizer_core/sensitive/rules/_entity.py'=@{bytes=3384;sha256='b04c7223d9732d0375c3efabbd608c753172399ebf8daa666fa1f25c6c71d925'}
  'python-core/desensitizer_core/sensitive/rules/_evidence.py'=@{bytes=4206;sha256='5b1ebf81c7ebec25621aa6bf0d5be87928346cc708829334c642ed86c11dfac1'}
  'python-core/desensitizer_core/sensitive/rules/_lexicon.py'=@{bytes=13977;sha256='1cd0b75695957083f3a255e5fa9b01e02fc94d4722cae433e1503ebc99639f46'}
  'python-core/desensitizer_core/sensitive/rules/account.py'=@{bytes=3548;sha256='d7ab373c56e041651b7eba7c504b0e623c37d6f1ea462905c16424edf3dab5e2'}
  'python-core/desensitizer_core/sensitive/rules/address.py'=@{bytes=7313;sha256='99200493a61d78d03ac83674e4a4d5fdad1bee511e71911ea75de2a19d1b38c1'}
  'python-core/desensitizer_core/sensitive/rules/bank_card.py'=@{bytes=3555;sha256='35ee2bb3a13d67e3a5472ec89fcd3a4e01e07c6d3cf119d2281db0c34fe697c4'}
  'python-core/desensitizer_core/sensitive/rules/case_number.py'=@{bytes=3070;sha256='2cfe4ec28bcca5a32627e8ce38eb11ee77fe3ca8e8b6d36a7e5010a2eaa740f7'}
  'python-core/desensitizer_core/sensitive/rules/court.py'=@{bytes=3688;sha256='0e57ebdd8d6747a68eb229934376186933cbaf373ae4344705e6d98cff3ec358'}
  'python-core/desensitizer_core/sensitive/rules/credit_code.py'=@{bytes=2158;sha256='a273c3d97aec57d0985a9828367fbc46adf0a5aa4138be7a3886733b8701d208'}
  'python-core/desensitizer_core/sensitive/rules/email.py'=@{bytes=1663;sha256='1be8a4a84598d57bfe6f7bd1cb00a8f511b090428b39b50d6d200e6610f5f788'}
  'python-core/desensitizer_core/sensitive/rules/id_card.py'=@{bytes=2743;sha256='51c7f7117927a3f7e686e9af6b46302812679871976e0fc14f618a6038ede14c'}
  'python-core/desensitizer_core/sensitive/rules/name.py'=@{bytes=4581;sha256='397638dff90ad8f2ec870a69bb2d535db365b7b893391910eaf95996d5fb620a'}
  'python-core/desensitizer_core/sensitive/rules/organization.py'=@{bytes=3767;sha256='1ada401ab6b75727ec464e013997a1c4377977a9a29469292dc2e189bcbbd676'}
  'python-core/desensitizer_core/sensitive/rules/phone.py'=@{bytes=3154;sha256='6c44365a141dd29337b3d93b95a12662a840418d18a117ad0d95a2a7ae99939c'}
  'python-core/desensitizer_core/sensitive/rules/plate.py'=@{bytes=2732;sha256='1bdd2ab88c0dc7fb3b5f07bffb01c0fc55fc12810ec042ada1e2361e1043b5a3'}
  'python-core/desensitizer_core/sensitive/scan.py'=@{bytes=18577;sha256='750c6f8a791b3c031ad3cce5c1ba8434cec2d6f59979c75dafaa6215e1dc7936'}
  'python-core/desensitizer_core/sensitive/signature.py'=@{bytes=47066;sha256='2877ee57311e5d162a323b9fb8cd0d675ab9582cb5af37e236390975395a089f'}
  'python-core/desensitizer_core/sensitive/source_binding.py'=@{bytes=1039;sha256='3511656c4b262af6b755e6cbf23c658341cbb4cf8c9919d11f1f726c4c902b30'}
  'python-core/desensitizer_core/sensitive/unicode_text.py'=@{bytes=349;sha256='331642ee7d12407b8345953417c70858cecd1ca70defd15836bdbd7b0252efef'}
  'python-core/desensitizer_core/sensitive/vault.py'=@{bytes=37871;sha256='ecc05fa5f2d5c4fee2e17c284ccc4496144621b81ab83bfec7ebd0eff9fa5406'}
  'python-core/desensitizer_core/sensitive/verify.py'=@{bytes=25579;sha256='8e700655feb9839b78e6d5812fca1bdd990c8cebe79549a13a8d0dd6acc8cbd3'}
  'python-core/desensitizer_core/sidecar_worker.py'=@{bytes=136907;sha256='b83d9ddd4c513065f99c875384c446b8f50ee89caa7471e80ea1279a151db7ed'}
  'python-core/desensitizer_core/stdio_runtime.py'=@{bytes=2556;sha256='bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072'}
  'references/licenses/T00.2-license-baseline.json'=@{bytes=9636;sha256='3617993eda93f9c23b10543725ae87810f62ecd5d1d9e4c8d835375fbba0cb59'}
  'references/markitdown/runtime-lock.json'=@{bytes=771221;sha256='b42a52c39c50b1e0e04d12db2dbff2bc6e77be2cd22ee9bf6eacb1113e7c0b9a'}
  'references/mineru/acquisition.json'=@{bytes=5387;sha256='6f3fdd37a276f218c33a8a5a3227dbfd5229d76a90845b1693e6425fe9ffa3e3'}
  'references/mineru/advisory-policy.json'=@{bytes=2079;sha256='bea96b4c2cc6b9018b0e860684f9b9734d5e8fc39b7f885280cc1ab4829ec630'}
  'references/mineru/licenses/cobble/BSD-2-Clause-template.txt'=@{bytes=1267;sha256='f32fb3b417a194167cfad068223fc975ba96c5960513a10f66a3c28720aec1df'}
  'references/mineru/licenses/cobble/UPSTREAM-README.rst'=@{bytes=1770;sha256='d6d46202db973b560d2f521dced9110b3e0a46d9a75e1428dade8b7608dd0cca'}
  'references/mineru/licenses/et-xmlfile/LICENCE.python'=@{bytes=14688;sha256='4ccdaaebc0f44b83720ec0399bb7ab329adce067dd62f73c5535a2dc05628ab2'}
  'references/mineru/licenses/et-xmlfile/LICENCE.rst'=@{bytes=1131;sha256='0c84bb42f5d367e5ebf9fc2dde35b16141df5ee0fdc189250858bc6c5560f69e'}
  'references/mineru/licenses/flatbuffers/LICENSE'=@{bytes=11358;sha256='cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'}
  'references/mineru/licenses/loguru/LICENSE'=@{bytes=1056;sha256='b35d026cc7aca9d5859a02eb87ddf7a386a24c986838651bd1f283f94e003327'}
  'references/mineru/licenses/magika/LICENSE'=@{bytes=11357;sha256='58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd'}
  'references/mineru/licenses/mineru-model/Apache-2.0.txt'=@{bytes=11358;sha256='cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'}
  'references/mineru/licenses/mineru-model/UPSTREAM-README.md'=@{bytes=15571;sha256='8f829b69be518375b02023f795b3898adec98f5ac37208239884ad88e9a21cb7'}
  'references/mineru/licenses/mineru/Apache-2.0.txt'=@{bytes=11358;sha256='cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'}
  'references/mineru/licenses/mineru/LICENSE.md'=@{bytes=3301;sha256='2d9aeb5d15159329a20dd804f251c64860ba954fbd26ec02f802220e6d71cf5c'}
  'references/mineru/licenses/openpyxl/LICENCE.rst'=@{bytes=1131;sha256='0c84bb42f5d367e5ebf9fc2dde35b16141df5ee0fdc189250858bc6c5560f69e'}
  'references/mineru/licenses/tokenizers/LICENSE'=@{bytes=11357;sha256='c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4'}
  'references/mineru/ocr-policy.json'=@{bytes=341;sha256='bbb3184e1699223fcf89f365fa46859a234a1baa113becd52094fc46da80b8cb'}
  'references/mineru/offline-bundle.json'=@{bytes=25910;sha256='24c3ffee0a6810b7542cc7d9f9a3b18ed6bb1f55689830f61923c96a5eec2b69'}
  'references/mineru/README.md'=@{bytes=6873;sha256='aca58d67a3f4f428e55d0a20b207fc9eeb137c3b0d302c5ccc6b52c82ffd09d9'}
  'references/mineru/runtime-lock.json'=@{bytes=5223939;sha256='91bea46a14b3650b23ccda1a113ff7563526b6b61bbc42ef3eb944101b2297fa'}
  'references/mineru/sbom.cdx.json'=@{bytes=62711;sha256='ee9dc7bd92e63b0066c05c5e54fddf757cfa4e01ffa8a39fcae9ccbdc5a20d5b'}
  'references/mineru/supplemental-licenses.json'=@{bytes=7137;sha256='c14189ae3867371aeb43df184588a9b893dcdfec567a06514f51d9b2cf8f24dc'}
  'references/mineru/vulnerability-review.json'=@{bytes=34172;sha256='6f97c3772995352f97a9698b39e20850c68990bd3ce4aa6742aa5af189ebad9c'}
  'references/runtime/python-3.12.10-embed-amd64.files.json'=@{bytes=8637;sha256='c27adb02b0e479a99817a2c5956366e853c9b3455d2e3b9137bb966c095c9ce6'}
  'runtime/electron/electron.exe'=@{bytes=245289472;sha256='11246b242f4fb967283b6d50d5800fa30e7c3f43d47353a6d20fc8d6ac07b87f'}
  'tools/mineru/model_policy.py'=@{bytes=2007;sha256='e88a7cc22385cc850b89c47c12cc3942eae2a99affad48f7a515f1317145a1c3'}
  'tools/portable-start.mjs'=@{bytes=13841;sha256='f4cf5a953b2337b33cc02d8ea4a7aee574a50e69ca09553d605e50eb8137832f'}
 }
}
function Assert-RepairContract($Contract,[bool]$Synthetic) {
 Assert-RepairShape $Contract @('schemaVersion','finalized','purpose','verificationScope','baseZipSha256','productSourceCommit','entries','prerequisites','functionalAcceptance','distributionAllowed','productionReady')
 if(($Contract.schemaVersion-isnot[int]-and$Contract.schemaVersion-isnot[long])-or$Contract.schemaVersion-ne1-or$Contract.purpose-cne'WB08OcrIntegrityRepair'-or$Contract.verificationScope-cne$verificationScope-or$Contract.baseZipSha256-cne$baseZipHash-or$Contract.productSourceCommit-isnot[string]-or$Contract.productSourceCommit-cnotmatch'^[a-f0-9]{40}$'-or$Contract.entries-isnot[array]-or$Contract.prerequisites-isnot[array]-or$Contract.entries.Count-ne6-or$Contract.prerequisites.Count-ne107-or$Contract.finalized-isnot[bool]){throw 'CONTRACT_INVALID'}
 foreach($name in @('functionalAcceptance','distributionAllowed','productionReady')){if($Contract.$name-isnot[bool]-or$Contract.$name){throw 'CONTRACT_INVALID'}}
 $seen=@{}
 foreach($entry in $Contract.entries){
  Assert-RepairShape $entry @('path','old','next')
  if($entry.path-isnot[string]-or$repairPaths-cnotcontains$entry.path-or$seen.ContainsKey($entry.path)){throw 'CONTRACT_INVALID'};$seen[$entry.path]=$true
  Assert-RepairFingerprint $entry.next;Assert-RepairFingerprint $entry.old
 }
 $seen=@{}
 foreach($entry in $Contract.prerequisites){
  Assert-RepairShape $entry @('path','bytes','sha256')
  if($entry.path-isnot[string]-or$prerequisitePaths-cnotcontains$entry.path-or$seen.ContainsKey($entry.path)){throw 'CONTRACT_INVALID'};$seen[$entry.path]=$true
  Assert-RepairFingerprint ([pscustomobject]@{bytes=$entry.bytes;sha256=$entry.sha256})
 }
 if(-not$Synthetic){
  if(-not$Contract.finalized){throw 'CANDIDATE_NOT_FINAL'}
  $base=Get-RepairBase;$prerequisites=Get-RepairPrerequisiteBase
  foreach($entry in $Contract.entries){if($entry.old.bytes-ne$base[$entry.path].bytes-or$entry.old.sha256-cne$base[$entry.path].sha256){throw 'BASE_IDENTITY'}}
  foreach($entry in $Contract.prerequisites){if($entry.bytes-ne$prerequisites[$entry.path].bytes-or$entry.sha256-cne$prerequisites[$entry.path].sha256){throw 'BASE_IDENTITY'}}
 }
}
function Get-RepairCurrentProfile {
 $identity=$null;$base=$null;$key=$null
 try{
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
  $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
  $key=$base.OpenSubKey(('SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\'+$identity.User.Value),$false)
  if($null-eq$key){throw 'ACCOUNT_SCOPE_MISMATCH'}
  $profile=$key.GetValue('ProfileImagePath',$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if($profile-isnot[string]){throw 'ACCOUNT_SCOPE_MISMATCH'}
  $profile=[Environment]::ExpandEnvironmentVariables($profile)
  if($profile-notmatch'^[A-Za-z]:\\'){throw 'ACCOUNT_SCOPE_MISMATCH'}
  return [IO.Path]::GetFullPath($profile).TrimEnd('\')
 }catch{throw 'ACCOUNT_SCOPE_MISMATCH'}finally{if($key){$key.Dispose()};if($base){$base.Dispose()};if($identity){$identity.Dispose()}}
}
function Assert-RepairAccount([string]$Helper,[string]$Target,[bool]$Synthetic) {
 $current=Get-RepairCurrentProfile;$expected=if($Synthetic){$current}else{'C:\Users\T'}
 $local=Join-Path $expected 'AppData\Local';$systemLocal=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
 foreach($path in @($env:LOCALAPPDATA,$systemLocal)){if($path-notmatch'^[A-Za-z]:\\'-or-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($path).TrimEnd('\'),$local)){throw 'ACCOUNT_SCOPE_MISMATCH'}}
 if(-not[StringComparer]::OrdinalIgnoreCase.Equals($current,$expected)-or-not$Target.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'ACCOUNT_SCOPE_MISMATCH'}
 if($Synthetic-and-not$Helper.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'ACCOUNT_SCOPE_MISMATCH'}
 Assert-RepairPlain $expected;Assert-RepairPlain $local
}
function Assert-RepairRoot([string]$Root) {
 Assert-RepairPlain $Root
 if(-not(Test-Path -LiteralPath $Root -PathType Container)-or-not[StringComparer]::OrdinalIgnoreCase.Equals((Resolve-Path -LiteralPath $Root).Path,$Root)){throw 'TARGET_SCOPE'}
}
function Assert-RepairProcesses([string]$Target) {
 try{$processes=@(Get-CimInstance Win32_Process -Filter "Name='electron.exe' OR Name='python.exe' OR Name='SidecarHost.exe' OR Name='MineruHost.exe' OR Name='PathBroker.exe' OR Name='SecretPrompt.exe'")}catch{throw 'PROCESS_UNVERIFIED'}
 foreach($process in $processes){
  if([string]::IsNullOrWhiteSpace($process.ExecutablePath)-or$process.ExecutablePath-notmatch'^[A-Za-z]:\\'){throw 'PROCESS_UNVERIFIED'}
  try{$full=[IO.Path]::GetFullPath($process.ExecutablePath)}catch{throw 'PROCESS_UNVERIFIED'}
  if($full.StartsWith($Target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'PROCESS_LIVE'}
 }
}
function Assert-RepairPrerequisites([string]$Root,$Entries,$Report) {
 foreach($entry in $Entries){
  try{Assert-RepairFile (Join-Path $Root $entry.path) $entry}catch{if($_.Exception.Message-ceq'PATH_REPARSE'){throw 'PATH_REPARSE'};throw 'PREREQUISITE_MISMATCH'}
  $Report.counts.prerequisitesVerified++
 }
}
function Get-RepairState([string]$Root,$Entries) {
 Assert-RepairRoot $Root;$oldCount=0;$nextCount=0
 foreach($entry in $Entries){
  $path=Join-Path $Root $entry.path;Assert-RepairPlain $path
  if(-not(Test-Path -LiteralPath $path -PathType Leaf)){throw 'FILE_MISSING'}
  $bytes=(Get-Item -LiteralPath $path).Length;$hash=Get-RepairHash $path
  $old=$bytes-eq$entry.old.bytes-and$hash-ceq$entry.old.sha256;$next=$bytes-eq$entry.next.bytes-and$hash-ceq$entry.next.sha256
  if(-not$old-and-not$next){throw 'HASH_MISMATCH'}
  if($old){$oldCount++};if($next){$nextCount++}
 }
 if($nextCount-eq6){return 'candidate'};if($oldCount-eq6){return 'original'};throw 'STATE_MIXED'
}
function Invoke-RepairNativeReplace([string]$Source,[string]$Destination) {
 [IO.File]::Replace($Source,$Destination,[NullString]::Value)
}
function Replace-RepairFile([string]$Root,[string]$Source,[string]$Destination,$SourceFingerprint,$DestinationFingerprint) {
 for($attempt=1;$attempt-le4;$attempt++){
  Assert-RepairRoot $Root;Assert-RepairProcesses $Root
  foreach($path in @($Source,$Destination)){
   $full=[IO.Path]::GetFullPath($path)
   if(-not[StringComparer]::OrdinalIgnoreCase.Equals($full,$path)-or-not$full.StartsWith($Root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'TARGET_SCOPE'}
   Assert-RepairPlain $path
  }
  Assert-RepairFile $Source $SourceFingerprint;Assert-RepairFile $Destination $DestinationFingerprint
  try{Invoke-RepairNativeReplace $Source $Destination;return}catch{
   $io=$_.Exception
   while($io-and$io-isnot[IO.IOException]){$io=$io.InnerException}
   if($null-eq$io-or($io.HResult -ne -2147023721)-or$attempt-ge4){throw}
   Start-Sleep -Milliseconds (100*$attempt)
  }
 }
}

function Copy-RepairFile([string]$Source,[string]$Destination,$Fingerprint) {
 Assert-RepairFile $Source $Fingerprint;Assert-RepairPlain $Destination
 if(Test-Path -LiteralPath $Destination){throw 'STAGING_EXISTS'}
 $null=[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
 Assert-RepairPlain $Destination;[IO.File]::Copy($Source,$Destination,$false);Assert-RepairFile $Destination $Fingerprint
}
function Assert-RepairOriginal([string]$Root,$Entries) {
 Assert-RepairRoot $Root;foreach($entry in $Entries){Assert-RepairFile (Join-Path $Root $entry.path) $entry.old}
}
function Write-RepairJsonNew([string]$Path,$Value) {
 Assert-RepairPlain $Path;$raw=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 8))
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$stream.Write($raw,0,$raw.Length)}finally{$stream.Dispose()}
}
function Restore-RepairWrites([string]$Root,[string]$Backup,$Entries,$Written,$Report) {
 Assert-RepairRoot $Root;Assert-RepairProcesses $Root;Assert-RepairPlain $Backup
 for($i=$Written.Count-1;$i-ge0;$i--){
  $path=$Written[$i];$entry=@($Entries|Where-Object path -ceq $path)[0];$target=Join-Path $Root $path;Assert-RepairRoot $Root
  if(-not(Test-RepairFile $target $entry.old)){
   Assert-RepairFile $target $entry.next
   $restore=Join-Path $Backup ('rollback\'+$path);Copy-RepairFile (Join-Path $Backup ('old\'+$path)) $restore $entry.old
   Replace-RepairFile $Root $restore $target $entry.old $entry.next;Assert-RepairFile $target $entry.old;$Report.counts.rolledBack++
  }
 }
 Assert-RepairOriginal $Root $Entries
}
if($DefinitionsOnly){return}

$helperDirectory=if($env:WB08_REPAIR_DIR){$env:WB08_REPAIR_DIR}else{$PSScriptRoot}
$helper=[IO.Path]::GetFullPath($helperDirectory).TrimEnd('\')
$synthetic=[bool]$TestInstallRoot;$runId=[Guid]::NewGuid().ToString('N')
$target='C:\Users\T\Desktop\WB08-1018简化\法律文书脱敏助手-便携版'
$report=[ordered]@{schemaVersion=1;purpose='WB08OcrIntegrityRepair';verificationScope=$verificationScope;runId=$runId;localSynthetic=$synthetic;stage='PREFLIGHT';code=$null;applied=$false;accountScopeVerified=$false;contractSha256=$null;productSourceCommit=$null;sourceFinalized=$false;baseZipSha256=$baseZipHash;counts=[ordered]@{prerequisitesVerified=0;backedUp=0;staged=0;written=0;verified=0;rolledBack=0};rollbackAttempted=$false;rollbackComplete=$null;rollbackCode=$null;backupRetained=$false;hashes=@();functionalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$written=New-Object 'Collections.Generic.List[string]';$backup=$null;$contract=$null;$mutex=$null;$locked=$false;$exitCode=1
try{
 Assert-RepairRoot $helper
 if($synthetic){
  if($TestInstallRoot-notmatch'^[A-Za-z]:\\'){throw 'TEST_SCOPE'};$target=[IO.Path]::GetFullPath($TestInstallRoot).TrimEnd('\')
  if(-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($target),$helper)-or[IO.Path]::GetFileName($target)-cnotmatch'^owned-target-[a-f0-9]{32}$'){throw 'TEST_SCOPE'}
 }elseif($TestFailureAfterWrite-ne0){throw 'TEST_SCOPE'}
 if($TestFailureAfterWrite-lt0-or$TestFailureAfterWrite-gt6){throw 'TEST_SCOPE'}
 Assert-RepairAccount $helper $target $synthetic;$report.accountScopeVerified=$true;Assert-RepairRoot $target
 if(-not$synthetic-and($helper.StartsWith($target+'\',[StringComparison]::OrdinalIgnoreCase)-or[StringComparer]::OrdinalIgnoreCase.Equals($helper,$target))){throw 'HELPER_INSIDE_TARGET'}
 $contractPath=Join-Path $helper 'repair-contract.json';Assert-RepairPlain $contractPath
 if(-not(Test-Path -LiteralPath $contractPath -PathType Leaf)-or(Get-Item -LiteralPath $contractPath).Length-gt65536){throw 'CONTRACT_INVALID'}
 try{$contract=Get-Content -LiteralPath $contractPath -Raw -Encoding UTF8|ConvertFrom-Json}catch{throw 'CONTRACT_INVALID'}
 Assert-RepairContract $contract $synthetic;$report.contractSha256=Get-RepairHash $contractPath;$report.productSourceCommit=$contract.productSourceCommit;$report.sourceFinalized=$contract.finalized
 $keyHash=[Security.Cryptography.SHA256]::Create();try{$key=[BitConverter]::ToString($keyHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($target.ToLowerInvariant()))).Replace('-','')}finally{$keyHash.Dispose()}
 # Share the earlier inherited-quiet repair lock so both appliers cannot race.
 $mutex=[Threading.Mutex]::new($false,('Local\WB08InheritedQuietRepair-'+$key));try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true};if(-not$locked){throw 'REPAIR_BUSY'}
 Assert-RepairProcesses $target;Assert-RepairPrerequisites $target $contract.prerequisites $report
 foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next}
 $state=Get-RepairState $target $contract.entries
 if($state-ceq'candidate'){
  $report.stage='VERIFY';Assert-RepairProcesses $target
  foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $target $entry.path) $entry.next;$report.counts.verified++;$report.hashes+=@{path=$entry.path;sha256=$entry.next.sha256}}
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  $report.applied=$true;$report.stage='DONE';$report.code='ALREADY_APPLIED';$exitCode=0
 }else{
  $report.stage='BACKUP';$backup=Join-Path $target ('.wb08-ocr-integrity-backup-'+$runId);Assert-RepairPlain $backup
  if(Test-Path -LiteralPath $backup){throw 'STAGING_EXISTS'};$null=New-Item -ItemType Directory -Path $backup;$report.backupRetained=$true
  Write-RepairJsonNew (Join-Path $backup 'intent.json') $report
  foreach($entry in $contract.entries){Assert-RepairRoot $target;Copy-RepairFile (Join-Path $target $entry.path) (Join-Path $backup ('old\'+$entry.path)) $entry.old;$report.counts.backedUp++}
  $report.stage='STAGING'
  foreach($entry in $contract.entries){Copy-RepairFile (Join-Path $helper ('payload\'+$entry.path)) (Join-Path $backup ('staging\'+$entry.path)) $entry.next;$report.counts.staged++}
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  Assert-RepairProcesses $target;Assert-RepairOriginal $target $contract.entries
  $report.stage='APPLY'
  foreach($path in $repairPaths){
   Assert-RepairRoot $target;Assert-RepairProcesses $target
   $entry=@($contract.entries|Where-Object path -ceq $path)[0];$destination=Join-Path $target $path;$staged=Join-Path $backup ('staging\'+$path)
   Replace-RepairFile $target $staged $destination $entry.next $entry.old
   $written.Add($path);$report.counts.written++;Assert-RepairFile $destination $entry.next
   if($TestFailureAfterWrite-ne0-and$report.counts.written-eq$TestFailureAfterWrite){throw 'TEST_FAILURE'}
  }
  $report.stage='VERIFY';Assert-RepairRoot $target;Assert-RepairProcesses $target
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next;Assert-RepairFile (Join-Path $target $entry.path) $entry.next;$report.counts.verified++;$report.hashes+=@{path=$entry.path;sha256=$entry.next.sha256}}
  Assert-RepairRoot $target;$report.applied=$true;$report.stage='DONE';$report.code='APPLIED';$exitCode=0
 }
}catch{
 $known=@('PATH_REPARSE','FILE_MISSING','HASH_MISMATCH','CONTRACT_INVALID','BASE_IDENTITY','ACCOUNT_SCOPE_MISMATCH','TARGET_SCOPE','TEST_SCOPE','PROCESS_UNVERIFIED','PROCESS_LIVE','STAGING_EXISTS','REPAIR_BUSY','SOURCE_CHANGED','TEST_FAILURE','PREREQUISITE_MISMATCH','STATE_MIXED','HELPER_INSIDE_TARGET','CANDIDATE_NOT_FINAL')
 $report.code=if($known-ccontains$_.Exception.Message){$_.Exception.Message}else{'FILE_OPERATION_FAILED'}
 if($written.Count){$report.rollbackAttempted=$true;try{Restore-RepairWrites $target $backup $contract.entries $written $report;$report.rollbackComplete=$true}catch{$report.rollbackComplete=$false;$report.rollbackCode='ROLLBACK_UNVERIFIED'}}
}finally{if($mutex){if($locked){try{$mutex.ReleaseMutex()}catch{}};$mutex.Dispose()}}
try{
 Assert-RepairRoot $helper;$reportFile=Join-Path $helper ('WB08-ocr-integrity-repair-'+$runId+'.json');Write-RepairJsonNew $reportFile $report
 if($backup){Assert-RepairPlain $backup;Write-RepairJsonNew (Join-Path $backup 'result.json') $report}
 Write-Output ('候选修复结果：'+$report.code+'；报告：'+[IO.Path]::GetFileName($reportFile))
 if($report.code-ceq'PROCESS_LIVE'){Write-Output '请正常关闭验收电脑上的卷宗工作台及其关联窗口，再运行一次修复入口。'}
}catch{Write-Output '候选修复结果保存失败，请保留工具和备份目录。';exit 2}
exit $exitCode
