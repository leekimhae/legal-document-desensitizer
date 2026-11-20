import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inspectR18Sources, prepareR18Auditors, prepareR18Step03, productCommit, verifyR18Package} from './local-tools/prepare-step03.mjs';
import {digestFile} from '../../../tools/portable/zip-write.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
import {account,bytes,digest,enc,guestRoot,install,json,networkRoot,networkTask,outputRoot,pin,read,repo,root,run,save,task,taskCommand,cleanupCommand,quote} from './local-tools/common.mjs';

const oldPackage = 'r18-step03-single-20261120-02';
const oldRun = 'r18-step03-single-20261120-02';
const old = path.resolve(root,'..',oldPackage);
const prior01 = path.resolve(root,'..','r18-step03-single-20261120');
const p3 = path.resolve(root,'..','p3-readiness-verify-20261120');
const received = path.join(old,'state/main/received');
const closeoutCommit='7e560f666f16cea55bf7829256ecbb25dc2f44ea';
const closeoutSha256='38453d09a0db8f3c775ab30775679907a32b54ae1fa0c232e1bc1fcbcf5f0e2a';
const frozenR17Sha256='6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const payload=path.join(root,'payload');
export const chainDynamic=['runtime-facts-seal.json','product-bound.json','product-launch-intent.json','step01-materials.json','parse-proof.json'];
export const pendingSealSha=digest('R18_RUNTIME_FACTS_UNAVAILABLE');
const fold = value => value.replaceAll('\\','/');
const sortRows = rows => rows.sort((a,b)=>a[0]===b[0]?0:a[0]<b[0]?-1:1);

export function auditCloseout() {
  execFileSync('git',['diff','--exit-code',closeoutCommit,'--','artifacts/WB-08/'+oldPackage],{cwd:repo,stdio:'pipe'});
  const rows=sortRows(snapshotTrees([old]).files.map(row=>[fold(path.relative(old,row.path)),row.sha256]));
  assert.equal(rows.length,137,'R18_CLOSEOUT_FILE_COUNT');
  assert.equal(digest(JSON.stringify(rows)),closeoutSha256,'R18_CLOSEOUT_ARCHIVE_PIN');
  const cleanup=read(path.join(received,'completed-task-cleanup.json'));
  assert.equal(cleanup.run,oldRun);
  assert.equal(cleanup.task,'WB08-R18-STEP03-SINGLE-20261120-02');
  assert.deepEqual([cleanup.remaining,cleanup.forceUsed,cleanup.productStartsAdded,cleanup.uiaSamplesAdded,cleanup.closeCallsAdded],[false,false,0,0,0]);
  assert.equal(cleanup.originalCloseStatus,'NOT_STARTED');
  for(const [key,file] of [['xmlSha256','task.xml'],['originalResultSha256','result.json'],['originalCloseSha256','close-proof.json']]) {
    assert.equal(digest(bytes(path.join(received,file))),cleanup[key],'R18_CLOSEOUT_ORIGINAL_PIN');
  }
  const verification=read(path.join(old,'administrative-closeout-verification.json'));
  assert.deepEqual(verification,{...cleanup,cleanupSha256:digest(bytes(path.join(received,'completed-task-cleanup.json'))),vmActions:4});
  const result=read(path.join(received,'result.json'));
  const close=read(path.join(received,'close-proof.json'));
  assert.deepEqual(result.close,close);
  assert.deepEqual([result.status,result.starts,close.status,close.forceUsed,close.closeCalls],['FAIL',0,'NOT_STARTED',false,0]);
  assert.deepEqual(result.fault,{code:'R18_PRIOR_ABSENCE_CHANGED',stage:'PROTECTION_BEFORE'});
  const execution=read(path.join(old,'execution-verification-manual-install.json'));
  assert.equal(execution.manifestSha256,digest(bytes(path.join(old,'manifest.json'))));
  assert.deepEqual([execution.main.requests,execution.protection.hostUnchanged,execution.protection.offlineUnchanged],[0,true,true]);
  assert.deepEqual(read(path.join(old,'state/network/cleanup.json')).remaining,false);
  assert.equal(digest(bytes(path.join(repo,'tools/wb08/r4-round17/initial-readiness.ps1'))),frozenR17Sha256,'R18_FROZEN_R17_PIN');
  return {commit:closeoutCommit,files:rows.length,sha256:closeoutSha256,remaining:false,
    originalCloseStatus:'NOT_STARTED',xmlSha256:cleanup.xmlSha256,frozenR17Sha256};
}

