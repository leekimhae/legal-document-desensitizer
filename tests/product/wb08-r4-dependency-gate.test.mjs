import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const checker=fileURLToPath(new URL('../../tools/wb08/r4-step03/verify-dependencies.ps1',import.meta.url));
const windows={skip:process.platform!=='win32'};
const quote=value=>`'${value.replaceAll("'","''")}'`;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-dependencies-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const root=path.join(base,'tools');fs.mkdirSync(root);
 const sentinel=path.join(base,'business-started.txt');
 const contents={
  'review-ui.ps1':`[IO.File]::WriteAllText(${quote(sentinel)}, 'started')\r\n`,
  'read-state.ps1':"throw 'read-state-was-executed'\r\n",
  'round-bindings.ps1':"throw 'round-bindings-was-executed'\r\n",
  'settings.json':'{"synthetic":true}\n',
 };
 const files=Object.entries(contents).map(([name,text])=>{
  const bytes=Buffer.from(text);fs.writeFileSync(path.join(root,name),bytes);
  return {name,bytes:bytes.length,sha256:sha(bytes),dependencies:name==='review-ui.ps1'?['read-state.ps1','round-bindings.ps1','settings.json']:[]};
 });
 const manifest={schemaVersion:1,kind:'WB08_STEP03_TOOL_DEPENDENCIES',files,entrypoints:['review-ui.ps1']};
 const manifestPath=path.join(root,'tool-dependencies.json');
 const save=()=>fs.writeFileSync(manifestPath,JSON.stringify(manifest));save();
 return {base,root,sentinel,manifest,manifestPath,save};
}

function invoke(f,{root=f.root,manifestPath=f.manifestPath,entry='review-ui.ps1'}={}){
 const script=`$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $reports=@(); $failure=$null
try { & ${quote(checker)} -ToolRoot ${quote(root)} -ManifestPath ${quote(manifestPath)}${entry===null?'':` -EntryFile ${quote(entry)}`} | ForEach-Object { $reports += $_ } } catch { $failure=$_.Exception.Message }
[pscustomobject]@{ reports=@($reports); failure=$failure; version=$PSVersionTable.PSVersion.ToString() } | ConvertTo-Json -Depth 30 -Compress
if ($null -ne $failure) { exit 1 }`;
 const run=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',timeout:20000,windowsHide:true});
 assert.ifError(run.error);assert.equal(run.stderr,'');
 const result=JSON.parse(run.stdout.trim().replace(/^\uFEFF/u,''));
 assert.match(result.version,/^5\.1\./u,'test must run in real Windows PowerShell 5.1');
 return {...result,exitCode:run.status};
}

function failed(result){
 assert.equal(result.exitCode,1);assert.equal(result.reports.length,1,'failure must retain one aggregate report before throwing');
 const report=result.reports[0];assert.equal(report.status,'DEPENDENCIES_FAIL');
 assert.equal(report.loadedToolScripts,0);assert.equal(report.businessStarted,false);assert.ok(result.failure);
 return report;
}

test('missing dependencies are all reported before any tool could run, including the last round binding',windows,t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.root,'read-state.ps1'));fs.unlinkSync(path.join(f.root,'round-bindings.ps1'));
 const result=invoke(f),report=failed(result);
 assert.deepEqual(report.missing,['read-state.ps1','round-bindings.ps1']);
 assert.match(result.failure,/read-state\.ps1/u);assert.match(result.failure,/round-bindings\.ps1/u);
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('valid hashes, sizes and PowerShell syntax pass without executing sentinel tools',windows,t=>{
 const f=fixture(t),result=invoke(f);
 assert.equal(result.exitCode,0,result.failure);assert.equal(result.failure,null);
 assert.deepEqual(result.reports,[{status:'DEPENDENCIES_PASS',filesChecked:4,missing:[],mismatches:[],parseErrors:[],loadedToolScripts:0,businessStarted:false}]);
 assert.equal(fs.existsSync(f.sentinel),false);
 assert.equal(invoke(f,{entry:null}).exitCode,0,'entry selection is optional');
});

