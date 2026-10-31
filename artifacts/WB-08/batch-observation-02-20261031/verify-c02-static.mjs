// Read-only, memory-only scene admission. No config file, marker or launch.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const W='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件',C=W+'/artifacts/WB-08/RG64-20261024/batch-observation-01/control-02';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const pin=file=>{const bytes=fs.readFileSync(file);return {path:file,bytes:bytes.length,rawSha256:createHash('sha256').update(bytes).digest('hex')};};
check(process.versions.node==='24.19.0'&&process.versions.electron===undefined&&process.argv.length===2,'INERT_PINNED_NODE_ONLY');
const scene=await import(pathToFileURL(C+'/prepare-scene.mjs').href),p=path.win32,S=scene.SOURCE;
const tools=scene.REQUIRED_CONTROLS.filter(x=>x.endsWith('.mjs')).concat('evaluate.mjs'),imports=[];
for(const name of tools){await import(pathToFileURL(C+'/'+name).href);imports.push(name);}
const c={schemaVersion:1,scope:'WB08-BATCH-OBS-01',sourceRoot:S,sourceCommit:scene.COMMIT,controlRoot:C,runRoot:p.join(p.dirname(S),'observation-run-02'),materialsRoot:p.join(p.dirname(S),'batch-inputs-02'),materialsManifest:pin(W+'/artifacts/WB-08/RG64-20261024/g-user-workflow-20261031/batch-observation-reuse.json'),runtimeReceipt:pin(W+'/.task-work/WB08-BATCH-OBS-01/runtime-inputs/validation.json'),buildReceipt:pin(W+'/.task-work/WB08-BATCH-OBS-01/build/receipt.json'),nativePrograms:{ordinary:p.join(S,'out/native/SidecarHost.exe'),mineru:p.join(S,'out/native/MineruHost.exe')},aclRoots:{ordinary:p.join(S,'.runtime/markitdown-0.1.7'),mineru:p.join(S,'.runtime/mineru-3.4.5-cpu')},electronExecutable:scene.ELECTRON,controlPins:[...scene.REQUIRED_CONTROLS.map(name=>pin(C+'/'+name)),pin(scene.ELECTRON)],attemptMarker:W+'/.task-work/WB08-BATCH-OBS-02/batch-attempt.json',expectedHostname:'LEE'};
check(!fs.existsSync(C+'/config.actual.json')&&!fs.existsSync(c.attemptMarker),'NO_RUNNABLE_CONFIG_OR_MARKER');
const r=JSON.parse(fs.readFileSync(c.runtimeReceipt.path)),b=JSON.parse(fs.readFileSync(c.buildReceipt.path));check(c.sourceRoot===r.targetRoot&&c.sourceRoot===b.sourceRoot,'LITERAL_ROOT_BINDING');
const admission=scene.validateScene(c);check(admission.status==='STATIC_ADMISSION_ONLY','STATIC_ADMISSION');check(!fs.existsSync(C+'/config.actual.json')&&!fs.existsSync(c.attemptMarker)&&!fs.existsSync(c.runRoot)&&!fs.existsSync(c.materialsRoot),'STATIC_ONLY_POSTCHECK');
console.log(JSON.stringify({schemaVersion:1,status:admission.status,controller:C,sourceRoot:S,sourceCommit:admission.sourceCommit,configMemoryOnly:true,configPublished:false,uiMarkerCreated:false,uiLaunchBudget:0,literalRuntimeSourceMatch:c.sourceRoot===r.targetRoot,literalBuildSourceMatch:c.sourceRoot===b.sourceRoot,requiredRuntimeControls:scene.REQUIRED_CONTROLS.length,controlPinsIncludingElectron:c.controlPins.length,inertImports:imports,materialsVerified:admission.materials.length,originalEvaluatorSha256:pin(C+'/evaluate.mjs').rawSha256,actualMainSha256:pin(C+'/main.mjs').rawSha256,productStarted:false,nativeStarted:false,watcherStarted:false,actualUIBatch:false,GPassed:false,WB08:false,WB09:false},null,2));
