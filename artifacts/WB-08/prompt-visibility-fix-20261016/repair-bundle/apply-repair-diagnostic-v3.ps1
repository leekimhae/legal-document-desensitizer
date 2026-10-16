param([switch]$DefinitionsOnly, [string]$TestInstallRoot, [int]$TestFailureAfterWrite=0)
$ErrorActionPreference='Stop'
$repairPaths=@('out/main/index.js','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-BlMgRvh2.js','out/main/chunks/window-Bsmbn-rA.js','out/preload/index.js','out/renderer/assets/styles-BOdASnnD.js','out/renderer/assets/index-CZrCQGmS.js','out/renderer/assets/styles-B28SqUai.css','out/renderer/assets/index-DYJmCpVo.css','out/renderer/index.html','便携清单.json')
$prerequisitePaths=@('out/native/MineruHost.exe','out/native/PathBroker.exe','out/native/SecretPrompt.exe','out/native/SidecarHost.exe','package.json','python-core/desensitizer_core/markitdown_adapter.py','python-core/desensitizer_core/markitdown_runtime.py','python-core/desensitizer_core/mineru_adapter.py','python-core/desensitizer_core/mineru_ocr.py','python-core/desensitizer_core/mineru_scored.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/ocr_quality.py','python-core/desensitizer_core/publish/__init__.py','python-core/desensitizer_core/publish/agent_access.py','python-core/desensitizer_core/publish/agent_index.py','python-core/desensitizer_core/publish/atomic_release.py','python-core/desensitizer_core/publish/final_text.py','python-core/desensitizer_core/publish/publication_v2.py','python-core/desensitizer_core/publish/release_allowlist.py','python-core/desensitizer_core/publish/safe_markdown.py','python-core/desensitizer_core/publish/signature_v2.py','python-core/desensitizer_core/publish/windows_acl.py','python-core/desensitizer_core/sensitive/__init__.py','python-core/desensitizer_core/sensitive/audit.py','python-core/desensitizer_core/sensitive/batch.py','python-core/desensitizer_core/sensitive/categories.py','python-core/desensitizer_core/sensitive/checked_io.py','python-core/desensitizer_core/sensitive/container.py','python-core/desensitizer_core/sensitive/context.py','python-core/desensitizer_core/sensitive/decisions.py','python-core/desensitizer_core/sensitive/folding.py','python-core/desensitizer_core/sensitive/manual.py','python-core/desensitizer_core/sensitive/migration_v2.py','python-core/desensitizer_core/sensitive/passphrase.py','python-core/desensitizer_core/sensitive/preview.py','python-core/desensitizer_core/sensitive/recovery.py','python-core/desensitizer_core/sensitive/regions.py','python-core/desensitizer_core/sensitive/resolution.py','python-core/desensitizer_core/sensitive/review.py','python-core/desensitizer_core/sensitive/rules/__init__.py','python-core/desensitizer_core/sensitive/rules/_checks.py','python-core/desensitizer_core/sensitive/rules/_claim.py','python-core/desensitizer_core/sensitive/rules/_entity.py','python-core/desensitizer_core/sensitive/rules/_evidence.py','python-core/desensitizer_core/sensitive/rules/_lexicon.py','python-core/desensitizer_core/sensitive/rules/account.py','python-core/desensitizer_core/sensitive/rules/address.py','python-core/desensitizer_core/sensitive/rules/bank_card.py','python-core/desensitizer_core/sensitive/rules/case_number.py','python-core/desensitizer_core/sensitive/rules/court.py','python-core/desensitizer_core/sensitive/rules/credit_code.py','python-core/desensitizer_core/sensitive/rules/email.py','python-core/desensitizer_core/sensitive/rules/id_card.py','python-core/desensitizer_core/sensitive/rules/name.py','python-core/desensitizer_core/sensitive/rules/organization.py','python-core/desensitizer_core/sensitive/rules/phone.py','python-core/desensitizer_core/sensitive/rules/plate.py','python-core/desensitizer_core/sensitive/scan.py','python-core/desensitizer_core/sensitive/signature.py','python-core/desensitizer_core/sensitive/source_binding.py','python-core/desensitizer_core/sensitive/vault.py','python-core/desensitizer_core/sensitive/verify.py','python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/stdio_runtime.py','references/markitdown/runtime-lock.json','references/mineru/advisory-policy.json','references/mineru/ocr-policy.json','references/mineru/runtime-lock.json','references/mineru/vulnerability-review.json','references/runtime/python-3.12.10-embed-amd64.files.json','start-portable.cmd','tools/mineru/integrity.py','tools/mineru/model_policy.py')
$baseZipHash='70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'
$verificationScope='eleven-existing-app-files-after-mapping-bootstrap-65674e67'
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
  'out/main/index.js'=@{bytes=1958;sha256='b4b40b325563296982a2394636c776cd652e8fe0950b38a23fa51fd48ee478e7'}
  'out/main/chunks/acceptance-material-DlOrjlWm.js'=@{bytes=1675;sha256='7571c1ae91dbe8dd4d73e05a4b8e2482d0805b6678d2806be22a561c0719fc03'}
  'out/main/chunks/acceptance-ocr-BlMgRvh2.js'=@{bytes=5165;sha256='b7cfb8117ed3fc58f519ed10c38ba2335b55d0392083486c940288decf0391ac'}
  'out/main/chunks/window-Bsmbn-rA.js'=@{bytes=1304409;sha256='587dc74bf0aad899d872cb3ec9e96ebf41dc1c4731aac22c07f936561b94cf80'}
  'out/preload/index.js'=@{bytes=543576;sha256='fa3d663b389b9cfe4fa48c936971aaf035221b1887fec42a29cf93c518de9e78'}
  'out/renderer/assets/styles-BOdASnnD.js'=@{bytes=749523;sha256='b790de0dfb297e2a27a619764be49c39067296198207e530156abf9e7fd43728'}
  'out/renderer/assets/index-CZrCQGmS.js'=@{bytes=449266;sha256='73225e6a66340e530cbef5cff40f1ceda3cf0ff21a7a6b237211d5eaf2b32c8f'}
  'out/renderer/assets/styles-B28SqUai.css'=@{bytes=21613;sha256='0530c57afa08447240162db7596dd17d50ecc0240c8cfb10924978462aa3ab78'}
  'out/renderer/assets/index-DYJmCpVo.css'=@{bytes=15091;sha256='40068fdb7b2b91d41c4bb82c2492be96a06a9ba69e1679e162e4edbe9e7f7432'}
  'out/renderer/index.html'=@{bytes=672;sha256='8138991904e3e0ff5abbbb0dea8bd80a8703d0ec847393ee6bdc026f1eeaecc6'}
  '便携清单.json'=@{bytes=7230776;sha256='686a1f080532a53bacfc08695837f4c57ebf99e3c228f65da7cbebd16eddeb57'}
 }
}
function Get-RepairPrerequisiteBase {
 return @{
  'out/native/MineruHost.exe'=@{bytes=66560;sha256='357776c60e875a269959ae9b0a2b7894d441301a8e442db6579c5231f776e61b'}
  'out/native/PathBroker.exe'=@{bytes=41984;sha256='2279db7c836e3a4cf0255f0858c0c844ca545c4ddc8e50167d5d4913e21c6459'}
  'out/native/SecretPrompt.exe'=@{bytes=10752;sha256='6816ba24db9aaafc1ee2e6a0206ff021a3a44bf65650661442057525c39095fb'}
  'out/native/SidecarHost.exe'=@{bytes=77824;sha256='f832cc4baf27b6ea0f6c003308c535c00e1e36394d7f6f607e86689cecf5d91b'}
  'package.json'=@{bytes=183;sha256='0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75'}
  'python-core/desensitizer_core/markitdown_adapter.py'=@{bytes=17169;sha256='ad4a4339a588d3036a906ae3181675e5af77b8fe9c3025425c8304c3ac955ea0'}
  'python-core/desensitizer_core/markitdown_runtime.py'=@{bytes=7139;sha256='3b9f549c3c6ec90a970a1c62fa2e39f4c05eebfbb11b4750760a372ed48e4777'}
  'python-core/desensitizer_core/mineru_adapter.py'=@{bytes=11082;sha256='c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86'}
  'python-core/desensitizer_core/mineru_ocr.py'=@{bytes=28572;sha256='36a301c8a3c14082f8fa52bd47bfdc0f37251f37d2181a8cb57f55340a8211dd'}
  'python-core/desensitizer_core/mineru_scored.py'=@{bytes=11100;sha256='e82d06cf0011a02069c8f90fa5d95c9b89cf01094a7483ab5f2b599659b0ed43'}
  'python-core/desensitizer_core/mineru_worker.py'=@{bytes=12203;sha256='a1948c957fd8da9114dabffffd3e8172b7e61dca87ce74ce9cc96318b18a129e'}
  'python-core/desensitizer_core/ocr_quality.py'=@{bytes=12284;sha256='ed259b8cf775dca2c0ccac57eabdc51bd7673be1e955f6bb78ccd75298bec176'}
  'python-core/desensitizer_core/publish/__init__.py'=@{bytes=3748;sha256='cab676ec336845e335c32ac8d1f8d32b3b24ca693257be729c2c75c2f2cf2755'}
  'python-core/desensitizer_core/publish/agent_access.py'=@{bytes=60598;sha256='f5159767959d2e876befd9903a60a2268a413a84b423c5074d8e66e533264959'}
  'python-core/desensitizer_core/publish/agent_index.py'=@{bytes=45422;sha256='7176d54eb31af2f286e77403d8320f919c756d72c987a47ee94fff46b804f6ee'}
  'python-core/desensitizer_core/publish/atomic_release.py'=@{bytes=92086;sha256='62c357147b19fc0aaa6fc1b9a0adcee863bdae0e65fc9f45c8d578ad705cf13d'}
  'python-core/desensitizer_core/publish/final_text.py'=@{bytes=8203;sha256='55013301a6b99c56dca1568e93437394ca712e002749ae42a63e48e2984d4952'}
  'python-core/desensitizer_core/publish/publication_v2.py'=@{bytes=7349;sha256='38e0d394718dda2c269a8fdc21a63c9cb2337b84ee2e3b490048e69852641d9f'}
  'python-core/desensitizer_core/publish/release_allowlist.py'=@{bytes=35331;sha256='facce451ac6bcab9a5790bec157a34ce8b0454a16316b0beee12467529a45788'}
  'python-core/desensitizer_core/publish/safe_markdown.py'=@{bytes=50269;sha256='79efee34354d8a2dd7b02bcda89f121e49e8c340cd27c7585070a3f76f709c9d'}
  'python-core/desensitizer_core/publish/signature_v2.py'=@{bytes=5452;sha256='b465a24fb4cf690d4ec9f351e2ab0c7d2804ab6af328d837d165f36b02c90a6e'}
  'python-core/desensitizer_core/publish/windows_acl.py'=@{bytes=6425;sha256='933473267c0a7f80e46e7ab9277c8ece1f62b1cc6b7eb5bd572c6b143178d15b'}
  'python-core/desensitizer_core/sensitive/__init__.py'=@{bytes=16166;sha256='f62e7c56a561da28fdfc12fc1233887dff1b3b2f608d329cc4df59e29c00b64a'}
  'python-core/desensitizer_core/sensitive/audit.py'=@{bytes=28685;sha256='86c54ce7e65226f9001e191d894efff1c52d97a27931f6e70bca3a31d53ef536'}
  'python-core/desensitizer_core/sensitive/batch.py'=@{bytes=28885;sha256='ce95329cd0fedbe5763022150d2afe77e051222e296945e5c3263221602dda09'}
  'python-core/desensitizer_core/sensitive/categories.py'=@{bytes=9189;sha256='c755afcb45775dd327f7e290f73c8ef8bed0981bb15d1bf5dae66e4d8dfe3f2f'}
  'python-core/desensitizer_core/sensitive/checked_io.py'=@{bytes=13537;sha256='f5af2b7704bde2426800dfa8b3ab533d48757d76c5fab9fa8d8c434f770f28af'}
  'python-core/desensitizer_core/sensitive/container.py'=@{bytes=6623;sha256='9207e1d410c732c3cc5e7cad756953a0f32022b01496acbf2c77b624ad8684f9'}
  'python-core/desensitizer_core/sensitive/context.py'=@{bytes=7673;sha256='3fc6b6eb044727a87f68f436a1c6d761ac9d6f4a7ceb4820b308ee433de0b177'}
  'python-core/desensitizer_core/sensitive/decisions.py'=@{bytes=38305;sha256='eedc04033841335c1ce37e636c50a30a065e090af1231373a163e11b16900535'}
  'python-core/desensitizer_core/sensitive/folding.py'=@{bytes=20543;sha256='5e975f9a88f0dd856f46133916fddd0a102294a3de6a020c308ac9316b2e78c8'}
  'python-core/desensitizer_core/sensitive/manual.py'=@{bytes=57404;sha256='235dc86fa3f4d7885b0df4c6e7eae26e389bde0c54832a95c61f0c222e80241a'}
  'python-core/desensitizer_core/sensitive/migration_v2.py'=@{bytes=3433;sha256='e8edfd4766ec54e39ef11fd3648af7dcabee747bf72109ef15a1ecd9f07dd0d9'}
  'python-core/desensitizer_core/sensitive/passphrase.py'=@{bytes=19213;sha256='583c0111806694302a69bbd5c5fc882063681b5ca54f2a9a28a932f6f52eab85'}
  'python-core/desensitizer_core/sensitive/preview.py'=@{bytes=15807;sha256='21d6a95be3cc12e3ef12aba43dccce017bb6d3ac39639e5507bc4d6e5767171f'}
  'python-core/desensitizer_core/sensitive/recovery.py'=@{bytes=29630;sha256='fb3f20d85f1104c5f4544540c8a145431216e54cb49e018e13f7800d4a89e12e'}
  'python-core/desensitizer_core/sensitive/regions.py'=@{bytes=54078;sha256='5bfd6a8af20825fae4d974efb2e6d6cb21c65a226732ee95a043cbc268ee1433'}
  'python-core/desensitizer_core/sensitive/resolution.py'=@{bytes=34726;sha256='59a395b2ad459ad6949cec9c0a3775171e007790868e060889da5c819337c724'}
  'python-core/desensitizer_core/sensitive/review.py'=@{bytes=16947;sha256='1dff4affa944ac4d05c9c72a95e570475e2cd1a4767f28925a858d7b9147c142'}
  'python-core/desensitizer_core/sensitive/rules/__init__.py'=@{bytes=3150;sha256='d1ad3c7bb3c774c13d8f5b17b2b273ce5ee3162ebdcf2ee2a722974c636e3a82'}
  'python-core/desensitizer_core/sensitive/rules/_checks.py'=@{bytes=6855;sha256='0cf9a479de36ce627a92ce7ef6a8921f163da40e81766ac90fb945f812257912'}
  'python-core/desensitizer_core/sensitive/rules/_claim.py'=@{bytes=1143;sha256='1d210b9a622c4f9f5887c3f6905fd2dfadce718376948b9f003d2d8b19929d6c'}
  'python-core/desensitizer_core/sensitive/rules/_entity.py'=@{bytes=3311;sha256='8c68a1cc0bab5bc3c7052c3cb196b7614a3135e07aedc94950b21e20be2121d4'}
  'python-core/desensitizer_core/sensitive/rules/_evidence.py'=@{bytes=4126;sha256='d737dc07b542d51798021716a9f9fe92c4873179c4aaf899a0fa9f66b31efab3'}
  'python-core/desensitizer_core/sensitive/rules/_lexicon.py'=@{bytes=13798;sha256='6be5574486597255e9fb610f29f1078c9c0c5d471c5405d8f2ca4dbcd7998715'}
  'python-core/desensitizer_core/sensitive/rules/account.py'=@{bytes=3459;sha256='91a40d48430639e63efb713c67bec5b1dda5db10677eadc470ea47d40c84f6d7'}
  'python-core/desensitizer_core/sensitive/rules/address.py'=@{bytes=7176;sha256='d593a7d520390a0f1410dd504d65ef190f3e18644d56edca40989d1c0c393f1b'}
  'python-core/desensitizer_core/sensitive/rules/bank_card.py'=@{bytes=3555;sha256='35ee2bb3a13d67e3a5472ec89fcd3a4e01e07c6d3cf119d2281db0c34fe697c4'}
  'python-core/desensitizer_core/sensitive/rules/case_number.py'=@{bytes=2999;sha256='b808f2dd3d0fd07af65d433c6c1ac7c46af1672f07763841e2b75cfac0eb577a'}
  'python-core/desensitizer_core/sensitive/rules/court.py'=@{bytes=3612;sha256='2793c249f48faca0ff7ea2644616d1106c512eb64d8c990520fac767e3ec8419'}
  'python-core/desensitizer_core/sensitive/rules/credit_code.py'=@{bytes=2158;sha256='a273c3d97aec57d0985a9828367fbc46adf0a5aa4138be7a3886733b8701d208'}
  'python-core/desensitizer_core/sensitive/rules/email.py'=@{bytes=1663;sha256='1be8a4a84598d57bfe6f7bd1cb00a8f511b090428b39b50d6d200e6610f5f788'}
  'python-core/desensitizer_core/sensitive/rules/id_card.py'=@{bytes=2743;sha256='51c7f7117927a3f7e686e9af6b46302812679871976e0fc14f618a6038ede14c'}
  'python-core/desensitizer_core/sensitive/rules/name.py'=@{bytes=4476;sha256='7b5ddcf54ad361c038689dd740805eadbbbc4b72d6f7eaf9cab361ced0692cbd'}
  'python-core/desensitizer_core/sensitive/rules/organization.py'=@{bytes=3691;sha256='610db855d4e6519737f0b2c7e9ce061487ec2a1cf5519127364fb7709e1d2a34'}
  'python-core/desensitizer_core/sensitive/rules/phone.py'=@{bytes=3154;sha256='6c44365a141dd29337b3d93b95a12662a840418d18a117ad0d95a2a7ae99939c'}
  'python-core/desensitizer_core/sensitive/rules/plate.py'=@{bytes=2732;sha256='1bdd2ab88c0dc7fb3b5f07bffb01c0fc55fc12810ec042ada1e2361e1043b5a3'}
  'python-core/desensitizer_core/sensitive/scan.py'=@{bytes=18227;sha256='e12dc359271e12d8e44d49c664365103aae2a1051db8357ff7a0e8f0aa92aec1'}
  'python-core/desensitizer_core/sensitive/signature.py'=@{bytes=46148;sha256='a8b9a4f183ee1272c14960a2cc27b175386e1fd2b286038263bb7a795f2afe67'}
  'python-core/desensitizer_core/sensitive/source_binding.py'=@{bytes=1016;sha256='7bbd8019394b90d9bf4e7c4c881ed8f1ef4fd81439e4a2261081e369c84d436b'}
  'python-core/desensitizer_core/sensitive/vault.py'=@{bytes=37041;sha256='aa1f645762095fd8625c6f9ff154ab8c8627e37553ba7caab4ac1f7d2b8fc18b'}
  'python-core/desensitizer_core/sensitive/verify.py'=@{bytes=25096;sha256='7465b7a1f3ad069bd5f6c3ffaa8ea9a45a83ddd2edb450eebf72775a7fd037e3'}
  'python-core/desensitizer_core/sidecar_worker.py'=@{bytes=136900;sha256='4ab5dc9c7d020644c1f9321e42d3721eef331bb3ca31e508c2a1ddea10030546'}
  'python-core/desensitizer_core/stdio_runtime.py'=@{bytes=2556;sha256='bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072'}
  'references/markitdown/runtime-lock.json'=@{bytes=771221;sha256='b42a52c39c50b1e0e04d12db2dbff2bc6e77be2cd22ee9bf6eacb1113e7c0b9a'}
  'references/mineru/advisory-policy.json'=@{bytes=2079;sha256='bea96b4c2cc6b9018b0e860684f9b9734d5e8fc39b7f885280cc1ab4829ec630'}
  'references/mineru/ocr-policy.json'=@{bytes=341;sha256='bbb3184e1699223fcf89f365fa46859a234a1baa113becd52094fc46da80b8cb'}
  'references/mineru/runtime-lock.json'=@{bytes=5223939;sha256='91bea46a14b3650b23ccda1a113ff7563526b6b61bbc42ef3eb944101b2297fa'}
  'references/mineru/vulnerability-review.json'=@{bytes=34172;sha256='6f97c3772995352f97a9698b39e20850c68990bd3ce4aa6742aa5af189ebad9c'}
  'references/runtime/python-3.12.10-embed-amd64.files.json'=@{bytes=8626;sha256='ed947b54a7fe77313b133ab0ece66b85994f3ee48a3485441573545e210891a4'}
  'start-portable.cmd'=@{bytes=295;sha256='f907c07fdb24dabfc3749d738777db661523ae240ec776d3f36444811819a1c6'}
  'tools/mineru/integrity.py'=@{bytes=12730;sha256='2837a384312b7795c1b38a8b1df20399fb913af5638f70bd7f506c2c6a194c95'}
  'tools/mineru/model_policy.py'=@{bytes=2007;sha256='e88a7cc22385cc850b89c47c12cc3942eae2a99affad48f7a515f1317145a1c3'}
 }
}
function Assert-RepairContract($Contract,[bool]$Synthetic) {
 Assert-RepairShape $Contract @('schemaVersion','finalized','purpose','verificationScope','baseZipSha256','productSourceCommit','entries','prerequisites','functionalAcceptance','distributionAllowed','productionReady')
 if(($Contract.schemaVersion-isnot[int]-and$Contract.schemaVersion-isnot[long])-or$Contract.schemaVersion-ne1-or$Contract.purpose-cne'WB08PromptVisibilityRepair'-or$Contract.verificationScope-cne$verificationScope-or$Contract.baseZipSha256-cne$baseZipHash-or$Contract.productSourceCommit-isnot[string]-or$Contract.productSourceCommit-cnotmatch'^[a-f0-9]{40}$'-or$Contract.entries-isnot[array]-or$Contract.prerequisites-isnot[array]-or$Contract.entries.Count-ne11-or$Contract.prerequisites.Count-ne73-or$Contract.finalized-isnot[bool]){throw 'CONTRACT_INVALID'}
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
 if($nextCount-eq11){return 'candidate'};if($oldCount-eq11){return 'original'};throw 'STATE_MIXED'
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
   Assert-RepairPlain $target;[IO.File]::Replace($restore,$target,[NullString]::Value);Assert-RepairFile $target $entry.old;$Report.counts.rolledBack++
  }
 }
 Assert-RepairOriginal $Root $Entries
}
if($DefinitionsOnly){return}

