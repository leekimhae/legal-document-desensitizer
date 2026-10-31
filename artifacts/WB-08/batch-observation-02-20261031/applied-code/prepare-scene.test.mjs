import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {join,dirname,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import * as scene from './prepare-scene.mjs';
const {validateConfigShape,validateReceipts,verifyPin,claimAttempt,validateMaterials,prepareInputs,ELECTRON,ELECTRON_PIN}=scene;
const S='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件',W='E:\\CodexData\\Home\\worktrees\\wb08-rg64-current-02\\2026案件脱敏软件';
const C=win32.join(W,'artifacts/WB-08/RG64-20261024/batch-observation-01/control-02'),receiptTask=win32.join(W,'.task-work/WB08-BATCH-OBS-01'),attemptTask=win32.join(W,'.task-work/WB08-BATCH-OBS-02');
const toolNames=['capture.mjs','acl-roots.mjs','acl-roots.ps1','passive-ipc.mjs','prepare-scene.mjs','ui-flow.mjs','main.mjs','dialog-interface.mjs','run.mjs','package.json'];
const fixtureRoot=dirname(fileURLToPath(import.meta.url)),sha='a'.repeat(64),pin=path=>({path,rawSha256:sha});
function config(){return {schemaVersion:1,scope:'WB08-BATCH-OBS-01',sourceRoot:S,sourceCommit:'7b59e84c4de3c500e41376752c944cc3a1739638',controlRoot:C,runRoot:win32.join(win32.dirname(S),'observation-run-02'),materialsRoot:win32.join(win32.dirname(S),'batch-inputs-02'),materialsManifest:pin(win32.join(W,'artifacts/WB-08/RG64-20261024/g-user-workflow-20261031/batch-observation-reuse.json')),runtimeReceipt:pin(win32.join(receiptTask,'runtime-inputs/validation.json')),buildReceipt:pin(win32.join(receiptTask,'build/receipt.json')),nativePrograms:{ordinary:win32.join(S,'out/native/SidecarHost.exe'),mineru:win32.join(S,'out/native/MineruHost.exe')},aclRoots:{ordinary:win32.join(S,'.runtime/markitdown-0.1.7'),mineru:win32.join(S,'.runtime/mineru-3.4.5-cpu')},electronExecutable:ELECTRON,controlPins:[...toolNames.map(name=>({...pin(win32.join(C,name)),bytes:1})),ELECTRON_PIN],attemptMarker:win32.join(attemptTask,'batch-attempt.json'),expectedHostname:'LEE'};}
function receipts(c=config()){
 const r={schemaVersion:1,status:'RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY',targetRoot:S,sourceCommit:c.sourceCommit,files:30144,bytes:6120074386,pins99:99,roots:[['python',35,22501299,0],['markitdown-0.1.7',4211,189289963,490],['markitdown-wheelhouse',35,71240144,0],['mineru-3.4.5-cpu',25764,3230830454,2764],['mineru-artifacts',99,2606212526,2]].map(([name,files,bytes,directories])=>({name,files,bytes,directories,source:'E:\\R16\\.runtime\\'+name,target:win32.join(S,'.runtime',name),sourceStable:true,targetPlainAndIndependent:true})),donorRoot:'E:\\R16',donorUnmodified:true,nativeOrModelExecuted:false,rawManifest:pin('E:\\a'),sourceEpoch:pin('E:\\b')};
 const b={status:'SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY',sourceRoot:S,sourceCommit:c.sourceCommit,nodeVersion:'24.19.0',pnpmVersion:'11.19.0',nativeExitCode:0,productionExitCode:0,files:[{relative:'out/main/index.js',bytes:1,rawSha256:sha}]};return {r,b};
}
test('C02 accepts canonical existing 7b source and designated static-only scene bindings',()=>{
 assert.doesNotThrow(()=>validateConfigShape(config()));assert.equal(scene.SOURCE,S);
 for(const patch of [{sourceCommit:'wrong'},{sourceRoot:W},{runRoot:W},{materialsRoot:W},{expectedHostname:'other'},{profile:'old-G'},{attemptMarker:S+'\\observation-run\\attempt.json'},{nativePrograms:{ordinary:'C:\\SidecarHost.exe',mineru:'C:\\MineruHost.exe'}}])assert.throws(()=>validateConfigShape({...config(),...patch}));
});
test('C01 controls, run root, materials root and marker cannot be substituted',()=>{
 for(const [key,value] of Object.entries({controlRoot:win32.join(W,'artifacts/WB-08/RG64-20261024/batch-observation-01/control'),runRoot:win32.join(win32.dirname(S),'observation-run'),materialsRoot:win32.join(win32.dirname(S),'batch-inputs'),attemptMarker:win32.join(receiptTask,'batch-attempt.json')}))assert.throws(()=>validateConfigShape({...config(),[key]:value}),new RegExp('BOUND_PATH:'+key));
});
test('new marker namespace does not relocate the immutable original runtime/build receipts',()=>{
 assert.doesNotThrow(()=>validateConfigShape(config()));for(const [key,suffix] of [['runtimeReceipt','runtime-inputs/validation.json'],['buildReceipt','build/receipt.json']])assert.throws(()=>validateConfigShape({...config(),[key]:pin(win32.join(attemptTask,suffix))}),new RegExp('RECEIPT_PATH:'+key));
});
test('equivalent backslash source spelling is rejected before the unchanged strict evaluator',()=>{
 assert.throws(()=>validateConfigShape({...config(),sourceRoot:win32.normalize(S)}),/CANONICAL_SOURCE_ROOT/);const {r,b}=receipts();assert.throws(()=>validateReceipts(config(),{...r,targetRoot:win32.normalize(S)},b),/RUNTIME_RECEIPT/);assert.throws(()=>validateReceipts(config(),r,{...b,sourceRoot:win32.normalize(S)}),/BUILD_RECEIPT/);
});
test('dialog helper is a required source-bound C02 control pin',()=>{
 assert.equal(typeof scene.validateRequiredControlPins,'function');assert.doesNotThrow(()=>scene.validateRequiredControlPins(config()));const noHelper=config();noHelper.controlPins=noHelper.controlPins.filter(x=>win32.basename(x.path)!=='dialog-interface.mjs');assert.throws(()=>scene.validateRequiredControlPins(noHelper),/CONTROL_MISSING:dialog-interface.mjs/);assert.throws(()=>validateConfigShape(noHelper),/CONTROL_MISSING:dialog-interface.mjs/);
 const oldPath=config();oldPath.controlPins.find(x=>win32.basename(x.path)==='dialog-interface.mjs').path=win32.join(W,'artifacts/WB-08/RG64-20261024/batch-observation-01/control/dialog-interface.mjs');assert.throws(()=>validateConfigShape(oldPath),/CONTROL_PINS/);
});
test('receipt guards retain all original runtime, source and build requirements',()=>{
 const c=config(),{r,b}=receipts(c);assert.doesNotThrow(()=>validateReceipts(c,r,b));for(const patch of [{files:30143},{targetRoot:'E:\\old'},{pins99:98},{donorUnmodified:false},{nativeOrModelExecuted:true}])assert.throws(()=>validateReceipts(c,{...r,...patch},b));assert.throws(()=>validateReceipts(c,r,{...b,productionExitCode:1}));assert.throws(()=>validateReceipts(c,{...r,roots:['python','markitdown-0.1.7','mineru-3.4.5-cpu','models','x']},b),/RUNTIME_ROOT/);
});
test('raw hash drift and repeat wx marker remain refused without touching old markers',()=>{
 const dir=mkdtempSync(join(fixtureRoot,'pure-pin-')),input=join(dir,'input');writeFileSync(input,'fixed');assert.throws(()=>verifyPin({path:input,bytes:5,rawSha256:sha}));const marker=join(dir,'attempt.json');claimAttempt(marker,{scope:'WB08-BATCH-OBS-01'});assert.ok(existsSync(marker));assert.throws(()=>claimAttempt(marker,{}),/EEXIST/);
});
test('four original materials retain names, sizes, hashes and fresh-folder protection',()=>{
 const manifestPath=config().materialsManifest.path,m=JSON.parse(readFileSync(manifestPath));assert.equal(validateMaterials(m).length,4);for(const patch of [{name:'renamed.pdf'},{bytes:46384},{rawSha256:sha}]){const changed=structuredClone(m);Object.assign(changed.materials[0],patch);assert.throws(()=>validateMaterials(changed));}const dir=mkdtempSync(join(fixtureRoot,'pure-old-input-'));assert.throws(()=>prepareInputs({materialsManifest:{path:manifestPath,rawSha256:createHash('sha256').update(readFileSync(manifestPath)).digest('hex')},materialsRoot:dir}),/OLD_MATERIALS/);
});