test('a same-size hash change fails while also reporting a separate byte-count change',windows,t=>{
 const f=fixture(t);f.manifest.files[1].sha256='0'.repeat(64);f.manifest.files[2].bytes+=1;f.save();
 const report=failed(invoke(f));
 assert.ok(report.mismatches.some(row=>/read-state\.ps1.*sha256/iu.test(row)));
 assert.ok(report.mismatches.some(row=>/round-bindings\.ps1.*bytes/iu.test(row)));
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('a correctly hashed syntactically invalid PowerShell dependency still fails before loading',windows,t=>{
 const f=fixture(t),bad=Buffer.from('function broken {\n');fs.writeFileSync(path.join(f.root,'round-bindings.ps1'),bad);
 Object.assign(f.manifest.files[2],{bytes:bad.length,sha256:sha(bad)});f.save();
 const report=failed(invoke(f));assert.ok(report.parseErrors.some(row=>row.includes('round-bindings.ps1')));
 assert.deepEqual(report.mismatches,[]);assert.equal(fs.existsSync(f.sentinel),false);
});

test('UTF8 scripts without BOM use the same Chinese UI string syntax as the ReadAllText entry',windows,t=>{
 const f=fixture(t),bytes=Buffer.from("$label = '读取类别与本案识别状态'\r\n$label = '运行本案识别'\r\n",'utf8');
 fs.writeFileSync(path.join(f.root,'read-state.ps1'),bytes);
 Object.assign(f.manifest.files[1],{bytes:bytes.length,sha256:sha(bytes)});f.save();
 const result=invoke(f);assert.equal(result.exitCode,0,result.failure);
 assert.deepEqual(result.reports[0].parseErrors,[]);assert.equal(result.reports[0].status,'DEPENDENCIES_PASS');
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('undeclared dependencies and unknown entrypoints fail instead of enabling partial checks',windows,t=>{
 const f=fixture(t);f.manifest.files[0].dependencies.push('undeclared.ps1');f.save();
 const report=failed(invoke(f,{entry:'read-state.ps1'}));
 assert.ok(report.mismatches.some(row=>row.includes('undeclared.ps1')));
 assert.ok(report.mismatches.some(row=>/entry.*read-state\.ps1/iu.test(row)));
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('escaping names and an external manifest cannot authorize files outside ToolRoot',windows,t=>{
 const f=fixture(t);f.manifest.files[2].name='../outside.ps1';f.save();
 assert.ok(failed(invoke(f)).mismatches.some(row=>row.includes('../outside.ps1')));
 const external=path.join(f.base,'external.json');fs.writeFileSync(external,JSON.stringify(f.manifest));
 assert.ok(failed(invoke(f,{manifestPath:external})).mismatches.length>0);
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('empty manifests, duplicate records and a filesystem root fail closed with retained reports',windows,t=>{
 const f=fixture(t);f.manifest.files=[];f.save();failed(invoke(f));
 f.manifest.files=[{name:'review-ui.ps1',bytes:1,sha256:'0'.repeat(64),dependencies:[]},{name:'review-ui.ps1',bytes:1,sha256:'0'.repeat(64),dependencies:[]}];f.save();
 assert.ok(failed(invoke(f)).mismatches.some(row=>/duplicat/iu.test(row)));
 failed(invoke(f,{root:path.parse(f.root).root}));assert.equal(fs.existsSync(f.sentinel),false);
});

test('schema version and dependency collections require their declared JSON types',windows,t=>{
 const f=fixture(t);f.manifest.schemaVersion='1';f.save();failed(invoke(f));
 f.manifest.schemaVersion=1;f.manifest.files[1].dependencies='round-bindings.ps1';f.save();
 assert.ok(failed(invoke(f)).mismatches.some(row=>/invalid record.*read-state\.ps1/iu.test(row)));
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('a junction root and a junction ancestor are rejected instead of traversed',windows,t=>{
 const f=fixture(t),link=path.join(f.base,'linked-tools');fs.symlinkSync(f.root,link,'junction');
 failed(invoke(f,{root:link,manifestPath:path.join(link,'tool-dependencies.json')}));
 const nested=path.join(f.root,'nested');fs.mkdirSync(nested);fs.copyFileSync(f.manifestPath,path.join(nested,'tool-dependencies.json'));
 failed(invoke(f,{root:path.join(link,'nested'),manifestPath:path.join(link,'nested','tool-dependencies.json')}));
 assert.equal(fs.existsSync(f.sentinel),false);
});

test('a reparse point at a dependency leaf is rejected before hashing or parsing its target',windows,t=>{
 const f=fixture(t),leaf=path.join(f.root,'read-state.ps1');fs.unlinkSync(leaf);fs.symlinkSync(f.base,leaf,'junction');
 const report=failed(invoke(f));assert.ok(report.mismatches.some(row=>/read-state\.ps1.*reparse/iu.test(row)));
 assert.equal(fs.existsSync(f.sentinel),false);
});