$helperDirectory=if($env:WB08_REPAIR_DIR){$env:WB08_REPAIR_DIR}else{$PSScriptRoot}
$helper=[IO.Path]::GetFullPath($helperDirectory).TrimEnd('\')
$synthetic=[bool]$TestInstallRoot;$runId=[Guid]::NewGuid().ToString('N')
$target='C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版'
$report=[ordered]@{schemaVersion=1;purpose='WB08PromptVisibilityRepair';verificationScope=$verificationScope;runId=$runId;localSynthetic=$synthetic;stage='PREFLIGHT';code=$null;applied=$false;accountScopeVerified=$false;contractSha256=$null;productSourceCommit=$null;sourceFinalized=$false;baseZipSha256=$baseZipHash;counts=[ordered]@{prerequisitesVerified=0;backedUp=0;staged=0;written=0;verified=0;rolledBack=0};rollbackAttempted=$false;rollbackComplete=$null;rollbackCode=$null;backupRetained=$false;hashes=@();functionalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$written=New-Object 'Collections.Generic.List[string]';$backup=$null;$contract=$null;$mutex=$null;$locked=$false;$exitCode=1
try{
 Assert-RepairRoot $helper
 if($synthetic){
  if($TestInstallRoot-notmatch'^[A-Za-z]:\\'){throw 'TEST_SCOPE'};$target=[IO.Path]::GetFullPath($TestInstallRoot).TrimEnd('\')
  if(-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($target),$helper)-or[IO.Path]::GetFileName($target)-cnotmatch'^owned-target-[a-f0-9]{32}$'){throw 'TEST_SCOPE'}
 }elseif($TestFailureAfterWrite-ne0){throw 'TEST_SCOPE'}
 if($TestFailureAfterWrite-lt0-or$TestFailureAfterWrite-gt11){throw 'TEST_SCOPE'}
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
  $report.stage='BACKUP';$backup=Join-Path $target ('.wb08-prompt-visibility-backup-'+$runId);Assert-RepairPlain $backup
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
   Assert-RepairFile $staged $entry.next;Assert-RepairFile $destination $entry.old;[IO.File]::Replace($staged,$destination,[NullString]::Value)
   $written.Add($path);$report.counts.written++;Assert-RepairFile $destination $entry.next
   if($TestFailureAfterWrite-ne0-and$report.counts.written-eq$TestFailureAfterWrite){throw 'TEST_FAILURE'}
  }
  $report.stage='VERIFY';Assert-RepairRoot $target;Assert-RepairProcesses $target
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next;Assert-RepairFile (Join-Path $target $entry.path) $entry.next;$report.counts.verified++;$report.hashes+=@{path=$entry.path;sha256=$entry.next.sha256}}
  Assert-RepairRoot $target;$report.applied=$true;$report.stage='DONE';$report.code='APPLIED';$exitCode=0
 }
}catch{
 if($synthetic-and$_.Exception.Message-cne'TEST_FAILURE'){Write-RepairJsonNew (Join-Path $helper 'operation-diagnostic.json') @{schemaVersion=1;synthetic=$true;exceptionType=$_.Exception.GetType().FullName;hresult=$_.Exception.HResult;message=$_.Exception.Message;innerType=if($_.Exception.InnerException){$_.Exception.InnerException.GetType().FullName}else{$null};innerHresult=if($_.Exception.InnerException){$_.Exception.InnerException.HResult}else{$null};innerMessage=if($_.Exception.InnerException){$_.Exception.InnerException.Message}else{$null};scriptLine=$_.InvocationInfo.ScriptLineNumber;stage=$report.stage;written=$report.counts.written}}
 $known=@('PATH_REPARSE','FILE_MISSING','HASH_MISMATCH','CONTRACT_INVALID','BASE_IDENTITY','ACCOUNT_SCOPE_MISMATCH','TARGET_SCOPE','TEST_SCOPE','PROCESS_UNVERIFIED','PROCESS_LIVE','STAGING_EXISTS','REPAIR_BUSY','SOURCE_CHANGED','TEST_FAILURE','PREREQUISITE_MISMATCH','STATE_MIXED','HELPER_INSIDE_TARGET','CANDIDATE_NOT_FINAL')
 $report.code=if($known-ccontains$_.Exception.Message){$_.Exception.Message}else{'FILE_OPERATION_FAILED'}
 if($written.Count){$report.rollbackAttempted=$true;try{Restore-RepairWrites $target $backup $contract.entries $written $report;$report.rollbackComplete=$true}catch{if($synthetic){Write-RepairJsonNew (Join-Path $helper 'rollback-diagnostic.json') @{schemaVersion=1;synthetic=$true;exceptionType=$_.Exception.GetType().FullName;hresult=$_.Exception.HResult;message=$_.Exception.Message;innerType=if($_.Exception.InnerException){$_.Exception.InnerException.GetType().FullName}else{$null};innerHresult=if($_.Exception.InnerException){$_.Exception.InnerException.HResult}else{$null};innerMessage=if($_.Exception.InnerException){$_.Exception.InnerException.Message}else{$null};rolledBack=$report.counts.rolledBack;written=$report.counts.written}};$report.rollbackComplete=$false;$report.rollbackCode='ROLLBACK_UNVERIFIED'}}
}finally{if($mutex){if($locked){try{$mutex.ReleaseMutex()}catch{}};$mutex.Dispose()}}
try{
 Assert-RepairRoot $helper;$reportFile=Join-Path $helper ('WB08-prompt-visibility-repair-'+$runId+'.json');Write-RepairJsonNew $reportFile $report
 if($backup){Assert-RepairPlain $backup;Write-RepairJsonNew (Join-Path $backup 'result.json') $report}
 Write-Output ('候选修复结果：'+$report.code+'；报告：'+[IO.Path]::GetFileName($reportFile))
 if($report.code-ceq'PROCESS_LIVE'){Write-Output '请正常关闭验收电脑上的卷宗工作台及其关联窗口，再运行一次修复入口。'}
}catch{Write-Output '候选修复结果保存失败，请保留工具和备份目录。';exit 2}
exit $exitCode
