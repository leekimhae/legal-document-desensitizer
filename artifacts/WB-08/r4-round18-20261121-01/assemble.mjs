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
const newSources=path.resolve(repo,'tools/wb08/r4-round18');
export function compose(){
 const map=new Map();
 const put=(name,data)=>map.set(name,Buffer.isBuffer(data)?data:Buffer.from(data));
 function rebound(s){return s.replaceAll('full17-20261116-01',p.run).replaceAll('r18-step03-single-20261121-08',p.run)
  .replaceAll('PaddleCandidate-05','PaddleCandidate-08').replaceAll('R17','R18').replaceAll('r17','r18')
  .replaceAll('WB08虚拟机输出-R4-20261113-第17次',p.outputName).replaceAll('WB08-VM-R4-20261113-','WB08-R18-20261121-01-')
  .replaceAll(' -ne 17',' -ne 18').replaceAll('round=17','round=18')
  .replaceAll('WB08虚拟机输出-R4-20261113-第'+String.fromCharCode(36)+'{round}次',p.outputName);}
 const base=path.join(frozen,'r4-full17'), review=base+'-review', tested=path.join(old,'state/main/chain/transfer');
 const from=(dir,n)=>put(n,rebound(source(dir,n)));
 const wanted=new Set(p.steps.filter(s=>s.entry&&s.entry!=='start').map(s=>s.entry+'.ps1'));
 for(const dir of [base,review,base+'-preview',base+'-handoff',path.join(frozen,'r17-control')]){
  for(const n of fs.readdirSync(dir))if(wanted.has(n)||['postcheck.ps1','directory-identity.ps1','run-context.ps1','step1-lib.ps1','native-path.ps1','picker.ps1','controls.ps1','preview-ui.ps1','later-ui.ps1','negative-lib.ps1','step4-ui.ps1','round-bindings.ps1','export-step2.ps1','step03-readiness.ps1'].includes(n)) from(dir,n);
 }
 const restore=(name,fn)=>{const text=map.get(name).toString();put(name,fn(text));};
 restore('step02-activate.ps1',s=>s.slice(0,s.indexOf('$nav=[ordered]'))+source(root,'src/parse-navigation.ps1'));
 restore('preview-ui.ps1',s=>s.replace("+'$') '' '受控发布'",()=>"+'$') $stage.id '受控发布'"));

 restore('later-ui.ps1',s=>s.replace(/function Close-R18ProductNormally[\s\S]*?(?=function Open-R18PositiveCase)/,'').replace(/function Start-R18LaterEntry[\s\S]*?(?=function Open-R18PositiveCase)/,''));
 for(const n of ['load-policy','run-recognition-once','read-recognition','load-review','group-preparation','generate-groups-once','read-resolve','refresh-review-only','review-diagnostics','step03-assertions'])from(tested,n+'.ps1');
 const scope=rebound(source(review,'review-ui.ps1')).split('function Assert-R18ActiveCase')[0];
 const verified=source(tested,'review-ui.ps1');assert(verified.includes('function Assert-R18ActiveCase'));
 put('review-ui.ps1',scope+'function Assert-R18ActiveCase'+verified.split('function Assert-R18ActiveCase')[1]);
 restore('step03-assertions.ps1',s=>s.replace(/(\$bindings.Count|\$ids.Count|\)\.Count) -ne 1\b/g,'$1 -ne 6'));
 for(const n of ['initial-readiness-p3','readiness-poll','pre-create'])put(n+'.ps1',source(newSources,n+'.ps1').replaceAll('Set-R4NativePath','Set-R18NativePath').replaceAll('Find-R4Element','Find-R18Element').replaceAll('fullR4Allowed=$false','fullR4Allowed=$true'));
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
 put('open-bound-case.ps1',source(base+'-handoff','step09-open-positive.ps1').replaceAll('R17','R18').replace("'step09-open-positive'",'$stage.id'));

 put('observe-access.ps1',source(root,'src/observe-access.ps1'));
 const probe=path.join(base+'-handoff','external-tools/工具/授权负例');
 // The existing QA client exercises only grants it requests itself. Bind each operation to this new synthetic workspace.
 const client=source(probe,'probe-client.js').replace('return { workspaceId: reply.workspace.workspaceId, materialId, scope: d.scope() };',
  "if(reply.workspace.workspaceId!==expected.workspaceId||!expected.materialIds.includes(materialId))fail('WRONG_TEST_WORKSPACE');return {workspaceId:expected.workspaceId,materialId,scope:d.scope()};")
  .replace('if (busy) return',"if(tests.some(t=>t.group===group))return {group,verdict:'BLOCKED',reason:'GROUP_ALREADY_RUN'};if (busy) return");
 assert(client.includes('WRONG_TEST_WORKSPACE')&&client.includes('await d.sleep(g.ttlMs + 2000)'));
 const v2Client=client
  .replace('row.ttlMs = reply.result?.ttlMs;', "row.ttlMs = reply.result?.ttlMs; if(uuidPattern.test(reply.result?.grantId ?? '')) row.grantSha256=await hash(reply.result.grantId);")
  .replace(/const after = await current\(t\);\s*if \(after.releaseId === g.releaseId && after.manifestSha256 === g.manifestSha256\)\s*return \{ verdict: 'WAIT', reason: 'PUBLICATION_HAS_NOT_CHANGED' \};/,()=>source(root,'src/wait-publication.inc'))
  .replace("return { verdict: 'PASS', code, releaseId: after.releaseId, previousReleaseId: g.releaseId };",()=>source(root,'src/v2-positive.inc'));
 assert(v2Client.includes('fresh.releaseId !== after.releaseId')&&v2Client.includes('V2_PUBLICATION_TIMEOUT'));
 put('access/probe-client.js',v2Client);put('access/package.json',source(probe,'package.json'));
 const pins=Object.fromEntries(candidate.pins.map(x=>[x.path,x.sha256]));pins['便携清单.json']=p.portable;
 const stub=source(probe,'probe-main.cjs').replace(/^const pins=.*?;$/m,'const pins='+JSON.stringify(pins)+", clientHash='"+sha(Buffer.from(v2Client))+"';")
  .replace("delete process.env.ELECTRON_RENDERER_URL;","if(smoke||software!=="+JSON.stringify(p.install)+")throw Error('RUN_SCOPE');app.setAppPath(software);delete process.env.ELECTRON_RENDERER_URL;")
  .replace('await window.webContents.executeJavaScript(client);',()=>source(root,'src/access-bind.cjs'))
  .replace("writeFileSync(reportPath,JSON.stringify(value,null,2)+'\\n',{encoding:'utf8',flag:'w'});","const tmp=reportPath+'.partial';writeFileSync(tmp,JSON.stringify(value),{flag:'wx'});require('node:fs').renameSync(tmp,reportPath);");
 put('access/probe-main.cjs',stub);
 const protection={...prior.protection,additionalRoots:[...prior.protection.additionalRoots,prior.guestRoot,prior.outputRoot,p.networkRoot]};
 const rows=[...map].map(([name,b])=>({name,...pin(b)}));
 put('runner-config.json',json({run:p.run,install:p.install,guestRoot:p.guestRoot,outputRoot:p.outputRoot,account:p.account,session:1,maxWaitSeconds:90,
  budgets:p.budgets,steps:p.steps,intervalMs:p.intervalMs,protectedAbsentRoots:prior.protectedAbsentRoots,protection,installPins:prior.installPins,files:rows}));
 return map;
}
export function derivedHost(){
 const m=new Map();
 for(const n of ['audit-current-step03.mjs','snapshot-render-verifier.mjs','step03-guard.mjs','audit-step03.mjs']){
 const s=source(path.join(frozen,'r4-full17-review'),n).replaceAll('../../paddle-build/paddle-20261115-05/source/desktop/','../../../../desktop/')
  .replaceAll('full17-20261116-01',p.run).replaceAll('PaddleCandidate-05','PaddleCandidate-08')
  .replaceAll('WB08虚拟机输出-R4-20261113-第17次',p.outputName).replaceAll('WB08虚拟机输出-R4-20261113-第'+String.fromCharCode(36)+'{round}次',p.outputName)
  .replaceAll('round=17','round=18').replace("resources.policy.kind==='none'&&ledger.length===2","resources.policy.kind==='current'&&resources.policy.sequence===2&&ledger.length===6");
 m.set('auditors/'+n,Buffer.from(s));
 }
 const dir=path.join(old,'local-tools');
 const common=source(dir,'common.mjs').replace(/import \{run, guestRoot, install\}[\s\S]*?const psExe/, "import {run, guestRoot, install, task, networkTask, networkRoot, outputRoot, account} from '../plan.mjs';\nexport {run, guestRoot, install, task, networkTask, networkRoot, outputRoot, account};\nexport const root=fileURLToPath(new URL('../',import.meta.url));\nexport const repo=path.resolve(root,'../../..');\nconst psExe")
 .replace('approvedSingleSpecial:true,fullR4Allowed:false,ocrAllowed:false,maxStarts:1','approvedFullR4:true,fullR4Allowed:true,ocrAllowed:true,maxOcr:1,maxDispatches:1')
 .replace('New-TimeSpan -Hours 1','New-TimeSpan -Hours 5');
 m.set('local-tools/common.mjs',Buffer.from(common));
 m.set('local-tools/network.mjs',Buffer.from(source(dir,'network.mjs')));
 const net=source(old,'payload/network/probe.ps1').replaceAll('r18-step03-single-network-20261121-08','r4-round18-network-20261121-01').replaceAll('r18-step03-single-20261121-08',p.run).replaceAll(prior.outputRoot,p.outputRoot);
 m.set('payload/network/probe.ps1',Buffer.from(net));
 m.set('payload/network/context-source.ps1',fs.readFileSync(path.join(old,'payload/network/context-source.ps1')));
 return m;
}

