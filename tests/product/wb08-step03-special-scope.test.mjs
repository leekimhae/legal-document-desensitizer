import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {buildSpecialRuntimeSeal} from '../../tools/wb08/step03-special/seal-runtime.mjs';
const old='artifacts/WB-08/step03-button-visibility-20261116/check-01',guestRoot='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\step03-chain-20261116-01';
const pack=v=>Buffer.from(JSON.stringify(v)+'\n'),sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(){
 // A host-only synthetic rebinding of saved fixture facts; no saved file is
 // modified, no guest is contacted and this never issues an admission proof.
 const config=JSON.parse(fs.readFileSync(old+'/guest-preparation/special-config.json')),proof=JSON.parse(fs.readFileSync(old+'/actual/step01-materials.json')),parse=JSON.parse(fs.readFileSync(old+'/actual/parse-proof.json'));
 Object.assign(config,{kind:'WB08_STEP03_CHAIN_SPECIAL',run:'step03-chain-20261116-01',guestRunDir:guestRoot,mainRunDir:guestRoot,guestToolRoot:guestRoot+'\\step03-tools',caseLabel:'WB08-Step03Chain-20261116-01',outputRoot:'C:\\Users\\小李\\Desktop\\WB08-Step03Chain-20261116-01',enter03Allowed:true,resolveAllowed:true});config.publishRoot=config.outputRoot+'\\positive\\02_Agent脱敏材料';
 Object.assign(proof.workspace,{caseLabel:config.caseLabel,publishRoot:config.publishRoot});
 const product=structuredClone(proof.product),launch={entry:product.entry,launcher:'cmd.exe',arguments:'/d /c start-portable.cmd',expectedApplicationName:'法律文书脱敏助手',outputRoot:config.outputRoot,fullR4:false};
 return {configBytes:pack(config),productBoundBytes:pack(product),launchIntentBytes:pack(launch),proofBytes:pack(proof),parseBytes:pack(parse)};
}
test('host runtime seal is built from exactly four real raw byte buffers and preserves source SHA',()=>{
 const f=fixture(),result=buildSpecialRuntimeSeal(f);assert.equal(result.seal.run,'step03-chain-20261116-01');assert.equal(result.sha256,sha(result.bytes));
 assert.deepEqual(Object.keys(result.seal.refs),['productBound','launchIntent','step01','parse']);
 for(const [key,field]of [['productBound','productBoundBytes'],['launchIntent','launchIntentBytes'],['step01','proofBytes'],['parse','parseBytes']]){assert.equal(result.seal.refs[key].sha256,sha(f[field]));assert.equal(result.seal.refs[key].bytes,f[field].length);}
 const wrong=fixture(),p=JSON.parse(wrong.proofBytes);p.product.mainPid++;wrong.proofBytes=pack(p);assert.throws(()=>buildSpecialRuntimeSeal(wrong),/PRODUCT/);
 const full=fixture(),c=JSON.parse(full.configBytes);c.run='full17-20261116-01';full.configBytes=pack(c);assert.throws(()=>buildSpecialRuntimeSeal(full),/SPECIAL_CONFIG/);
});
test('PowerShell scope parses under 5.1 and rejects changed refs, PID, entry, material set and OCR',()=>{
 const f=fixture(),result=buildSpecialRuntimeSeal(f),config=JSON.parse(f.configBytes),proof=JSON.parse(f.proofBytes),parse=JSON.parse(f.parseBytes),product=JSON.parse(f.productBoundBytes),launch=JSON.parse(f.launchIntentBytes);
 const raws=Object.fromEntries([['productBound','productBoundBytes','product-bound.json'],['launchIntent','launchIntentBytes','product-launch.intent.json'],['step01','proofBytes','step01-materials.json'],['parse','parseBytes','parse-proof.json']].map(([key,field,name])=>[key,{name,bytes:f[field].length,sha256:sha(f[field])}]));
 const live={pid:product.mainPid,uiPid:product.mainPid,exe:product.exe,session:1,startedUtc:product.startedUtc,desktop:'C:\\Users\\小李\\Desktop',localAppData:'C:\\Users\\小李\\AppData\\Local',identity:product.identity,elevated:false};
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-step03-scope-'));
 try{
  const template=fs.readFileSync('tools/wb08/step03-special/special-scope-template.ps1','utf8').replaceAll('__TOOL_ROOT__',guestRoot+'\\step03-tools').replaceAll('__CONFIG_SHA__',sha(f.configBytes)).replaceAll('__SEAL_SHA__',result.sha256);
  const source=path.join(temp,'scope.ps1'),data=path.join(temp,'facts.json');fs.writeFileSync(source,template);fs.writeFileSync(data,pack({config,proof,parse,product,launch,seal:result.seal,live,raws}));
  const q=v=>"'"+v.replaceAll("'","''")+"'";
  const script="$ErrorActionPreference='Stop';$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseFile("+q(source)+",[ref]$tokens,[ref]$errors);if($errors.Count){throw 'SCOPE_SYNTAX'};. ([scriptblock]::Create([IO.File]::ReadAllText("+q(source)+")));function Facts{[IO.File]::ReadAllText("+q(data)+")|ConvertFrom-Json};function Check($f){Assert-Step03SpecialFacts $f.config $f.proof $f.parse $f.product $f.launch $f.seal $f.live $f.raws};Check (Facts);$changes=@({param($f)$f.live.uiPid++},{param($f)$f.raws.parse.sha256='0'*64},{param($f)$f.seal.refs|Add-Member NoteProperty extra @{}},{param($f)$f.proof.materials+=@($f.proof.materials[0])},{param($f)$f.parse.noOCR=$false},{param($f)$f.launch.arguments='/c other.cmd'},{param($f)$f.live.elevated=$true},{param($f)$f.live.startedUtc='2026-01-01T00:00:00Z'});$rejected=0;foreach($change in $changes){$f=Facts;&$change $f;try{Check $f;throw 'MUTATION_WAS_ACCEPTED'}catch{if($_.Exception.Message-eq'MUTATION_WAS_ACCEPTED'){throw};$rejected++}};[ordered]@{status='SPECIAL_SCOPE_TEST_PASS';rejected=$rejected;psMajor=$PSVersionTable.PSVersion.Major}|ConvertTo-Json";
  const r=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});assert.equal(r.status,0,r.stderr);const report=JSON.parse(r.stdout);assert.equal(report.status,'SPECIAL_SCOPE_TEST_PASS');assert.equal(report.rejected,8);assert.equal(report.psMajor,5);
  assert.match(template,/Read-Step03SpecialFile 'runtime-facts-seal\.json' '[a-f0-9]{64}'/u);assert.match(template,/Get-R16Main/u);assert.match(template,/Assert-Step03SpecialDocument/u);
 }finally{for(const name of fs.readdirSync(temp))fs.unlinkSync(path.join(temp,name));fs.rmdirSync(temp);}
});