function auditCandidate() {
  const candidate=read(path.join(root,'candidate.json'));
  assert(bytes(path.join(root,'candidate.json')).equals(bytes(path.join(old,'candidate.json'))));
  assert.deepEqual([candidate.id,candidate.productCommit,candidate.install,candidate.vmActions],
    ['paddle-20261120-06',productCommit,install,0]);
  assert.equal(candidate.archive,'.task-work/paddle-build/paddle-20261120-06/PaddleOCR-offline-20261120-06.zip');
  const archive=path.join(repo,candidate.archive);
  assert(fs.lstatSync(archive).isFile() && fs.statSync(archive).size===candidate.bytes);
  assert.equal(digestFile(archive),candidate.sha256,'R18_06_CANDIDATE_BYTES_CHANGED');
  assert.equal(candidate.verifiedMembers+1,candidate.entries);
  assert(candidate.pins.every(p=>!p.path.split('/').some(part=>part==='..') && !path.win32.isAbsolute(p.path)));
  const observation=read(path.join(old,'candidate-install-verification.json'));
  assert.deepEqual([observation.status,observation.install,observation.portableManifest.sha256,observation.productStarts,observation.uiaSamples],
    ['CANDIDATE_06_INSTALL_VERIFIED',install,candidate.payloadManifestSha256,0,0]);
  assert.equal(candidate.payloadManifestSha256,'300a43543ca6ac907ecf332d731abc0db1b09f5709ebbab335bb4e939d019429');
  assert.equal(observation.boundFiles.length,15);
  assert.deepEqual(observation.boundFiles,candidate.pins);
  return candidate;
}

function previousGuestProtection(candidate) {
  const prior=read(path.join(old,'payload/runner/runner-config.json'));
  const last=read(path.join(received,'protection-and-recovery-readback.json'));
  assert.equal(prior.run,oldRun);
  assert.equal(prior.install,install);
  assert.equal(last.run,oldRun);
  assert.deepEqual(last.protectedAbsence.map(row=>row.path),prior.protectedAbsentRoots);
  assert.deepEqual(last.protectedAbsence.map(row=>row.exists),[false,true]);
  const existingOutput=last.protectedAbsence[1].path;
  assert.equal(existingOutput,'C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261120-01');
  const additionalRoots=[...prior.protection.additionalRoots,prior.guestRoot,networkRoot,existingOutput];
  assert.equal(new Set(additionalRoots.map(p=>p.toLowerCase())).size,68);
  const protectedAbsentRoots=[last.protectedAbsence[0].path];
  assert(!additionalRoots.some(p=>p===guestRoot || p===outputRoot || protectedAbsentRoots.includes(p)));
  const installPins=candidate.pins.map(row=>({...row,path:path.win32.join(install,row.path)}));
  assert.deepEqual(installPins,prior.installPins);
  const paths=[...prior.protection.directories.map(r=>r.path),...prior.protection.files.map(r=>r.path),
    ...installPins.map(r=>r.path),...additionalRoots,...protectedAbsentRoots];
  assert.equal(new Set(paths.map(p=>p.toLowerCase())).size,paths.length);
  assert(prior.protection.flatEvidenceFiles.length===10 && paths.every(p=>path.win32.isAbsolute(p) && path.win32.normalize(p)===p));
  return {protection:{...prior.protection,additionalRoots},installPins,protectedAbsentRoots,
    counts:{additionalRoots:68,protectionPaths:paths.length,flatEvidenceFiles:10,absentPaths:1}};
}

function hostKey(file) {
  const hit=fold(file).match(/(?:^|\/)((?:artifacts\/WB-08|tools\/wb08|\.task-work\/r17-preparation-02)(?:\/.+)?)$/u);
  assert(hit && !hit[1].split('/').includes('..'),'R18_PRIOR_HOST_SCOPE');
  return hit[1];
}
function mapPriorHostPath(file) {
  const key=hostKey(file);
  return fs.existsSync(file)?file:path.join(repo,key);
}

