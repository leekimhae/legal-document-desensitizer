"""Create only the new R16 host admission files; never execute guest code or a broker."""
from pathlib import Path
import hashlib
import json

base = Path(__file__).resolve().parent
previous = base.parent / "full15-20261116-01"
repo = base.parents[3]
sources = {}

def read(name):
    data = (previous / name).read_bytes()
    sources[name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    return data.decode("utf-8-sig")

def put(name, text):
    with (base / name).open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(text)

def rebound(text):
    return (text.replace("R15", "R16").replace("r15", "r16")
            .replace("R14", "R15").replace("r14", "r15")
            .replace("full15-20261116-01", "full16-20261116-01")
            .replace("full14-20261116-01", "full15-20261116-01")
            .replace("第15次", "第16次").replace("第14次", "第15次")
            .replace("round=15", "round=16").replace("round:15", "round:16")
            .replace("round,15", "round,16").replace("round-ne15", "round-ne16")
            .replace("Round=14", "Round=15").replace("Round:14", "Round:15")
            .replace("Round,14", "Round,15").replace("round=14", "round=15")
            .replace("round:14", "round:15").replace("round=15;status", "round=15;status")
            .replace("previousRound,14", "previousRound,15"))

pf_sha = hashlib.sha256((previous / "preflight-binding.json").read_bytes()).hexdigest()
annex = json.loads((previous / "preflight-connection/frozen-directories-annex.json").read_text(encoding="utf-8-sig"))
annex_sha = hashlib.sha256((previous / "preflight-connection/frozen-directories-annex.json").read_bytes()).hexdigest()
closure = json.loads((previous / "protection-before-case.json").read_text(encoding="utf-8-sig"))
assert len(annex["frozenDirectories"]) == 5 and len(closure["directories"]) == 81
assert len(closure["outputIdentity"]) == 3
assert closure["preflightSha256"] == pf_sha and closure["annexSha256"] == annex_sha

def psq(value):
    return "'" + value.replace("'", "''") + "'"

script = rebound(read("preflight-binding.ps1"))
script = script.replace("b353ca6a624b4a120dec12a7429cb5b93ba8c1a4b2006d8bd9fe92fb49657887", pf_sha)
identity_rows = ",\n".join("   @{path=" + psq(row["path"]) + ";id=" + psq(row["id"]) + ";sddl=" + psq(row["sddl"]) + "}" for row in closure["outputIdentity"])
extra_config = """  previousAnnex='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\r15-preflight-context-20261116\\frozen-directories-annex.json'
  previousAnnexSha256='""" + annex_sha + """'
  previousOutputIdentity=@(
""" + identity_rows + "\n  )\n"
script = script.replace("  packageSha256=", extra_config + "  packageSha256=", 1)
script = script.replace("  requiredAdditionalDirectories=@(", "  requiredAdditionalDirectories=@(\n   'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\r15-preflight-context-20261116',\n   'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第15次\\正例',\n   'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第15次\\负例',", 1)
script = script.replace("latest explicit user R4 attempt15 authorization", "latest explicit user R4 attempt16 authorization; stop at first error, no attempt17")
check = """ if($Facts.previousAnnexSha256-cne$config.previousAnnexSha256-or$Facts.previousAnnex.run-cne$config.previousRun-or$Facts.previousAnnex.kind-cne'EXTRA_FROZEN_DIRECTORIES_ANNEX'-or$Facts.previousAnnex.phase-cne'BEFORE_PRODUCT_START'-or$Facts.previousAnnex.productStarted-or$Facts.previousAnnex.businessCalls-ne0-or@($Facts.previousAnnex.frozenDirectories).Count-ne5){throw 'R15_ANNEX_BINDING_REQUIRED'}
 $priorBound=@($Facts.previous.frozenDirectories)+@($Facts.previousAnnex.frozenDirectories)+@($config.previousOutputIdentity)
"""
script = script.replace(" $expected=@(Select-R16FrozenPaths -Paths (@($Facts.previous.frozenDirectories.path)+@($Facts.expectedPaths))", check + " $expected=@(Select-R16FrozenPaths -Paths (@($priorBound.path)+@($Facts.expectedPaths))")
script = script.replace("foreach($prior in @($Facts.previous.frozenDirectories))", "foreach($prior in $priorBound)")
script = script.replace("priorCount=@($Facts.previous.frozenDirectories).Count}", "priorCount=@($Facts.previous.frozenDirectories).Count;annexPath=$config.previousAnnex;annexSha256=$Facts.previousAnnexSha256;annexCount=@($Facts.previousAnnex.frozenDirectories).Count;previousOutputCount=$config.previousOutputIdentity.Count}")
annex_read = """$annexBytes=[IO.File]::ReadAllBytes($config.previousAnnex)
$annexHasher=[Security.Cryptography.SHA256]::Create()
try{$previousAnnexSha256=([BitConverter]::ToString($annexHasher.ComputeHash($annexBytes))).Replace('-','').ToLowerInvariant()}finally{$annexHasher.Dispose()}
if($previousAnnexSha256-cne$config.previousAnnexSha256){throw 'R15_ANNEX_SHA256_DIFFERS'}
$previousAnnex=[Text.Encoding]::UTF8.GetString($annexBytes).TrimStart([char]0xfeff)|ConvertFrom-Json
"""
script = script.replace("$desktopPaths=@(foreach", annex_read + "$desktopPaths=@(foreach", 1)
script = script.replace("(@($previous.frozenDirectories.path)+$desktopPaths+$workspacePaths)", "(@($previous.frozenDirectories.path)+@($previousAnnex.frozenDirectories.path)+@($config.previousOutputIdentity.path)+$desktopPaths+$workspacePaths)")
script = script.replace("previous=$previous;previousSha256=$previousSha256", "previous=$previous;previousSha256=$previousSha256;previousAnnex=$previousAnnex;previousAnnexSha256=$previousAnnexSha256")
script = script.replace("prior=@($previous.frozenDirectories).Count;desktop=", "prior=@($previous.frozenDirectories).Count;priorAnnex=@($previousAnnex.frozenDirectories).Count;priorOutput=$config.previousOutputIdentity.Count;desktop=")
put("preflight-binding.ps1", script)
put("archive-critical-pins.json", read("archive-critical-pins.json"))

runner = rebound(read("run-preflight.ps1"))
runner = runner.replace("param([switch]$PlanOnly,[string]$EvidenceRoot=$PSScriptRoot)", "param([switch]$PlanOnly,[string]$EvidenceRoot=$PSScriptRoot,[string]$BridgeRoot)")
gate = """# Read-only complete call-table preflight must finish before credentials, claims, staging or RPC.
$repoRoot=[IO.Path]::GetFullPath((Join-Path $evidenceRoot '..\\..\\..\\..'))
if([string]::IsNullOrWhiteSpace($BridgeRoot)){$BridgeRoot=Join-Path $repoRoot '.task-work\\r16-preparation'}
$bridgeRoot=[IO.Path]::GetFullPath($BridgeRoot)
$bridge=Join-Path $bridgeRoot 'bridge.mjs'
$tablePath=Join-Path $bridgeRoot 'call-table.json'
$bindingPath=Join-Path $bridgeRoot 'binding.json'
$table=[IO.File]::ReadAllText($tablePath,[Text.Encoding]::UTF8)|ConvertFrom-Json
$binding=[IO.File]::ReadAllText($bindingPath,[Text.Encoding]::UTF8)|ConvertFrom-Json
$sourceManifest=Join-Path $evidenceRoot 'tool-preparation\\prepared-tools-manifest.json'
$sourceSha=(Get-FileHash -LiteralPath $sourceManifest -Algorithm SHA256).Hash.ToLowerInvariant()
if($table.executionScope-cne'ROUND_BOUND'-or$table.run-cne'full16-20261116-01'-or$table.round-ne16-or$table.sourceManifestSha256-cne$sourceSha-or$binding.run-cne$table.run-or$binding.round-ne16-or$binding.sourceManifestSha256-cne$sourceSha){throw 'R16_COMPLETE_TABLE_BINDING_REQUIRED'}
$rawTable=& node $bridge --root $bridgeRoot --preflight
if($LASTEXITCODE-ne0){throw 'R16_COMPLETE_TABLE_PREFLIGHT_FAILED'}
$tableProof=($rawTable|Out-String)|ConvertFrom-Json
$tableSha=(Get-FileHash -LiteralPath $tablePath -Algorithm SHA256).Hash.ToLowerInvariant()
if($tableProof.status-cne'PREFLIGHT_PASS'-or$tableProof.tableSha256-cne$tableSha-or$tableProof.calls-ne@($table.calls).Count-or$binding.callTableSha256-cne$tableSha){throw 'R16_COMPLETE_TABLE_PROOF_REQUIRED'}
"""
runner = runner.replace("$session='", gate + "$session='", 1)
runner = runner.replace("$plan=[ordered]@{run=", "$plan=[ordered]@{tablePreflight=$tableProof.status;tableSha256=$tableSha;callCount=$tableProof.calls;sourceManifestSha256=$sourceSha;bridgeRoot=$bridgeRoot;run=", 1)
put("run-preflight.ps1", runner)

freeze = rebound(read("freeze-host-evidence.mjs"))
freeze = freeze.replace("root=process.cwd()", "root=fileURLToPath(new URL('../../../../',import.meta.url))")
freeze = freeze.replace("const own=relative(base)+'/'", "process.chdir(root);\nconst own=relative(base)+'/'")
freeze = freeze.replace("'tests/product/wb08-r4-attempt14-evidence.test.mjs'", "'tests/product/wb08-r4-attempt14-evidence.test.mjs','tests/product/wb08-r4-attempt15-evidence.test.mjs','docs/verification/WB08-R4-第15次完整复测-20261116.md','artifacts/WB-08/host-tool-preflight-20261116','docs/verification/WB08-宿主名称与启动前预检修复-20261116.md','tools/wb08/r4-host','tests/product/wb08-r4-host-preflight.test.mjs','tests/product/wb08-r4-host-inventory.test.mjs'")
freeze = freeze.replace("exact tracked prior WB08 R4 and dependency/execution evidence", "exact tracked prior WB08 R4, R15 report/archives and host-tool-repair sources/tests/evidence")
freeze_extra = """const protectedRoots=['artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01','.task-work/r15-preparation','.task-work/r15-root','.task-work/r15-control'];
function members(relativeRoot){
 const files=[];
 const visit=directory=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
  const full=path.join(directory,entry.name);assert.ok(!entry.isSymbolicLink(),'PROTECTED_REPARSE_POINT '+relative(full));
  if(entry.isDirectory())visit(full);else{assert.ok(entry.isFile(),'PROTECTED_NON_FILE '+relative(full));files.push(relative(full));}
 }};
 visit(path.join(root,relativeRoot));return files.sort();
}
"""
freeze = freeze.replace("if(mode==='before'){", freeze_extra + "if(mode==='before'){")
freeze = freeze.replace(" const files=[];for(const p of candidates)", " const protectedRootMembership=Object.fromEntries(protectedRoots.map(directory=>[directory,members(directory)]));\n const all=[...new Set([...candidates,...Object.values(protectedRootMembership).flat()])].sort();\n const files=[];for(const p of all)")
freeze = freeze.replace("; no modification of prior files',files}", " plus all913 original R15 files and exact four-root membership; no modification of prior files',protectedRootMembership,files}")
freeze = freeze.replace(" const prior=JSON.parse(fs.readFileSync(before,'utf8')),differences=[];", " const prior=JSON.parse(fs.readFileSync(before,'utf8')),differences=[];\n for(const directory of protectedRoots){try{assert.deepEqual(members(directory),prior.protectedRootMembership[directory]);}catch(error){differences.push({root:directory,error:'PROTECTED_MEMBERSHIP_CHANGED '+error.message});}}")
put("freeze-host-evidence.mjs", freeze)

approval = {
    "run": "full16-20261116-01", "round": 16, "kind": "CURRENT_EXPLICIT_USER_AUTHORIZATION_TRANSCRIBED_FROM_PARENT_TASK",
    "source": "Parent agent relayed the current user's explicit approval; historical 'do not open16' snapshots remain immutable.",
    "authorized": True, "outputName": "WB08虚拟机输出-R4-20261113-第16次", "install": "C:\\PaddleCandidate-05\\CaseRedactor-Paddle",
    "maxProductStart": 1, "stopAtFirstError": True, "nextRoundAllowed": False, "round17Allowed": False,
    "sequence": "02敏感识别→03分组→03复核快照；不提前切页；10步PASS/FAIL/UNKNOWN",
    "context": "DESKTOP-NTBK127\\小李 ordinary session1; PS5.1 STA; original flags; no Bypass; disconnected network; unchanged Paddle05 original entry",
    "executionPerformedByThisPreparation": False,
}
put("approval-source.json", json.dumps(approval, ensure_ascii=False, indent=2) + "\n")
put("user-approval-source.txt", "来源：父代理转达本次用户明确授权，非虚构逐字引用。\n批准第16次完整R4，使用桌面同级新目录 WB08虚拟机输出-R4-20261113-第16次；旧目录/证据不改。\n已部署Paddle05原始入口，普通小李PS5.1/STA/原参数/Restricted/无Bypass/断网。按R4十步顺序，首错即停，不自行开启第17次。\n本文件登记授权；本宿主准备未触达VM/RPC、未启动产品、未创建once。\n")
put("host-preparation-source-manifest.json", json.dumps({"run": "full16-20261116-01", "previousRun": "full15-20261116-01", "scope": "host-only preparation; no VM/RPC/product or once", "sources": sources, "previousPreflightSha256": pf_sha, "previousAnnexSha256": annex_sha, "closureSha256": hashlib.sha256((previous / "protection-before-case.json").read_bytes()).hexdigest()}, ensure_ascii=False, indent=2) + "\n")
print(json.dumps({"run": "full16-20261116-01", "generated": 8, "businessCalls": 0, "vmActions": 0, "onceCreated": False}))
