import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildRepair} from '../../tools/wb08/r4-host/build-repair.mjs';

const preparation='artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/tool-preparation';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=['bridge.mjs','runtime.mjs','planning.mjs','transport.mjs','start.mjs'];
const gated=['read-view','step03-readiness','load-policy','run-recognition-once','read-recognition','load-review','generate-groups-once','capture-review','read-idle','prepare-name-split','submit-name-split-once','read-after-split','read-name-groups','read-visible-groups','inspect-summary'].map(name=>name+'.ps1');

function fixture(t){
 const repo=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-host-inventory-'));
 t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const put=(file,bytes)=>{const destination=path.join(repo,file);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,bytes);return destination;};
 const operational=['r4-full15/bridge.mjs','r4-full15/start.ps1','r4-full15/stage-helper-libs.ps1','r4-full15/stage-step03-package.ps1','r4-full15/extract-and-verify-step03.ps1','r4-full15/controls.ps1','r4-full15/create-case.ps1','r4-full15/action-create-positive.ps1','r15-control/resume-create.ps1','r15-control/close-after-failure.ps1','r4-full15-handoff/stage-tools.ps1','r4-full15-handoff/later-ui.ps1','r4-full15-handoff/step09-start.ps1','r4-full15-handoff/step10-start.ps1','r4-full15-review/prepare-r12-snapshot-sample.ps1',...gated.map(file=>'r4-full15-review/'+file)];
 while(operational.length<195)operational.push('r4-full15-preview/fixture-'+operational.length+'.ps1');
 const rows=operational.map(file=>{const bytes=Buffer.from('# inert fixture '+file+'\n');const source='.task-work/r15-preparation/'+file,snapshot='prepared-tools-snapshot/'+file;put(source,bytes);put(preparation+'/'+snapshot,bytes);return{source,snapshot,bytes:bytes.length,sha256:sha(bytes)};});
 put(preparation+'/prepared-tools-manifest.json',JSON.stringify({files:195,rows}));
 put(preparation+'/step03-transfer/manifest.json',JSON.stringify({entrypoints:gated}));
 for(const file of gated)put(preparation+'/checked-entries/'+file,'# inert checked wrapper '+file+'\n');
 for(const file of canonical)put('tools/wb08/r4-host/'+file,'// inert canonical '+file+'\n');
 for(const file of ['helper-package/helper-libs.zip','helper-package/helper-libs-expected.json','external-tools.zip'])put(preparation+'/'+file,'inert attachment '+file);
 return{repo,put,rows,output:path.join(repo,'.task-work/repair-fixture')};
}