export function hostProtection() {
  const previous=read(path.join(p3,'host-protection-before.json')).inventory;
  const roots=[...previous.trees.map(row=>mapPriorHostPath(row.root)),p3,prior01,old];
  const evidence=previous.evidence.map(row=>mapPriorHostPath(row.file));
  assert.equal(new Set(roots.map(p=>p.toLowerCase())).size,45);
  assert.equal(new Set(evidence).size,109);
  const snapshot=snapshotTrees(roots);
  const flat=evidence.map(file=>[hostKey(file),pin(bytes(file))]);
  const content={
    directories:snapshot.directories.map(row=>hostKey(row.path)).sort(),
    files:sortRows(snapshot.files.map(row=>[hostKey(row.path),{bytes:row.bytes,sha256:row.sha256}])),
    flat:sortRows(flat),
  };
  const runtime={
    dirs:snapshot.directories,files:snapshot.files,
    flat:evidence.map(file=>{const st=fs.lstatSync(file);return [file,String(st.ino),st.mtimeMs,st.mode];}),
  };
  return {roots:roots.length,directories:content.directories.length,files:content.files.length,
    flatEvidenceFiles:flat.length,sha256:digest(json(content)),identitySha256:digest(json(runtime))};
}

function fileRows(directory) {
  return sortRows(snapshotTrees([directory]).files.map(row=>[
    fold(path.relative(directory,row.path)),{bytes:row.bytes,sha256:row.sha256},
  ])).map(([name,summary])=>({name,...summary}));
}

const order=[
  ['basic','admission'],['basic','start'],['basic','create'],['basic','import'],['basic','verifyImport'],
  ['basic','parse'],['basic','observeParse'],['chain','exportSettled'],['chain','categories'],['chain','detect'],
  ['chain','recognize'],['chain','capture'],['chain','review'],['chain','group'],['chain','resolve'],
  ['chain','capture'],['chain','snapshot'],['chain','capture'],
];

function networkSpec() {
  const previous=path.join(old,'payload/network');
  const config=read(path.join(old,'payload/runner/runner-config.json'));
  const previousNetwork=JSON.parse(bytes(path.join(old,'manifest.json'))).networkRoot;
  const template=bytes(path.join(previous,'probe.ps1')).toString('utf8');
  const probe=template.replaceAll(previousNetwork,networkRoot)
    .replaceAll(oldRun,run).replaceAll(config.outputRoot,outputRoot).replaceAll(config.install,install);
  assert(probe.includes("status='R18_OFFLINE_CONTEXT_PASS'") && probe.includes(quote(guestRoot)) && probe.includes(quote(outputRoot)));
  assert(!probe.includes(oldRun) && !probe.includes(config.outputRoot));
  return new Map([['probe.ps1',Buffer.from(probe)],['context-source.ps1',bytes(path.join(previous,'context-source.ps1'))]]);
}

function initialData(basicRoot, template, candidate) {
  const previous=previousGuestProtection(candidate);
  const basicTable=read(path.join(basicRoot,'call-table.json'));
  const basicManifest=bytes(path.join(basicRoot,'transfer','manifest.json'));
  const bootstrap=bytes(path.join(root,'local-tools/runner.ps1'));
  const initial=fileRows(path.join(basicRoot,'transfer'));
  const oldRunner=path.join(old,'payload/runner');
  const sources=new Map([
    ['runner.ps1',bootstrap],['context-source.ps1',bytes(path.join(oldRunner,'context-source.ps1'))],
    ['query-pin.cs',bytes(path.join(oldRunner,'query-pin.cs'))],['window-metadata.cs',bytes(path.join(oldRunner,'window-metadata.cs'))],
  ]);
  for (const [name,data] of sources) initial.push({name,...pin(data)});
  const {counts,...protection}=previous;
  const chainIds=['exportSettled','categories','detect','recognize','capture','review','group','resolve','snapshot'];
  const chainEntries=Object.fromEntries(template.manifests[1].entrypoints.map((file,index)=>[chainIds[index],file]));
  const sequence=order.map(([phase,id])=>{
    const entry=phase==='basic'?basicTable.calls[id].entryFile:chainEntries[id];
    assert(entry);
    return {phase,id,entry};
  });
  sources.set('runner-config.json',json({run,guestRoot,outputRoot,install,account,session:1,maxStarts:1,preCreateBudgetMs:30000,
    fullR4Allowed:false,ocrAllowed:false,basicManifestSha256:digest(basicManifest),
    wrapperSha256:digest(template.basic.get('invoke-checked-step03.ps1').bytes),...protection,sequence,initialFiles:initial}));
  return {sources,counts,basicTable};
}

