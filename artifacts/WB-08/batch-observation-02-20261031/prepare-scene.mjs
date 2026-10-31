import {readFileSync,writeFileSync,openSync,closeSync,existsSync,lstatSync,mkdirSync,readdirSync,copyFileSync,constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {win32 as p,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {hostname} from 'node:os';
export const SOURCE='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件';
const W2='E:\\CodexData\\Home\\worktrees\\wb08-rg64-current-02\\2026案件脱敏软件';
export const COMMIT='7b59e84c4de3c500e41376752c944cc3a1739638';
export const ELECTRON='E:\\CodexData\\Home\\worktrees\\wb08-deps-repair-01\\2026案件脱敏软件\\node_modules\\.pnpm\\electron@44.1.1\\node_modules\\electron\\dist\\electron.exe';
export const ELECTRON_PIN={path:ELECTRON,bytes:245289472,rawSha256:'11246b242f4fb967283b6d50d5800fa30e7c3f43d47353a6d20fc8d6ac07b87f'};
const C=p.join(W2,'artifacts/WB-08/RG64-20261024/batch-observation-01/control-02'),receiptTask=p.join(W2,'.task-work/WB08-BATCH-OBS-01'),attemptTask=p.join(W2,'.task-work/WB08-BATCH-OBS-02');
export const REQUIRED_CONTROLS=Object.freeze(['capture.mjs','acl-roots.mjs','acl-roots.ps1','passive-ipc.mjs','prepare-scene.mjs','ui-flow.mjs','main.mjs','dialog-interface.mjs','run.mjs','package.json']);
const ROOTS=[['python',35,22501299,0],['markitdown-0.1.7',4211,189289963,490],['markitdown-wheelhouse',35,71240144,0],['mineru-3.4.5-cpu',25764,3230830454,2764],['mineru-artifacts',99,2606212526,2]];
const APPROVED=[['synthetic-small-scan.pdf',46383,'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'],['txt-utf8.txt',116,'0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff'],['UI-标题首段同文.txt',49,'71216daf4460e3a7e987a23c6968ecefbbe9bfadd213cb8e5b3bc265b1943907'],['UI-真实标题与重复.txt',75,'f6cf44b2a4221d7453930acf6d40980eb68b79abe527138ae05c163db1284266']];
const ensure=(ok,code)=>{if(!ok)throw Error(code);};
const same=(a,b)=>typeof a==='string'&&p.isAbsolute(a)&&p.resolve(a).toLowerCase()===p.resolve(b).toLowerCase();
const pinShape=x=>x&&p.isAbsolute(x.path??'')&&/^[a-f0-9]{64}$/.test(x.rawSha256??'');
export function validateConfigShape(c){
 ensure(c&&Object.keys(c).sort().join('|')==='schemaVersion scope sourceRoot sourceCommit controlRoot runRoot materialsRoot materialsManifest runtimeReceipt buildReceipt nativePrograms aclRoots electronExecutable controlPins attemptMarker expectedHostname'.split(' ').sort().join('|'),'CONFIG_KEYS');
 ensure(c.schemaVersion===1&&c.scope==='WB08-BATCH-OBS-01'&&c.sourceCommit===COMMIT&&c.expectedHostname==='LEE','PROFILE');
 ensure(c.sourceRoot===SOURCE,'CANONICAL_SOURCE_ROOT');
 for(const [key,value] of Object.entries({sourceRoot:SOURCE,controlRoot:C,runRoot:p.join(p.dirname(SOURCE),'observation-run-02'),materialsRoot:p.join(p.dirname(SOURCE),'batch-inputs-02'),attemptMarker:p.join(attemptTask,'batch-attempt.json'),electronExecutable:ELECTRON}))ensure(same(c[key],value),'BOUND_PATH:'+key);
 for(const [key,value] of Object.entries({materialsManifest:p.join(W2,'artifacts/WB-08/RG64-20261024/g-user-workflow-20261031/batch-observation-reuse.json'),runtimeReceipt:p.join(receiptTask,'runtime-inputs/validation.json'),buildReceipt:p.join(receiptTask,'build/receipt.json')}))ensure(pinShape(c[key])&&same(c[key].path,value),'RECEIPT_PATH:'+key);
 for(const [role,exe,root] of [['ordinary','SidecarHost.exe','markitdown-0.1.7'],['mineru','MineruHost.exe','mineru-3.4.5-cpu']])ensure(same(c.nativePrograms?.[role],p.join(SOURCE,'out/native',exe))&&same(c.aclRoots?.[role],p.join(SOURCE,'.runtime',root)),'ROLE_PATH');
 ensure(Array.isArray(c.controlPins)&&c.controlPins.length>0&&c.controlPins.every(x=>pinShape(x)&&Number.isSafeInteger(x.bytes)&&x.bytes>0&&(same(x.path,ELECTRON)||same(p.dirname(x.path),C))),'CONTROL_PINS');
 const electronPin=c.controlPins.find(x=>same(x.path,ELECTRON));ensure(electronPin?.bytes===ELECTRON_PIN.bytes&&electronPin.rawSha256===ELECTRON_PIN.rawSha256,'ELECTRON_PIN');return validateRequiredControlPins(c);
}
export function validateRequiredControlPins(c){ensure(Array.isArray(c?.controlPins),'CONTROL_PINS');for(const file of REQUIRED_CONTROLS)ensure(c.controlPins.some(x=>same(x.path,p.join(C,file))),'CONTROL_MISSING:'+file);return c;}
export function verifyPin(pin){
 ensure(pinShape(pin),'PIN_SHAPE');const st=lstatSync(pin.path);ensure(st.isFile()&&!st.isSymbolicLink(),'PIN_FILE');const bytes=readFileSync(pin.path),hash=createHash('sha256').update(bytes).digest('hex');ensure(hash===pin.rawSha256&&(pin.bytes===undefined||bytes.length===pin.bytes),'HASH_DRIFT:'+pin.path);return bytes;
}
export function validateReceipts(c,r,b){
 ensure(r.schemaVersion===1&&r.status==='RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY'&&r.targetRoot===c.sourceRoot&&r.sourceCommit===COMMIT&&r.files===30144&&r.bytes===6120074386&&r.pins99===99&&r.roots?.length===5&&r.donorUnmodified===true&&r.nativeOrModelExecuted===false&&pinShape(r.rawManifest)&&pinShape(r.sourceEpoch)&&p.isAbsolute(r.donorRoot),'RUNTIME_RECEIPT');
 for(const [name,files,bytes,directories] of ROOTS){const rows=r.roots.filter(x=>x?.name===name),row=rows[0];ensure(rows.length===1&&row.files===files&&row.bytes===bytes&&row.directories===directories&&row.sourceStable===true&&row.targetPlainAndIndependent===true&&same(row.source,p.join(r.donorRoot,'.runtime',name))&&same(row.target,p.join(c.sourceRoot,'.runtime',name)),'RUNTIME_ROOT:'+name);}
 ensure(b.status==='SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY'&&b.sourceRoot===c.sourceRoot&&b.sourceCommit===COMMIT&&b.nodeVersion==='24.19.0'&&b.pnpmVersion==='11.19.0'&&b.nativeExitCode===0&&b.productionExitCode===0&&Array.isArray(b.files)&&b.files.length>0,'BUILD_RECEIPT');return true;
}
export function validateMaterials(manifest){
 ensure(manifest.schemaVersion===1&&manifest.designApproved===true&&manifest.maxNewBatchAttempts===1&&manifest.materials?.length===4,'MATERIAL_MANIFEST');
 for(const [name,bytes,rawSha256] of APPROVED){const items=manifest.materials.filter(x=>x.name===name);ensure(items.length===1&&items[0].bytes===bytes&&items[0].rawSha256===rawSha256&&p.basename(items[0].path)===name,'FIXED_MATERIAL');verifyPin(items[0]);}return manifest.materials;
}
function plainAncestors(path){let current=p.resolve(path);while(current!==p.dirname(current)){if(existsSync(current)){const stat=lstatSync(current);ensure(!stat.isSymbolicLink()&&stat.isDirectory(),'REPARSE_OR_NON_DIRECTORY:'+current);}current=p.dirname(current);}}
export function validateScene(config){
 const c=validateConfigShape(config);ensure(process.versions.node==='24.19.0'&&hostname().toUpperCase()===c.expectedHostname,'HOST_TOOLCHAIN');
 ensure(!existsSync(c.attemptMarker)&&!existsSync(c.runRoot)&&!existsSync(c.materialsRoot),'OLD_SCENE_OR_ATTEMPT');
 for(const path of [c.sourceRoot,c.runRoot,c.materialsRoot,c.controlRoot,p.dirname(c.attemptMarker),...Object.values(c.aclRoots)])plainAncestors(path);
 const sourceCommit=execFileSync('git',['-C',c.sourceRoot,'rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();ensure(sourceCommit===COMMIT,'SOURCE_HEAD');
 ensure(execFileSync('git',['-C',c.sourceRoot,'status','--porcelain','--untracked-files=no'],{encoding:'utf8',windowsHide:true}).trim()==='','SOURCE_TRACKED_DIRTY');
 const r=JSON.parse(verifyPin(c.runtimeReceipt)),b=JSON.parse(verifyPin(c.buildReceipt));validateReceipts(c,r,b);verifyPin(r.rawManifest);verifyPin(r.sourceEpoch);
 const required=['out/main/index.js','out/preload/index.js','out/renderer/index.html','out/native/SidecarHost.exe','out/native/MineruHost.exe','out/native/PathBroker.exe','out/native/SecretPrompt.exe'];
 for(const item of b.files){ensure(typeof item.relative==='string'&&!p.isAbsolute(item.relative)&&!item.relative.split(/[\\/]/).includes('..'),'BUILD_RELATIVE');verifyPin({...item,path:p.join(c.sourceRoot,item.relative)});}
 for(const relative of required)ensure(b.files.some(x=>x.relative.replaceAll('\\','/')===relative),'BUILD_MISSING:'+relative);
 for(const pin of c.controlPins)verifyPin(pin);
 validateRequiredControlPins(c);
 ensure(same(dirname(fileURLToPath(import.meta.url)),c.controlRoot),'CONTROLLER_LOCATION');
 const sourcePackage=JSON.parse(readFileSync(p.join(c.sourceRoot,'package.json'))),driverPackage=JSON.parse(readFileSync(p.join(c.controlRoot,'package.json')));for(const key of ['name','version','productName'])ensure(sourcePackage[key]===driverPackage[key],'PACKAGE_IDENTITY');
 const materials=validateMaterials(JSON.parse(verifyPin(c.materialsManifest)));return {schemaVersion:1,status:'STATIC_ADMISSION_ONLY',sourceCommit,materials,runtimeReceipt:r,buildReceipt:b,GPassed:false,WB08:false,WB09:false};
}
export function prepareInputs(config){
 const materials=validateMaterials(JSON.parse(verifyPin(config.materialsManifest)));ensure(!existsSync(config.materialsRoot),'OLD_MATERIALS');plainAncestors(p.dirname(config.materialsRoot));mkdirSync(config.materialsRoot);
 for(const item of materials){const destination=join(config.materialsRoot,item.name);copyFileSync(item.path,destination,constants.COPYFILE_EXCL);verifyPin({...item,path:destination});}
 // Filesystem enumeration is the actual file-dialog selection order; manifest is membership only.
 const paths=readdirSync(config.materialsRoot).map(name=>join(config.materialsRoot,name));ensure(paths.length===4,'INPUT_COUNT');return paths;
}
export function claimAttempt(marker,details){const fd=openSync(marker,'wx');try{writeFileSync(fd,JSON.stringify({schemaVersion:1,...details})+'\n');}finally{closeSync(fd);}}


