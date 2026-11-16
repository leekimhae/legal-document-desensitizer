import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {buildRound16,rebindRound16,zipStored} from '../../tools/wb08/r4-host/build-round16.mjs';
import {preflightTable,prepare} from '../../tools/wb08/r4-host/planning.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));

test('round16 rebinding updates numeric guards and word forms without changing product hashes',()=>{
 const pin='a'.repeat(64),input=`R15 r15-control r4-full15 full15-20261116-01 第15次 第15轮 round-15 round15 round 15 round-fifteen ROUND_FIFTEEN .round -ne 15 .round -eq 15 assert.equal(cfg.round,15) ${pin}`;
 const result=rebindRound16(input);
 assert.match(result,/R16 r16-control r4-full16 full16-20261116-01 第16次 第16轮 round-16 round16 round 16 round-sixteen ROUND_SIXTEEN/u);
 assert.match(result,/\.round -ne 16 \.round -eq 16 assert.equal\(cfg.round,16\)/u);assert.ok(result.endsWith(pin));
});

test('stored ZIP emits UTF8 leaf names, valid standard headers and exact member bytes',()=>{
 const zip=zipStored([{name:'a.txt',bytes:Buffer.from('abc')},{name:'目录/b.json',bytes:Buffer.from('{}')}]);
 assert.equal(zip.readUInt32LE(0),0x04034b50);assert.equal(zip.readUInt16LE(6),0x800);assert.equal(zip.readUInt32LE(14),0x352441c2);
 assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);assert.equal(zip.readUInt16LE(zip.length-12),2);
 assert.ok(zip.includes(Buffer.from('目录/b.json')));assert.ok(zip.includes(Buffer.from('abc')));
});

test('fresh round16 preparation regenerates all source, dependency, wrapper and archive bindings without dispatch',async t=>{
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r16-tools-'));
 t.after(()=>fs.rmSync(fixture,{recursive:true,force:true}));
 const workRoot=path.join(fixture,'r16-preparation'),artifactRoot=path.join(fixture,'tool-preparation');
 const proofToolFile=path.join(fixture,'stage-current-proof.mjs');fs.writeFileSync(proofToolFile,'// Inert proof protocol test fixture; never imported.\n');
 const result=await buildRound16({repo,workRoot,artifactRoot,proofToolFile});
 assert.equal(result.vmActions,0);assert.equal(result.businessStarted,false);assert.equal(result.productStarted,false);
 const source=read(path.join(artifactRoot,'prepared-tools-manifest.json'));
 assert.equal(source.files,195);assert.equal(source.run,'full16-20261116-01');assert.equal(source.round,16);
 for(const row of source.rows){const data=fs.readFileSync(row.source);assert.equal(data.length,row.bytes);assert.equal(sha(data),row.sha256);assert.equal(sha(fs.readFileSync(path.join(artifactRoot,row.snapshot))),row.sha256);}
 const canonicalLeaves=source.rows.filter(row=>row.priorSourceKind==='CANONICAL_FROZEN02_FULL_LEAF_REBOUND');assert.equal(canonicalLeaves.length,5);
 for(const row of canonicalLeaves){const old=fs.readFileSync(path.join(repo,'artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/tool-preparation',row.priorSnapshot),'utf8');assert.equal(fs.readFileSync(row.source,'utf8'),rebindRound16(old));}
 const config=read(path.join(workRoot,'r4-full16/run-config.json'));assert.equal(config.round,16);assert.equal(config.outputName,'WB08虚拟机输出-R4-20261113-第16次');
 assert.equal(fs.existsSync(path.join(workRoot,'r4-full16/bridge.mjs')),false);assert.ok(fs.existsSync(path.join(workRoot,'r4-full16/bridge.mjs.frozen.txt')));
 const dependencies=read(path.join(artifactRoot,'step03-transfer/manifest.json'));assert.equal(dependencies.files.length,21);assert.equal(dependencies.entrypoints.length,15);assert.equal(dependencies.round16Started,false);assert.equal('round13Started' in dependencies,false);
 for(const row of dependencies.files){const bytes=fs.readFileSync(path.join(artifactRoot,'step03-transfer',row.name));assert.equal(sha(bytes),row.sha256);assert.equal(bytes.length,row.bytes);if(dependencies.entrypoints.includes(row.name)){assert.equal(row.entryGate,'BEFORE_ANY_HELPER_LOAD');assert.match(bytes.toString(),/Generated dependency gate/u);}}
 const manifestSha=sha(fs.readFileSync(path.join(artifactRoot,'step03-transfer/manifest.json')));
 for(const name of dependencies.entrypoints){const wrapper=fs.readFileSync(path.join(workRoot,'checked-entries',name),'utf8');assert.ok(wrapper.includes(manifestSha));assert.ok(wrapper.includes('full16-20261116-01'));assert.ok(!wrapper.includes('full15-'));}
 const packages=read(path.join(artifactRoot,'packages.json'));
 for(const kind of ['step03','helpers','external']){const bytes=fs.readFileSync(path.join(artifactRoot,packages[kind].archive));assert.equal(bytes.length,packages[kind].bytes);assert.equal(sha(bytes),packages[kind].sha256);assert.equal(bytes.readUInt16LE(bytes.length-12),packages[kind].entries);}
 const expected=read(path.join(artifactRoot,'helper-package/helper-libs-expected.json'));assert.equal(expected.run,source.run);assert.equal(expected.sha256,packages.helpers.sha256);assert.equal(expected.sourceConfigurationSha256,sha(fs.readFileSync(path.join(workRoot,'r4-full16/run-config.json'))));
 const table=read(path.join(workRoot,'call-table.json'));assert.equal(table.executionScope,'ROUND_BOUND');assert.equal(table.round,16);assert.equal(table.sourceManifestSha256,sha(fs.readFileSync(path.join(artifactRoot,'prepared-tools-manifest.json'))));
 assert.equal(read(path.join(workRoot,'binding.json')).authorization,'HOST_ONLY');
 assert.ok(table.inventory.some(row=>row.file==='stage-current-proof.mjs'&&row.classification==='CANONICAL_HOST_TOOL'));
 assert.equal(table.phaseDataProtocols[0].remoteName,'step03-current-scan-valid.json');assert.equal(fs.existsSync(path.join(workRoot,'step03-current-scan-valid.json')),false);
 const report=preflightTable(workRoot);assert.equal(report.status,'PREFLIGHT_PASS');assert.equal(report.stagedCalls,150);assert.equal(report.readbackTemplates,19);
 assert.equal(prepare(workRoot,['ui','create-positive','r16-control/resume-create.ps1','r4-full16/action-create-positive.ps1']).plan.actionName.startsWith('action-create-positive-'),true);
 assert.ok(table.calls.some(row=>row.id==='prestart-offline'&&row.file==='preflight/prestart-offline.ps1'));
 assert.ok(table.calls.some(row=>row.mode==='fetch'&&row.label==='step01-materials.json'));
 await assert.rejects(buildRound16({repo,workRoot,artifactRoot,proofToolFile}),/FRESH_R16_ROOTS_REQUIRED/u);
});
