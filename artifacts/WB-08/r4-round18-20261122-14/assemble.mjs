import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import * as p from './plan.mjs';
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const old=path.resolve(root,'../r18-step03-single-20261121-08');
const frozen=path.resolve(root,'../r4-full-candidate-20261113/full17-20261116-01/tool-preparation-02/prepared-tools-snapshot');
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
export const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const source=(base,name)=>fs.readFileSync(path.join(base,name),'utf8');
export const pin=b=>({bytes:b.length,sha256:sha(b)});
export const prior=read(path.join(old,'payload/runner/runner-config.json'));
export const candidate=read(path.join(old,'candidate.json'));
export const previousFull=path.resolve(root,'../r4-round18-20261121-01');
export const previousRun=path.resolve(root,'../r4-round18-20261121-02');
export const priorRun03=path.resolve(root,'../r4-round18-20261121-03');
export const priorRun04=path.resolve(root,'../r4-round18-20261121-04');
export const priorRun05=path.resolve(root,'../r4-round18-20261121-05');
const priorRun06=path.resolve(root,'../r4-round18-20261121-06');
const priorRun07=path.resolve(root,'../r4-round18-20261121-07');
const priorRun08=path.resolve(root,'../r4-round18-20261121-08');
const priorRun09=path.resolve(root,'../r4-round18-20261121-09');
const priorRun10=path.resolve(root,'../r4-round18-20261122-10');
const priorRun11=path.resolve(root,'../r4-round18-20261122-11');
const priorRun12=path.resolve(root,'../r4-round18-20261122-12');
export const priorRun13=path.resolve(root,'../r4-round18-20261122-13');
const previousManifest=read(path.join(previousFull,'manifest.json'));
const run02Manifest=read(path.join(previousRun,'manifest.json'));
const previousReadback=fs.readFileSync(path.join(previousFull,'state/main/administrative-readback.json'));
const run02Readback=fs.readFileSync(path.join(previousRun,'state/main/administrative-readback.json'));
const run02Cleanup=read(path.join(previousRun,'closeout/administrative-closeout.json'));
const run02Protection=read(path.join(previousRun,'state/main/guest-before.json'));
const run03Manifest=read(path.join(priorRun03,'manifest.json'));
const run03Readback=fs.readFileSync(path.join(priorRun03,'state/main/administrative-readback.json'));
const run03Cleanup=read(path.join(priorRun03,'closeout/administrative-closeout.json'));
const run04Manifest=read(path.join(priorRun04,'manifest.json'));
const run04Readback=fs.readFileSync(path.join(priorRun04,'state/main/administrative-readback.json'));
const run04Cleanup=read(path.join(priorRun04,'closeout/administrative-closeout.json'));
const run05Manifest=read(path.join(priorRun05,'manifest.json'));
const run05Readback=fs.readFileSync(path.join(priorRun05,'state/main/administrative-readback.json'));
const run05Cleanup=read(path.join(priorRun05,'closeout/administrative-closeout.json'));
const run06Manifest=read(path.join(priorRun06,'manifest.json'));
const run06Readback=fs.readFileSync(path.join(priorRun06,'state/main/administrative-readback.json'));
const run06CleanupPins=['task.xml','cleanup.json'].map(name=>({
 path:path.win32.join(run06Manifest.guestRoot,name),...pin(fs.readFileSync(path.join(priorRun06,'state/main',name))),
}));
const run07Manifest=read(path.join(priorRun07,'manifest.json'));
const run07Readback=fs.readFileSync(path.join(priorRun07,'state/main/administrative-readback.json'));
const run07CleanupPins=['task.xml','cleanup.json'].map(name=>({
 path:path.win32.join(run07Manifest.guestRoot,name),...pin(fs.readFileSync(path.join(priorRun07,'state/main',name))),
}));
const run08Manifest=read(path.join(priorRun08,'manifest.json'));
const run08CleanupPins=['administrative-readback.json','task.xml','cleanup.json'].map(name=>({
 path:path.win32.join(run08Manifest.guestRoot,name),...pin(fs.readFileSync(path.join(priorRun08,'state/main',name))),
}));
const run09Manifest=read(path.join(priorRun09,'manifest.json'));
const run09CleanupPins=['result.json','task.xml','cleanup.json'].map(name=>({
 path:path.win32.join(run09Manifest.guestRoot,name),...pin(fs.readFileSync(path.join(priorRun09,'state/main',name))),
}));
const run10Manifest=read(path.join(priorRun10,'manifest.json'));
const run10CleanupPins=['result.json','task.xml','cleanup.json'].map(name=>({
 path:path.win32.join(run10Manifest.guestRoot,name),...pin(fs.readFileSync(path.join(priorRun10,'state/main',name))),
}));
const run11Manifest=read(path.join(priorRun11,'manifest.json'));
const run11CleanupPins=['result.json','task.xml','cleanup.json'].map(name=>({
 path:path.win32.join(run11Manifest.guestRoot,name),...pin(fs.readFileSync(path.join(priorRun11,'state/main',name))),
}));
const run12Manifest=read(path.join(priorRun12,'manifest.json'));
const run12CleanupPins=[
 {branch:'main',guestRoot:run12Manifest.guestRoot,files:['result.json','task.xml','cleanup.json']},
 {branch:'network',guestRoot:run12Manifest.networkRoot,files:['network-result.json','task.xml','cleanup.json']},
].flatMap(({branch,guestRoot,files})=>files.map(name=>({
 path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(path.join(priorRun12,'state',branch,name))),
})));
const run13Manifest=read(path.join(priorRun13,'manifest.json'));
const run13CleanupPins=[
 {branch:'main',guestRoot:run13Manifest.guestRoot,files:['administrative-wait-readback.json','administrative-readback.json','task.xml','cleanup.json']},
 {branch:'network',guestRoot:run13Manifest.networkRoot,files:['network-result.json','task.xml','cleanup.json']},
].flatMap(({branch,guestRoot,files})=>files.map(name=>({
 path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(path.join(priorRun13,'state',branch,name))),
})));
export const releaseProtection={
 algorithm:'WB08-RELEASE-TREE-METADATA-V1',
 manifestPins:run02Protection.existingReleases.map(tree=>{
  const wanted=path.win32.join(tree.root,'CaseRedactor-Paddle','便携清单.json');
  const exact=tree.files.filter(row=>row.path===wanted);
  assert.equal(exact.length,1,'R18_PRIOR_RELEASE_MANIFEST');
  return exact[0];
 }),
};
export const protectedAbsentRoots=[...prior.protectedAbsentRoots,previousManifest.guestRoot,previousManifest.outputRoot,run13Manifest.outputRoot];
export const guestProtection={
 ...prior.protection,
 additionalRoots:[...prior.protection.additionalRoots,prior.guestRoot,prior.outputRoot,previousManifest.networkRoot,
  run02Manifest.networkRoot,run02Manifest.guestRoot,run02Manifest.outputRoot,
  run03Manifest.networkRoot,run03Manifest.guestRoot,run03Manifest.outputRoot,
  run04Manifest.networkRoot,run04Manifest.guestRoot,run04Manifest.outputRoot,
  run05Manifest.networkRoot,run05Manifest.guestRoot,run05Manifest.outputRoot,
  run06Manifest.networkRoot,run06Manifest.guestRoot,run06Manifest.outputRoot,
  run07Manifest.networkRoot,run07Manifest.guestRoot,run07Manifest.outputRoot,
  run08Manifest.networkRoot,run08Manifest.guestRoot,run08Manifest.outputRoot,
  run09Manifest.networkRoot,run09Manifest.guestRoot,run09Manifest.outputRoot,
  run10Manifest.networkRoot,run10Manifest.guestRoot,run10Manifest.outputRoot,
  run11Manifest.networkRoot,run11Manifest.guestRoot,run11Manifest.outputRoot,
  run12Manifest.networkRoot,run12Manifest.guestRoot,run12Manifest.outputRoot,
  run13Manifest.networkRoot,run13Manifest.guestRoot,p.networkRoot],
 files:[...prior.protection.files,
  {path:previousManifest.guestRoot+'-administrative-readback.json',...pin(previousReadback)},
  {path:run02Manifest.guestRoot+'-administrative-readback-fallback.json',...pin(run02Readback)},...run02Cleanup.guestFiles,
  {path:run03Manifest.guestRoot+'-administrative-readback.json',...pin(run03Readback)},...run03Cleanup.guestFiles,
  {path:run04Manifest.guestRoot+'-administrative-readback.json',...pin(run04Readback)},...run04Cleanup.guestFiles,
  {path:run05Manifest.guestRoot+'-administrative-readback.json',...pin(run05Readback)},...run05Cleanup.guestFiles,
  {path:run06Manifest.guestRoot+'-administrative-readback.json',...pin(run06Readback)},...run06CleanupPins,
  {path:run07Manifest.guestRoot+'-administrative-readback.json',...pin(run07Readback)},...run07CleanupPins,
  ...run08CleanupPins,...run09CleanupPins,...run10CleanupPins,...run11CleanupPins,...run12CleanupPins,...run13CleanupPins],
};
const newSources=path.resolve(repo,'tools/wb08/r4-round18');
export function compose(){
 const map=new Map();
 const put=(name,data)=>map.set(name,Buffer.isBuffer(data)?data:Buffer.from(data));
 function rebound(s){return s.replaceAll('full17-20261116-01',p.run).replaceAll('r18-step03-single-20261121-08',p.run)
  .replaceAll('PaddleCandidate-05','PaddleCandidate-08').replaceAll('R17','R18').replaceAll('r17','r18')
  .replaceAll('WB08虚拟机输出-R4-20261113-第17次',p.outputName).replaceAll('WB08-VM-R4-20261113-',p.run.replace('r4-round18','WB08-R18')+'-')
  .replaceAll(p.outputName+'\\正例',p.outputName+'\\positive').replaceAll(p.outputName+'\\负例',p.outputName+'\\negative')
  .replaceAll(' -ne 17',' -ne 18').replaceAll('round=17','round=18')
  .replaceAll('WB08虚拟机输出-R4-20261113-第'+String.fromCharCode(36)+'{round}次',p.outputName);}
 const base=path.join(frozen,'r4-full17'), review=base+'-review', tested=path.join(old,'state/main/chain/transfer');
 const from=(dir,n)=>put(n,rebound(source(dir,n)));
 const wanted=new Set(p.steps.filter(s=>s.entry&&s.entry!=='start').map(s=>s.entry+'.ps1'));
 for(const dir of [base,review,base+'-preview',base+'-handoff',path.join(frozen,'r17-control')]){
  for(const n of fs.readdirSync(dir))if(wanted.has(n)||['postcheck.ps1','directory-identity.ps1','run-context.ps1','step1-lib.ps1','native-path.ps1','picker.ps1','controls.ps1','preview-ui.ps1','later-ui.ps1','negative-lib.ps1','step4-ui.ps1','round-bindings.ps1','export-step2.ps1','step03-readiness.ps1'].includes(n)) from(dir,n);
 }
 const restore=(name,fn)=>{const text=map.get(name).toString();put(name,fn(text));};
 for(const name of ['parse-ui.ps1','step02-activate.ps1','step02-observe.ps1'])put(name,source(root,'src/'+name));
 restore('preview-ui.ps1',s=>s.replace("+'$') '' '受控发布'",()=>"+'$') $stage.id '受控发布'")
  .replaceAll('(Get-R18Windows)','(Get-R18PublicationWindows)'));

 restore('later-ui.ps1',s=>s.replace(/function Close-R18ProductNormally[\s\S]*?(?=function Open-R18PositiveCase)/,'')
  .replace(/function Start-R18LaterEntry[\s\S]*?(?=function Open-R18PositiveCase)/,'')
  .replace("$expected=Join-Path","$directory=if($Kind -ceq 'negative'){'negative'}else{'positive'}\n $expected=Join-Path")
  .replace("+$label+'\\02_Agent",() => "+$directory+'\\02_Agent")
  .replace(/function Test-R18NativeSecretPrompt \{[\s\S]*?\r?\n\}/,
   'function Test-R18NativeSecretPrompt { [R18Ui.Native]::HasVisibleSecretPrompt() }')
  .replace(/function Open-R18PositiveCase[\s\S]*?(?=function Confirm-R18V2PublishDialog)/,
   ()=>source(root,'src/reopen-case.ps1').trimEnd()+'\n')
  .replaceAll('(Get-R18Windows)','(Get-R18PublicationWindows)'));
 restore('controls.ps1',s=>s.replace(/if \(-not \('R18Ui.Native' -as \[type\]\)\) \{[\s\S]*?(?=function Get-R18Windows)/,'')
  .replace(/function Get-R18Dialog[\s\S]*?(?=function Get-R18Tree)/,String.raw`function Get-R18Dialog([string]$Title) {
    if (!$life.active -or !$life.anchor) {throw 'R18_NATIVE_DIALOG_SCOPE'}
    $dialog = Read-R18OwnedCreateDialog $Title $life.anchor.mainPid ([intptr]$life.anchor.handle)
    if (!$dialog) {throw 'R4_DIALOG_COUNT=0'}
    $dialog
}

`)
  .replace(/\$windows = @\(Get-R18Windows\)\r?\n    \$win = if \(\$DialogTitle\) \{Get-R18Dialog \$DialogTitle\} else \{Get-R18Main\}/,
   '$win = if ($DialogTitle) {Get-R18Dialog $DialogTitle} else {Get-R18Main}\n    $windows = if ($DialogTitle) {@($win)} else {@(Get-R18Windows)}'));
 for(const name of ['import-six.ps1','step10-import-negative.ps1','multi-import.ps1','picker-fault.ps1'])
  put(name,source(root,'src/'+name));
 restore('picker.ps1',s=>s.slice(0,s.indexOf('function Confirm-R18Picker'))
  .replace(/^.*ReadAllText.*'native-path\.ps1'.*\r?\n/m,'').trimEnd()+'\n');
 for(const n of ['load-policy','run-recognition-once','read-recognition','load-review','group-preparation','generate-groups-once','read-resolve','refresh-review-only','review-diagnostics','step03-assertions'])from(tested,n+'.ps1');
 const scope=rebound(source(review,'review-ui.ps1')).split('function Assert-R18ActiveCase')[0];
 const verified=source(tested,'review-ui.ps1');assert(verified.includes('function Assert-R18ActiveCase'));
 put('review-ui.ps1',scope+'function Assert-R18ActiveCase'+verified.split('function Assert-R18ActiveCase')[1]);
 restore('step03-assertions.ps1',s=>s.replace(/(\$bindings.Count|\$ids.Count|\)\.Count) -ne 1\b/g,'$1 -ne 6'));
 for(const n of ['initial-readiness-p3','readiness-poll'])put(n+'.ps1',source(newSources,n+'.ps1'));
 put('pre-create.ps1',source(root,'src/create-flow.ps1'));
 put('create-dialog.ps1',source(root,'src/create-dialog.ps1'));
 put('workspace-observe.ps1',source(root,'src/workspace-observe.ps1'));
 put('native-path.ps1',source(root,'src/native-path.ps1'));
 put('native-dialog.cs',source(root,'src/native-dialog.cs'));
 restore('capture-review.ps1',s=>s.replace('$scope=Get-R18Scope',"$scope=Get-R18Scope\nif($stage.id -ceq 'snapshot'){. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))));$null=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase Final}"));
 for(const n of ['query-pin.cs','window-metadata.cs','context-source.ps1'])put(n,fs.readFileSync(path.join(old,'payload/runner',n)));
 const runner=source(old,'local-tools/runner.ps1');
 put('fault.ps1',runner.slice(runner.indexOf('function Get-R18StepFault'),runner.indexOf('function Get-R18Protection')).replace("if ($Stage -cnotin $stages)",'if ($Stage -cnotin (@($config.steps.id)+$stages))'));
 put('step10-create-negative.ps1',map.get('pre-create.ps1').toString().replaceAll('step1-lib.ps1','negative-lib.ps1').replaceAll('product-bound.json','negative-product-bound.json').replaceAll('positive-case.json','negative-case.json').replaceAll('r18-pre-create','negative-pre-create').replaceAll('r18-fill.intent','negative-fill.intent').replaceAll('create-intent.json','negative-create-intent.json').replaceAll('parent-intent.json','negative-parent-intent.json'));
 restore('postcheck.ps1',s=>s.replace('$config.round -eq 17','$config.round -eq 18'));
 restore('run-postcheck.ps1',s=>s.trimEnd()+' -ScanManifestAcls\n');
 const config=read(path.join(base,'run-config.json'));
 Object.assign(config,{run:p.run,round:18,install:p.install,guestRunDir:p.guestRoot,bundle:p.guestRoot,outputName:p.outputName,status:'PINNED_CANDIDATE_08'});
 for(const k of Object.keys(config.digests)) config.digests[k]=candidate.pins.find(x=>x.path===k).sha256;
 put('run-config.json',json(config));
 const materials=[];
 const official=path.resolve(root,'../final-closeout-20261112/materials');
 for(const role of ['positive','negative']){
  for(const n of fs.readdirSync(path.join(official,role)).sort()){
   const key='materials/'+role+'/'+n;
   const data=fs.readFileSync(n.startsWith('06-')?path.join(root,'inputs',key):path.join(official,role,n));
   put(key,data);materials.push({role,path:key,...pin(data)});
  }
 }
 assert.equal(materials.length,7);put('版本与素材清单.json',json({run:p.run,materials}));
 for(const n of ['save-policy.ps1','observe-split.ps1'])put(n,source(root,'src/'+n));
 put('runner.ps1',source(root,'src/runner.ps1'));
 put('release-tree.cs',source(root,'src/release-tree.cs'));
 put('open-bound-case.ps1',source(base+'-handoff','step09-open-positive.ps1').replaceAll('R17','R18').replace("'step09-open-positive'",'$stage.id'));

 const protection=guestProtection;
 const rows=[...map].map(([name,b])=>({name,...pin(b)}));
 put('runner-config.json',json({run:p.run,install:p.install,guestRoot:p.guestRoot,outputRoot:p.outputRoot,account:p.account,session:1,maxWaitSeconds:90,
  budgets:p.budgets,steps:p.steps,intervalMs:p.intervalMs,protectedAbsentRoots,protection,installPins:prior.installPins,releaseProtection,files:rows}));
 return map;
}
export function derivedHost(){
 const m=new Map();
 for(const n of ['audit-current-step03.mjs','snapshot-render-verifier.mjs','step03-guard.mjs','audit-step03.mjs']){
 const s=source(path.join(frozen,'r4-full17-review'),n).replaceAll('../../paddle-build/paddle-20261115-05/source/desktop/','../../../../desktop/')
  .replaceAll('full17-20261116-01',p.run).replaceAll('PaddleCandidate-05','PaddleCandidate-08')
  .replaceAll('WB08虚拟机输出-R4-20261113-第17次',p.outputName).replaceAll('WB08虚拟机输出-R4-20261113-第'+String.fromCharCode(36)+'{round}次',p.outputName)
  .replaceAll(p.outputName+'\\\\正例',p.outputName+'\\\\positive')
  .replaceAll('round=17','round=18').replace("resources.policy.kind==='none'&&ledger.length===2","resources.policy.kind==='current'&&resources.policy.sequence===2&&ledger.length===6");
 m.set('auditors/'+n,Buffer.from(s));
 }
 const dir=path.join(old,'local-tools');
 const common=source(dir,'common.mjs').replace(/import \{run, guestRoot, install\}[\s\S]*?const psExe/, "import {run, guestRoot, install, task, networkTask, networkRoot, outputRoot, account} from '../plan.mjs';\nexport {run, guestRoot, install, task, networkTask, networkRoot, outputRoot, account};\nexport const root=fileURLToPath(new URL('../',import.meta.url));\nexport const repo=path.resolve(root,'../../..');\nconst psExe")
 .replace('approvedSingleSpecial:true,fullR4Allowed:false,ocrAllowed:false,maxStarts:1','approvedFullR4:true,fullR4Allowed:true,ocrAllowed:true,maxOcr:1,maxDispatches:1')
 .replace('New-TimeSpan -Hours 1','New-TimeSpan -Hours 5');
 m.set('local-tools/common.mjs',Buffer.from(common));
 m.set('local-tools/network.mjs',Buffer.from(source(dir,'network.mjs')));
 const net=source(old,'payload/network/probe.ps1').replaceAll('r18-step03-single-network-20261121-08',path.win32.basename(p.networkRoot)).replaceAll('r18-step03-single-20261121-08',p.run).replaceAll(prior.outputRoot,p.outputRoot);
 m.set('payload/network/probe.ps1',Buffer.from(net));
 m.set('payload/network/context-source.ps1',fs.readFileSync(path.join(old,'payload/network/context-source.ps1')));
 return m;
}
