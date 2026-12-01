import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const base=resolve('C:/Users/29628/AppData/Local/Temp/step04-export-5exUqz');
const evidence=resolve('artifacts/candidate-11-guide-word/full-main');
const install=resolve('artifacts/candidate-11-guide-word/最终中文目录自检/CaseRedactor-Paddle');
const saved=JSON.parse(await readFile(join(base,'saved.json'),'utf8'));
assert.equal(saved.workspaceId,'2928860a-d682-4f08-8a8e-1c4d7671c719');
await mkdir(evidence,{recursive:true});
for(const file of ['step04-export-window.cjs','aliases-restore-journey.cjs','step05-history.cjs','step05-native-dialog.cjs','step05-native-dialog.ps1']){
 const target=join(base,'harness',file==='step04-export-window.cjs'?'journey.cjs':file);
 await readFile(target); // Inspect the generated owned fixture before refreshing it.
 await copyFile(resolve('tests/product/fixtures',file),target);
}
const env={...process.env,LOCALAPPDATA:join(base,'local'),STEP04_EVIDENCE_DIR:evidence,STEP04_OPEN_REGISTERED:'1'};
delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
async function run(phase){
 const child=spawn(join(install,'runtime/electron/electron.exe'),[join(base,'harness'),base,install,'aliases',phase],{env,stdio:['ignore','pipe','pipe']});
 let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
 const timer=setTimeout(()=>child.kill(),600000);
 const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done)});clearTimeout(timer);
 const result=JSON.parse(await readFile(join(base,'result.json'),'utf8'));
 await writeFile(join(evidence,phase+'-output.log'),output);
 await writeFile(join(evidence,phase+'.json'),JSON.stringify(result,null,2));
 assert.equal(code,0,JSON.stringify(result));assert.equal(result.stage,'verified');return result;
}
// Creation/recognition/review already passed. Resume only the failed reopen phase.
const result=await run('reopen');assert.ok(result.wordDefaultFullMain);
const foreign=await run('foreign');assert.ok(foreign.publishPathCopied);
const historicalBatch=await run('history');assert.equal(historicalBatch.stage,'verified');
await writeFile(join(evidence,'aliases.json'),JSON.stringify({...result,secondCase:foreign,historicalBatch,resumedFromPassedCreation:true,scope:'Final packaged real Main/case controllers/mapping/renderer/preload/Python/native hosts, source choosers adapted; historical batch uses native chooser driver'},null,2));
console.log('FULL-MAIN-WORD-OK');
