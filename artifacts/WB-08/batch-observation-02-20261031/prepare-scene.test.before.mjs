import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validateConfigShape,validateReceipts,verifyPin,claimAttempt,validateMaterials,prepareInputs,ELECTRON,ELECTRON_PIN} from './prepare-scene.mjs';
const S='E:\\CodexData\\Home\\worktrees\\wb08-batch-observation-01\\2026案件脱敏软件',W='E:\\CodexData\\Home\\worktrees\\wb08-rg64-current-02\\2026案件脱敏软件';
const sha='a'.repeat(64),pin=path=>({path,rawSha256:sha});
function config(){return {schemaVersion:1,scope:'WB08-BATCH-OBS-01',sourceRoot:S,sourceCommit:'7b59e84c4de3c500e41376752c944cc3a1739638',controlRoot:W+'\\artifacts\\WB-08\\RG64-20261024\\batch-observation-01\\control',runRoot:S+'\\..\\observation-run',materialsRoot:S+'\\..\\batch-inputs',materialsManifest:pin(W+'\\artifacts\\WB-08\\RG64-20261024\\g-user-workflow-20261031\\batch-observation-reuse.json'),runtimeReceipt:pin(W+'\\.task-work\\WB08-BATCH-OBS-01\\runtime-inputs\\validation.json'),buildReceipt:pin(W+'\\.task-work\\WB08-BATCH-OBS-01\\build\\receipt.json'),nativePrograms:{ordinary:S+'\\out\\native\\SidecarHost.exe',mineru:S+'\\out\\native\\MineruHost.exe'},aclRoots:{ordinary:S+'\\.runtime\\markitdown-0.1.7',mineru:S+'\\.runtime\\mineru-3.4.5-cpu'},electronExecutable:ELECTRON,controlPins:[ELECTRON_PIN],attemptMarker:W+'\\.task-work\\WB08-BATCH-OBS-01\\batch-attempt.json',expectedHostname:'LEE'};}
test('config accepts only designated fresh independent scene and fixed profile',()=>{
 assert.doesNotThrow(()=>validateConfigShape(config()));
 for(const patch of [{sourceCommit:'wrong'},{sourceRoot:W},{runRoot:W},{materialsRoot:W},{expectedHostname:'other'},{profile:'old-G'},{attemptMarker:S+'\\observation-run\\attempt.json'},{nativePrograms:{ordinary:'C:\\SidecarHost.exe',mineru:'C:\\MineruHost.exe'}}])assert.throws(()=>validateConfigShape({...config(),...patch}));
});
test('receipts reject runtime/build incompleteness and wrong source',()=>{
 const c=config(),r={schemaVersion:1,status:'RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY',targetRoot:S,sourceCommit:c.sourceCommit,files:30144,bytes:6120074386,pins99:99,roots:[['python',35,22501299,0],['markitdown-0.1.7',4211,189289963,490],['markitdown-wheelhouse',35,71240144,0],['mineru-3.4.5-cpu',25764,3230830454,2764],['mineru-artifacts',99,2606212526,2]].map(([name,files,bytes,directories])=>({name,files,bytes,directories,source:'E:\\R16\\.runtime\\'+name,target:S+'\\.runtime\\'+name,sourceStable:true,targetPlainAndIndependent:true})),donorRoot:'E:\\R16',donorUnmodified:true,nativeOrModelExecuted:false,rawManifest:pin('E:\\a'),sourceEpoch:pin('E:\\b')},b={status:'SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY',sourceRoot:S,sourceCommit:c.sourceCommit,nodeVersion:'24.19.0',pnpmVersion:'11.19.0',nativeExitCode:0,productionExitCode:0,files:[{relative:'out/main/index.js',bytes:1,rawSha256:sha}]};
 assert.doesNotThrow(()=>validateReceipts(c,r,b));for(const patch of [{files:30143},{targetRoot:'E:\\old'},{pins99:98},{donorUnmodified:false},{nativeOrModelExecuted:true}])assert.throws(()=>validateReceipts(c,{...r,...patch},b));assert.throws(()=>validateReceipts(c,r,{...b,productionExitCode:1}));
});
test('raw hash drift is rejected and one-shot wx claim cannot be reused',()=>{
 const dir=mkdtempSync(join(process.cwd(),'.superpowers/sdd/2026-10-31-wb08-real-batch-observation/task-3-fixture-')),p=join(dir,'input');writeFileSync(p,'fixed');assert.throws(()=>verifyPin({path:p,bytes:5,rawSha256:sha}));
 const marker=join(dir,'attempt.json');claimAttempt(marker,{scope:'WB08-BATCH-OBS-01'});assert.ok(existsSync(marker));assert.throws(()=>claimAttempt(marker,{}),/EEXIST/);
});

test('receipt roots reject wrong runtime member despite correct aggregate totals',()=>{
 const c=config(),r={schemaVersion:1,status:'RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY',targetRoot:S,sourceCommit:c.sourceCommit,files:30144,bytes:6120074386,pins99:99,roots:['python','markitdown-0.1.7','mineru-3.4.5-cpu','models','x'],donorRoot:'E:\\R16',donorUnmodified:true,nativeOrModelExecuted:false,rawManifest:pin('E:\\a'),sourceEpoch:pin('E:\\b')},b={status:'SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY',sourceRoot:S,sourceCommit:c.sourceCommit,nodeVersion:'24.19.0',pnpmVersion:'11.19.0',nativeExitCode:0,productionExitCode:0,files:[{relative:'out/main/index.js',bytes:1,rawSha256:sha}]};assert.throws(()=>validateReceipts(c,r,b),/RUNTIME_ROOT/);
});


test('fixed material manifest rejects renaming, padding and hash drift; old input folder is refused',()=>{
 const manifestPath=join(process.cwd(),'artifacts/WB-08/RG64-20261024/g-user-workflow-20261031/batch-observation-reuse.json');
 const m=JSON.parse(readFileSync(manifestPath));assert.equal(validateMaterials(m).length,4);
 for(const patch of [{name:'renamed.pdf'},{bytes:46384},{rawSha256:'a'.repeat(64)}]){const changed=structuredClone(m);Object.assign(changed.materials[0],patch);assert.throws(()=>validateMaterials(changed));}
 const dir=mkdtempSync(join(process.cwd(),'.superpowers/sdd/2026-10-31-wb08-real-batch-observation/task-3-old-input-'));assert.throws(()=>prepareInputs({materialsManifest:{path:manifestPath,rawSha256:createHash('sha256').update(readFileSync(manifestPath)).digest('hex')},materialsRoot:dir}),/OLD_MATERIALS/);
});


