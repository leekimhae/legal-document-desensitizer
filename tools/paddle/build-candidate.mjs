// Build only a newly composed, hash-frozen source projection. No OCR execution.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync,symlinkSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'vite';
import {resolveConfig} from 'electron-vite';
import {digestFile} from '../portable/zip-write.mjs';
import {indexedZip} from './zip-payload.mjs';

const root=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'../..'));
const id=process.argv[2];assert.match(id??'',/^[A-Za-z0-9][A-Za-z0-9_-]{4,100}$/);
const work=join(root,'.task-work/paddle-build',id),source=join(work,'source');
const evidence=join(root,'artifacts/WB-08/paddle-replacement-20261115/build',id);
const frozen=JSON.parse(readFileSync(join(root,'artifacts/WB-08/paddle-replacement-20261115/source-composition',id,'report.json'),'utf8'));
assert.equal(frozen.status,'SOURCE_COMPOSED_BUILD_PENDING');assert.equal(frozen.sourceRoot,source);
assert.equal(frozen.baselineUnchanged,true);assert.equal(frozen.conflicts.length,0);
assert.ok(!existsSync(evidence),'Build once; preserve failure and use another reviewed candidate');
const child=relative(join(root,'.task-work/paddle-build'),source);
assert.ok(child&&!isAbsolute(child)&&!child.startsWith('..'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
for(const row of frozen.inputs)assert.equal(sha(readFileSync(join(source,row.path))),row.sha256,row.path);
mkdirSync(evidence,{recursive:true});
writeFileSync(join(evidence,'started.json'),JSON.stringify({id,utc:new Date().toISOString(),source,sourceReportSha256:sha(readFileSync(join(root,'artifacts/WB-08/paddle-replacement-20261115/source-composition',id,'report.json')))},null,2)+'\n',{flag:'wx'});
mkdirSync(join(work,'temp'));process.env.TEMP=join(work,'temp');process.env.TMP=join(work,'temp');
process.env.NODE_ENV_ELECTRON_VITE='production';
// These are acquisition/build roots only. The ZIP walks their actual files and
// contains plain regular files; native verification never sees build junctions.
assert.ok(!existsSync(join(source,'node_modules')));symlinkSync(join(root,'node_modules'),join(source,'node_modules'),'junction');
mkdirSync(join(source,'.runtime'));
for(const name of ['python','paddleocr-cpu'])symlinkSync(join(root,'.runtime',name),join(source,'.runtime',name),'junction');
// Recover the unchanged ordinary parser from its verified R4 carrier; the
// checkout intentionally has no local copy. Never touch the old archive/tree.
const baseline=join(root,'releases/portable/WB08-完整复测-R4原生一致性修复-20261113.zip');
assert.equal(digestFile(baseline),'06fdc20782ea88567447defe24a88b605433cdf91bb997144ea13be0f96ae379');
const zip=indexedZip(baseline),prefix='WB08终测-20261112/软件/法律文书脱敏助手-便携版/.runtime/markitdown-0.1.7/';
const parserLock=JSON.parse(readFileSync(join(source,'references/markitdown/runtime-lock.json'),'utf8'));
const parserEntries=zip.entries.filter(e=>e.name.startsWith(prefix));
assert.equal(parserEntries.length,parserLock.files.length);
try{for(const entry of parserLock.files){
 const result=zip.read(prefix+entry.path);assert.equal(result.bytes,entry.bytes);assert.equal(result.sha256,entry.sha256);
 const target=join(source,'.runtime/markitdown-0.1.7',entry.path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,result.data,{flag:'wx'});
}}finally{zip.close();}
process.chdir(source);
for(const[name,fn]of [['build-path-broker.mjs','buildPathBroker'],['build-sidecar-host.mjs','buildSidecarHost'],['build-mineru-host.mjs','buildMineruHost'],['build-secret-prompt.mjs','buildSecretPrompt']]){
 const module=await import(pathToFileURL(join(source,'tools/windows',name)).href);
 module[fn]({rootDir:source,outDir:join(source,'out/native')});
}
const config=(await resolveConfig({root:source,configFile:join(source,'desktop/electron.vite.config.ts')},'build','production')).config;
config.main.plugins=(config.main.plugins??[]).filter(plugin=>plugin?.name!=='build-native-path-broker');
config.main.build.rollupOptions.input={index:join(source,'desktop/electron/main.ts'),'paddle-smoke':join(source,'tools/paddle/vm-smoke.ts')};
config.preload.build.rollupOptions.input={index:join(source,'desktop/electron/preload.ts')};
config.renderer.build.rollupOptions.input={index:join(source,'desktop/renderer/index.html')};
for(const target of ['main','preload','renderer']){
 config[target].cacheDir=join(work,'cache-'+target);
 config[target].build.outDir=join(source,'out',target);
 config[target].build.emptyOutDir=true;
 await build(config[target]);
}
for(const row of frozen.inputs){if(!row.path.startsWith('out/'))assert.equal(sha(readFileSync(join(source,row.path))),row.sha256,'source changed during build: '+row.path);}
const output=join(work,'PaddleOCR-offline-20261115.zip');assert.ok(!existsSync(output));
const {buildPortable}=await import(pathToFileURL(join(source,'tools/portable/build-portable.mjs')).href);
const packageResult=await buildPortable('full',{rootDir:source,out:output});
const packageSummary={entries:packageResult.totals.entries,unpackedBytes:packageResult.totals.unpackedBytes,roles:packageResult.roles,archiveSha256:packageResult.archiveSha256};
const record={schemaVersion:1,id,completed:new Date().toISOString(),source,output,package:packageSummary,
 packageSha256:digestFile(output),packageBytes:statSync(output).size,modelRevision:JSON.parse(readFileSync(join(source,'references/paddle/runtime-lock.json'),'utf8')).modelRevision,
 unchangedInputSources:frozen.inputs.filter(row=>!row.path.startsWith('out/')).length,ocrExecuted:false,r4Started:false};
writeFileSync(join(evidence,'built.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({id,output,bytes:record.packageBytes,sha256:record.packageSha256,modelRevision:record.modelRevision}));