function parseLocally(scripts) {
  const script="$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=[Console]::In.ReadToEnd()|ConvertFrom-Json;foreach($r in $rows){$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($r.text,[ref]$t,[ref]$e);if($e.Count){throw ($r.name+': '+($e.Message -join '|'))}};@{version=$PSVersionTable.PSVersion.ToString();files=$rows.Count}|ConvertTo-Json -Compress";
  const parsed=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',enc(script)],
    {input:JSON.stringify(scripts),encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(parsed.status,0,parsed.stderr);
  const receipt=JSON.parse(parsed.stdout);
  assert.match(receipt.version,/^5\.1\./u);
  assert.equal(receipt.files,scripts.length);
  return receipt;
}

export function makeBindings() {
  const dir=path.join(payload,'runner');
  const main=taskCommand(task,guestRoot,'runner.ps1',digest(bytes(path.join(dir,'runner.ps1'))),
    ' -Root $r -ConfigSha '+quote(digest(bytes(path.join(dir,'runner-config.json')))));
  const net=taskCommand(networkTask,networkRoot,'probe.ps1',digest(bytes(path.join(payload,'network','probe.ps1'))));
  return {main,net};
}

export async function prepareDeployment({lock=false}={}) {
  const closeout=auditCloseout();
  const candidate=auditCandidate();
  const host=hostProtection();
  const template=inspectR18Sources();
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r18-deployment-'));
  try {
    const basicRoot=path.join(work,'basic');
    const basic=await prepareR18Step03(basicRoot);
    prepareR18Auditors(path.join(work,'auditors'));
    const {sources,counts,basicTable}=initialData(basicRoot,template,candidate);
    if (lock) {
      assert(!fs.existsSync(payload) && !fs.existsSync(path.join(root,'manifest.json')),'R18_ALREADY_LOCKED');
      fs.mkdirSync(payload);
      fs.cpSync(basicRoot,path.join(payload,'basic'),{recursive:true,errorOnExist:true,force:false});
      for (const [name,map] of [['runner',sources],['network',networkSpec()]]) {
        const dir=path.join(payload,name);
        fs.mkdirSync(dir);
        for (const [file,data] of map) fs.writeFileSync(path.join(dir,file),data,{flag:'wx'});
      }
    }
    assert.deepEqual(fileRows(path.join(payload,'basic')),fileRows(basicRoot),'R18_BASIC_PAYLOAD_DRIFT');
    verifyR18Package(path.join(payload,'basic'),basic.tableSha256);
    const material=path.win32.basename(JSON.parse(template.basic.get('special-config.json').bytes).input.relativePath);
    const materialPins=['final-closeout-20261112','r4-full-candidate-20261113/outer'].map(dir=>{
      const file='artifacts/WB-08/'+dir+'/materials/positive/'+material;
      const actual=pin(bytes(path.join(repo,file)));
      assert.deepEqual(actual,{bytes:212,sha256:'2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'},'R18_SYNTHETIC_TXT_PIN');
      return {file,...actual};
    });
    for (const [name,map] of [['runner',sources],['network',networkSpec()]]) {
      assert.deepEqual(fs.readdirSync(path.join(payload,name)).sort(),[...map.keys()].sort(),'R18_PAYLOAD_MEMBER_SET');
      for (const [file,data] of map) assert(bytes(path.join(payload,name,file)).equals(data),'R18_PAYLOAD_DRIFT '+file);
    }
    const runtimeSources=[
      fold(path.relative(repo,path.join(root,'local-tools/prepare-step03.mjs'))),
      fold(path.relative(repo,path.join(root,'local-tools/single-material-step03.mjs'))),
      'tools/wb08/r4-step03/checked-bootstrap.mjs','tools/wb08/step03-special/special-scope-template.ps1',
      ...['audit.mjs','seal-runtime.mjs','snapshot-render-verifier.mjs'].map(name=>'tools/wb08/step03-special/'+name),
      ...[...template.basic.values(),...template.chain.values()].flatMap(row=>row.origin?[fold(row.origin)]:[]),
    ];
    const {main,net}=makeBindings();
    const parser=parseLocally([
      ...fileRows(payload).filter(row=>row.name.endsWith('.ps1')).map(row=>({name:row.name,text:bytes(path.join(payload,row.name)).toString('utf8')})),
      ...[...template.chain.values()].filter(row=>row.name.endsWith('.ps1')).map(row=>({name:'chain/'+row.name,text:row.bytes.toString('utf8')})),
      ...[main,net].flatMap(binding=>[['bootstrap',binding.bootstrap],['dispatch',binding.script],['cleanup',cleanupCommand(binding)]]
        .map(([name,text])=>({name:binding.taskName+'/'+name,text}))),
    ]);
    const {identitySha256,...hostPins}=host;
    const manifest={
      kind:'WB08_R18_SINGLE_TXT_DEPLOYMENT',run,task,networkTask,guestRoot,networkRoot,outputRoot,maxStarts:1,preCreateBudgetMs:30000,
      fullR4Allowed:false,ocrAllowed:false,closeout,candidate,guestProtection:counts,hostProtection:hostPins,materialPins,
      basic:{tableSha256:basic.tableSha256,manifestSha256:basicTable.manifestSha256},
      chainTemplate:template.manifests[1].files.map(row=>chainDynamic.includes(row.name)?{name:row.name,runtime:true}:row),
      taskArguments:{main:digest(main.argument),network:digest(net.argument)},
      sources:[...new Set(runtimeSources)].sort().map(file=>({file,...pin(bytes(path.join(repo,file)))})),
      files:[{name:'build.mjs',...pin(bytes(path.join(root,'build.mjs')))},
        {name:'candidate.json',...pin(bytes(path.join(root,'candidate.json')))},
        ...fileRows(path.join(root,'local-tools')).map(row=>({...row,name:'local-tools/'+row.name})),
        ...fileRows(payload).map(row=>({...row,name:'payload/'+row.name}))],
    };
    const manifestBytes=json(manifest);
    const manifestSha256=digest(manifestBytes);
    if(lock) {
      fs.writeFileSync(path.join(root,'manifest.json'),manifestBytes,{flag:'wx'});
      fs.writeFileSync(path.join(root,'manifest.sha256'),manifestSha256+'\n',{flag:'wx'});
    }
    assert(bytes(path.join(root,'manifest.json')).equals(manifestBytes),'R18_DEPLOYMENT_MANIFEST_DRIFT');
    assert.equal(bytes(path.join(root,'manifest.sha256')).toString('utf8'),manifestSha256+'\n','R18_DEPLOYMENT_LOCK_DRIFT');
    return {manifest,manifestSha256,parser,vmActions:0};
  } finally {
    const actual=fs.realpathSync(work);
    assert.equal(path.dirname(actual),fs.realpathSync(os.tmpdir()));
    assert(path.basename(actual).startsWith('wb08-r18-deployment-'));
    fs.rmSync(actual,{recursive:true});
  }
}

if(process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
  const mode=process.argv[2];
  assert(['audit-inputs','lock'].includes(mode),'R18_BUILD_MODE');
  const {manifest,manifestSha256,parser,vmActions}=await prepareDeployment({lock:mode==='lock'});
  console.log(JSON.stringify({run,task,networkTask,manifestSha256,closeout:manifest.closeout,
    basic:manifest.basic,guest:manifest.guestProtection,host:manifest.hostProtection,parser,vmActions}));
}