test('builds a complete classified inventory while disabling the frozen dispatcher and raw gated entries',t=>{
 const f=fixture(t),result=buildRepair({repo:f.repo,output:f.output});
 const table=JSON.parse(fs.readFileSync(path.join(f.output,'call-table.json'),'utf8'));
 assert.equal(table.schemaVersion,1);assert.equal(table.sourceInventoryCount,195);assert.equal(table.checkedWrapperCount,15);
 assert.equal(table.inventory.filter(row=>row.sourceKind==='FROZEN_PREPARED_SOURCE').length,195);
 assert.equal(table.inventory.filter(row=>row.classification==='CHECKED_ENTRYPOINT').length,15);
 assert.equal(fs.existsSync(path.join(f.output,'r4-full15/bridge.mjs')),false);
 assert.ok(fs.existsSync(path.join(f.output,'r4-full15/bridge.mjs.frozen.txt')));
 assert.equal(table.inventory.find(row=>row.file==='r4-full15/bridge.mjs.frozen.txt').originalFile,'r4-full15/bridge.mjs');
 for(const file of ['r4-full15/controls.ps1','r4-full15/stage-step03-package.ps1','r4-full15/extract-and-verify-step03.ps1','r4-full15-review/prepare-r12-snapshot-sample.ps1',...gated.map(name=>'r4-full15-review/'+name)]){
  assert.ok(!table.calls.some(call=>call.file===file),file);assert.ok(table.inventory.find(row=>row.file===file).reason,file);
 }
 assert.equal(table.calls.filter(call=>call.file==='r4-full15/start.ps1').length,1);
 assert.deepEqual(table.calls.find(call=>call.id==='create-positive'),{id:'create-positive',mode:'ui',label:'create-positive',file:'r15-control/resume-create.ps1',extras:['r4-full15/action-create-positive.ps1']});
 for(const file of ['r15-control/close-after-failure.ps1','r4-full15-handoff/step09-start.ps1','r4-full15-handoff/step10-start.ps1',...gated.map(name=>'checked-entries/'+name)])assert.ok(table.calls.some(call=>call.file===file),file);
 assert.equal(new Set(table.calls.map(call=>call.mode+'/'+call.label)).size,table.calls.length);
 assert.equal(table.calls.filter(call=>call.mode==='upload').length,2);
 assert.deepEqual(table.calls.find(call=>call.id==='stage-helper-libs'),{id:'stage-helper-libs',mode:'admin',label:'stage-helper-libs',file:'r4-full15/stage-helper-libs.ps1',extras:['attachments/helper-libs-expected.json']});
 assert.deepEqual(table.calls.find(call=>call.id==='stage-external-tools'),{id:'stage-external-tools',mode:'admin',label:'stage-external-tools',file:'r4-full15-handoff/stage-tools.ps1',extras:[]});
 for(const row of table.inventory){const bytes=fs.readFileSync(path.join(f.output,row.file));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256,row.file);}
 for(const row of f.rows)assert.equal(sha(fs.readFileSync(path.join(f.repo,row.source))),row.sha256,row.source);
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.output,'binding.json'),'utf8')).authorization,'HOST_ONLY');
 assert.equal(result.businessCalls,0);assert.equal(result.productStarted,false);
});

test('rejects a changed source before creating any output',t=>{
 const f=fixture(t);f.put(f.rows[0].source,'changed source');
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/SOURCE_SHA256_DIFFERS/u);
 assert.equal(fs.existsSync(f.output),false);
});

test('rejects a changed frozen snapshot before creating any output',t=>{
 const f=fixture(t);f.put(preparation+'/'+f.rows[0].snapshot,'changed snapshot');
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/SNAPSHOT_SHA256_DIFFERS/u);
 assert.equal(fs.existsSync(f.output),false);
});

test('refuses an existing output root and preserves its contents',t=>{
 const f=fixture(t);fs.mkdirSync(f.output);const sentinel=path.join(f.output,'sentinel.txt');fs.writeFileSync(sentinel,'keep');
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/OUTPUT_EXISTS/u);
 assert.equal(fs.readFileSync(sentinel,'utf8'),'keep');
});

test('rejects missing checked wrappers before creating output',t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.repo,preparation,'checked-entries',gated[0]));
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/ENOENT/u);assert.equal(fs.existsSync(f.output),false);
});

test('rejects traversal in the frozen source manifest',t=>{
 const f=fixture(t);f.rows[0].snapshot='../escape.ps1';f.put(preparation+'/prepared-tools-manifest.json',JSON.stringify({files:195,rows:f.rows}));
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/PATH_OUTSIDE_ROOT/u);assert.equal(fs.existsSync(f.output),false);
});

test('rejects duplicate destination files before creating output',t=>{
 const f=fixture(t);f.rows[1]={...f.rows[0]};f.put(preparation+'/prepared-tools-manifest.json',JSON.stringify({files:195,rows:f.rows}));
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/DUPLICATE_OUTPUT_FILE/u);assert.equal(fs.existsSync(f.output),false);
});

test('refuses an incomplete source inventory',t=>{
 const f=fixture(t);f.put(preparation+'/prepared-tools-manifest.json',JSON.stringify({files:194,rows:f.rows.slice(1)}));
 assert.throws(()=>buildRepair({repo:f.repo,output:f.output}),/EXPECTED_195_PREPARED_SOURCES/u);assert.equal(fs.existsSync(f.output),false);
});
