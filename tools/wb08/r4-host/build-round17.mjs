import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {checkedBootstrap} from '../r4-step03/checked-bootstrap.mjs';
import {preflightTable} from './planning.mjs';
import {collectAuditorImportClosure} from './stage-current-proof.mjs';

const RUN='full17-20261116-01';
const OLD='artifacts/WB-08/r4-full-candidate-20261113/full16-20261116-01/tool-preparation';
const ARTIFACT='artifacts/WB-08/r4-full-candidate-20261113/'+RUN+'/tool-preparation-02';
const CANONICAL=['bridge.mjs','runtime.mjs','planning.mjs','transport.mjs','start.mjs','stage-current-proof.mjs'];
const GUEST_ROOT='C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\'+RUN;
const INSTALL=String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const normalize=value=>value.replaceAll('\\','/');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,''));
const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:'wx'});};

/** Read-only prerequisite for the one positive-case creation; never clicks. */
export function createReadinessGuard(){return `function Assert-R17CreateReadiness {
 foreach($name in @('create-intent.json','parent-intent.json','positive-case.json')){if(Test-Path -LiteralPath (Join-Path $RunDir $name)){throw 'R17_CREATE_ALREADY_RECORDED'}}
 $found=@();for($index=1;$index-le12;$index++){$label='initial-casefield-readiness-observe-'+$index.ToString('00');$path=Join-Path $RunDir ('bridge-'+$label+'.json');if([IO.File]::Exists($path)){if($index-ne($found.Count+1)){throw 'R17_READINESS_RECEIPT_CHAIN_GAP'};$found+=@([pscustomobject]@{index=$index;label=$label;value=(Read-StepJson $path)})}}
 if(!$found.Count){throw 'R17_INITIAL_READINESS_REQUIRED'};$latest=$found[-1];$receipt=$latest.value;$rows=@($receipt.output)
 if($receipt.success-isnot[bool]-or!$receipt.success-or$receipt.identity-cne'DESKTOP-NTBK127\\小李'-or$receipt.elevated-ne$false-or$receipt.session-ne1-or$receipt.expectedRemoteSha256-cnotmatch'^[a-f0-9]{64}$'-or$receipt.remoteSha256-cne$receipt.expectedRemoteSha256-or$rows.Count-ne1){throw 'R17_READINESS_RECEIPT_INVALID'}
 $ready=$rows[0];if($ready.status-cnotin@('READY_TO_FILL','READY_TO_CREATE')-or$ready.observationIndex-ne$latest.index-or$ready.expectedLabel-cne$latest.label-or$ready.elapsedMs-lt0-or$ready.elapsedMs-gt30000-or$ready.totalElapsedMs-lt$ready.elapsedMs-or$ready.totalElapsedMs-gt360000){throw 'R17_INITIAL_READINESS_NOT_READY'}
 $receiptPath=Join-Path $RunDir 'bridge-start-product.json';if($ready.anchor.receiptPath-cne$receiptPath-or$ready.anchor.receiptSha256-cne(Get-StepHash $receiptPath)){throw 'R17_READINESS_START_RECEIPT_CHANGED'}
 $product=Get-StepProcess;if($ready.anchor.mainPid-ne$product.mainPid-or$ready.anchor.startedUtc-cne$product.startedUtc-or$ready.anchor.session-ne$product.session){throw 'R17_READINESS_PRODUCT_CHANGED'}
 foreach($field in @('mainPid','startedUtc','exe','entry','mainSha256','identity','session')){if($ready.lastSample.product.$field-cne$product.$field){throw ('R17_READINESS_LIVE_PRODUCT_DIFFERS '+$field)}}
}
Assert-R17CreateReadiness
`;}

export function rebindRound17(text){
 return text.replaceAll('full12-20261115-01',RUN).replaceAll('full16-20261116-01',RUN)
  .replaceAll('full16','full17').replaceAll('R16','R17').replaceAll('r16','r17')
  .replaceAll('R12','R17').replaceAll('r12','r17').replaceAll('R4Ui','R17Ui').replace(/([A-Za-z]+)-R4(?=[A-Z])/gu,'$1-R17')
  .replaceAll('第16次','第17次').replaceAll('第12次','第17次').replaceAll('第16轮','第17轮').replaceAll('round-16','round-17').replaceAll('round16','round17')
  .replaceAll('round 16','round 17').replaceAll('round-sixteen','round-seventeen').replaceAll('ROUND_SIXTEEN','ROUND_SEVENTEEN')
  .replace(/(\.round\s+-(?:ne|eq)\s+)16\b/gu,(_,prefix)=>prefix+'17')
  .replace(/(assert\.equal\(cfg\.round,)16\b/gu,(_,prefix)=>prefix+'17');
}

function safeJoin(root,relative){
 const pieces=normalize(relative).split('/');
 if(path.isAbsolute(relative)||pieces.some(part=>!part||part==='.'||part==='..'))throw Error('UNSAFE_RELATIVE_PATH '+relative);
 return path.join(root,...pieces);
}

function crc32(bytes){
 let crc=0xffffffff;
 for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return(crc^0xffffffff)>>>0;
}

/** Deterministic standard ZIP, stored members; never invokes an external process. */
export function zipStored(members){
 const local=[],central=[],seen=new Set();let offset=0;
 for(const {name,bytes}of [...members].sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  safeJoin('.',name);if(seen.has(name.toLowerCase()))throw Error('ZIP_DUPLICATE_MEMBER');seen.add(name.toLowerCase());
  const filename=Buffer.from(name,'utf8'),crc=crc32(bytes),head=Buffer.alloc(30),directory=Buffer.alloc(46);
  head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(0x800,6);head.writeUInt16LE(0x5d70,12);
  head.writeUInt32LE(crc,14);head.writeUInt32LE(bytes.length,18);head.writeUInt32LE(bytes.length,22);head.writeUInt16LE(filename.length,26);
  directory.writeUInt32LE(0x02014b50,0);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);directory.writeUInt16LE(0x800,8);directory.writeUInt16LE(0x5d70,14);
  directory.writeUInt32LE(crc,16);directory.writeUInt32LE(bytes.length,20);directory.writeUInt32LE(bytes.length,24);directory.writeUInt16LE(filename.length,28);directory.writeUInt32LE(offset,42);
  local.push(head,filename,bytes);central.push(directory,filename);offset+=head.length+filename.length+bytes.length;
 }
 const index=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(members.length,8);end.writeUInt16LE(members.length,10);end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,index,end]);
}

function directoryMembers(root,relative=''){
 return fs.readdirSync(path.join(root,relative),{withFileTypes:true}).flatMap(entry=>{
  const name=relative?relative+'/'+entry.name:entry.name;
  if(entry.isDirectory())return directoryMembers(root,name);
  if(!entry.isFile())throw Error('PACKAGE_NON_REGULAR_FILE '+name);
  return[{name,bytes:fs.readFileSync(path.join(root,name))}];
 });
}

/** All effects are new local files. No VM, broker, credential or product access. */
export async function buildRound17({repo=fileURLToPath(new URL('../../../',import.meta.url)),workRoot,artifactRoot,templateRoot,prestartFile,proofToolFile,auditorSourceRoot,readinessFile,preservationRoot,guestProtectionRoot}={}){
 repo=path.resolve(repo);workRoot=path.resolve(workRoot??path.join(repo,'.task-work/r17-preparation-02'));artifactRoot=path.resolve(artifactRoot??path.join(repo,ARTIFACT));
 if(fs.existsSync(workRoot)||fs.existsSync(artifactRoot))throw Error('FRESH_R17_ROOTS_REQUIRED');
 const old=path.join(repo,OLD),manifestBytes=fs.readFileSync(path.join(old,'prepared-tools-manifest.json')),previous=JSON.parse(manifestBytes);
 if(previous.files!==195||previous.rows.length!==195)throw Error('EXPECTED_195_FROZEN_SOURCES');
 templateRoot=path.resolve(templateRoot??path.join(repo,'.task-work/r16-preparation-hostfix02'));
 const templateReport=preflightTable(templateRoot),template=templateReport.table;
 prestartFile=path.resolve(prestartFile??path.join(repo,'.task-work/r17-prestart-01/prestart-offline.ps1'));
 const prestartBytes=fs.readFileSync(prestartFile);
 if(!prestartBytes.toString('utf8').includes(RUN)||/full1[256]-/u.test(prestartBytes.toString('utf8')))throw Error('PRESTART_NOT_ROUND17_BOUND');
 const plans=new Map(),sourceRows=[];
 for(const row of previous.rows){
  const bytes=fs.readFileSync(safeJoin(old,row.snapshot));
  if(bytes.length!==row.bytes||sha(bytes)!==row.sha256)throw Error('FROZEN_SOURCE_SHA256_DIFFERS '+row.snapshot);
  const original=normalize(row.snapshot).startsWith('prepared-tools-snapshot/')?normalize(row.snapshot).slice('prepared-tools-snapshot/'.length):'r4-full16-handoff/'+normalize(row.snapshot);
  if(!/^(?:r16-control|r4-full16(?:-review|-preview|-handoff)?)\//u.test(original))throw Error('SOURCE_OUTSIDE_FIVE_GROUPS '+original);
  let file=rebindRound17(original),text=rebindRound17(bytes.toString('utf8'));
  if(file==='r4-full17/run-config.json'){const config=JSON.parse(text);config.round=17;text=JSON.stringify(config,null,2)+'\n';}
  if(file==='r4-full17/bridge.mjs')file+='.frozen.txt';
  if(plans.has(file))throw Error('DUPLICATE_REBOUND_SOURCE '+file);
  const plan={file,bytes:Buffer.from(text),oldRow:row};plans.set(file,plan);
 }
 // Full six-material tools use their owning canonical implementation. No SPECIAL
 // Scope, single-material assertions or runtime seal is imported into this round.
 const canonicalRoot=path.join(repo,'tools/wb08/r4-step03/scripts'),canonicalSourceRows=[];
 for(const entry of fs.readdirSync(canonicalRoot,{withFileTypes:true})){
  if(!entry.isFile()||!entry.name.endsWith('.ps1'))continue;
  const source=path.join(canonicalRoot,entry.name),original=fs.readFileSync(source),file=(entry.name==='controls.ps1'?'r4-full17/':'r4-full17-review/')+entry.name;
  canonicalSourceRows.push({source,bytes:original.length,sha256:sha(original),destination:file});
  plans.set(file,{file,bytes:Buffer.from(rebindRound17(original.toString('utf8'))),oldRow:plans.get(file)?.oldRow,canonicalSource:source});
 }
 const sixScope=plans.get('r4-full17-review/review-ui.ps1').bytes.toString('utf8'),sixAssertions=plans.get('r4-full17-review/step03-assertions.ps1').bytes.toString('utf8');
 assert.match(sixScope,/materials\.Count -ne 6/u);assert.match(sixAssertions,/bindings\.Count -ne 6/u);assert.doesNotMatch(sixScope+sixAssertions,/Get-Step03Special|step03-chain|runtime-facts-seal/u);
 auditorSourceRoot=path.resolve(auditorSourceRoot??path.join(repo,'.task-work/r17-auditor-source-02/r4-full17-review'));
 const auditorOriginBytes=fs.readFileSync(path.join(auditorSourceRoot,'auditor-source-manifest.json')),auditorOrigin=JSON.parse(auditorOriginBytes);assert.equal(auditorOrigin.kind,'ROUND17_SIX_MATERIAL_AUDITOR_SOURCES');assert.equal(auditorOrigin.run,RUN);assert.equal(auditorOrigin.files.length,4);
 for(const name of ['audit-current-step03.mjs','step03-guard.mjs','snapshot-render-verifier.mjs','capture-review.ps1']){
  const source=path.join(auditorSourceRoot,name),bytes=fs.readFileSync(source),file='r4-full17-review/'+name;
  const pin=auditorOrigin.files.find(row=>row.name===name);if(!pin||pin.bytes!==bytes.length||pin.sha256!==sha(bytes))throw Error('AUDITOR_ORIGIN_SHA_DIFFERS '+name);
  if(/step03-special|step03-chain|Get-Step03Special/u.test(bytes.toString('utf8')))throw Error('SPECIAL_AUDITOR_FORBIDDEN '+name);
  plans.set(file,{file,bytes,oldRow:plans.get(file)?.oldRow,canonicalSource:source});
 }
 readinessFile=path.resolve(readinessFile??path.join(repo,'tools/wb08/r4-round17/initial-readiness.ps1'));
 const readiness=fs.readFileSync(readinessFile);plans.set('r17-control/initial-readiness.ps1',{file:'r17-control/initial-readiness.ps1',bytes:readiness,canonicalSource:readinessFile});
 // Preserve startup behavior; add the actual process start instant to its receipt
 // so every initial readiness observation can bind the original PID and start.
 const start=plans.get('r4-full17/start.ps1');start.bytes=Buffer.from(start.bytes.toString('utf8').replace('Select-Object Id,MainWindowTitle,SessionId','Select-Object Id,MainWindowTitle,SessionId,@{Name=\'startedUtc\';Expression={$_.StartTime.ToUniversalTime().ToString(\'o\')}}'));
 const create=plans.get('r17-control/resume-create.ps1'),createText=create.bytes.toString('utf8'),firstLine=createText.indexOf('\n')+1;assert(firstLine>0);create.bytes=Buffer.from(createText.slice(0,firstLine)+createReadinessGuard()+createText.slice(firstLine));
 const extractor=plans.get('r4-full17/extract-and-verify-step03.ps1');extractor.bytes=Buffer.from(extractor.bytes.toString('utf8').replace(/\b21\b/gu,'24').replace(/\b22\b/gu,'25').replace(/\b15\b/gu,'17').replace(/\b35\b/gu,'36').replaceAll('_21_','_24_').replaceAll('REMOTE_21','REMOTE_24').replaceAll('alreadyIdentical21','alreadyIdentical24'));
 const stageStep03=plans.get('r4-full17/stage-step03-package.ps1');stageStep03.bytes=Buffer.from(stageStep03.bytes.toString('utf8').replaceAll('remote-21','remote-24').replaceAll('REMOTE_21','REMOTE_24').replaceAll('alreadyIdentical21','alreadyIdentical24').replace('existingPreparationFilesVerified -ne 35','existingPreparationFilesVerified -ne 36').replace('alreadyIdentical24Members).Count -ne 4','alreadyIdentical24Members).Count -ne 5'));
 const externalPrefix='r4-full17-handoff/external-tools/',externalRows=[];
 for(const plan of plans.values())if(plan.file.startsWith(externalPrefix)&&!plan.file.endsWith('/tool-manifest.json'))externalRows.push({path:plan.file.slice(externalPrefix.length),bytes:plan.bytes.length,sha256:sha(plan.bytes)});
 if(externalRows.length!==11)throw Error('EXPECTED_11_EXTERNAL_MEMBERS');
 plans.get(externalPrefix+'tool-manifest.json').bytes=json({scope:'WB08-R4-round17-independent-tools',members:externalRows});
 // Every frozen source is validated before either new output root is created.
 fs.mkdirSync(workRoot,{recursive:true});fs.mkdirSync(artifactRoot,{recursive:true});
 for(const plan of plans.values()){
  const source=safeJoin(workRoot,plan.file),snapshot='prepared-tools-snapshot/'+plan.file;
  write(source,plan.bytes);write(safeJoin(artifactRoot,snapshot),plan.bytes);
  sourceRows.push({source,snapshot,bytes:plan.bytes.length,sha256:sha(plan.bytes),sourceKind:plan.canonicalSource?'R17_CANONICAL_OR_AUDITOR_REBOUND':'R17_FULL_SOURCE_REBOUND',...(plan.canonicalSource?{owningSource:plan.canonicalSource}:{}),...(plan.oldRow?{priorSourceKind:plan.oldRow.sourceKind,priorSnapshot:plan.oldRow.snapshot,priorSha256:plan.oldRow.sha256}:{})});
 }
 const sourceManifest={run:RUN,round:17,files:sourceRows.length,baselineSourceFiles:195,rows:sourceRows,canonicalSourceRows,auditorOriginSha256:sha(auditorOriginBytes),auditorOrigin,previousManifestSha256:sha(manifestBytes),businessStarted:false,productStarted:false,vmActions:0};
 const sourceManifestBytes=json(sourceManifest),sourceManifestSha256=sha(sourceManifestBytes);write(path.join(artifactRoot,'prepared-tools-manifest.json'),sourceManifestBytes);
 const sourceMap=JSON.parse(rebindRound17(fs.readFileSync(path.join(repo,'tools/wb08/r4-step03/source-map.json'),'utf8')));
 sourceMap.baseDir=repo;sourceMap.sourceRoots=[path.join(workRoot,'r4-full17-review'),path.join(workRoot,'r4-full17')];
 write(path.join(artifactRoot,'source-map-r17.json'),json(sourceMap));
 const prepareSource=fs.readFileSync(path.join(repo,'tools/wb08/r4-step03/prepare-tools.mjs'),'utf8').replaceAll('round13Started','round17Started');
 const preparePath=path.join(artifactRoot,'prepare-tools-r17.mjs');write(preparePath,prepareSource);
 const {prepareTools}=await import(pathToFileURL(preparePath));const transfer=path.join(artifactRoot,'step03-transfer');
 prepareTools(path.join(artifactRoot,'source-map-r17.json'),transfer);
 const dependencies=readJson(path.join(transfer,'manifest.json'));
 if(dependencies.files.length!==24||dependencies.entrypoints.length!==17)throw Error('EXPECTED_24_DEPENDENCIES_17_ENTRIES');
 const wrappers=[];
 for(const entryFile of dependencies.entrypoints){
  const generated=checkedBootstrap({transferRoot:transfer,toolRoot:GUEST_ROOT,install:INSTALL,entryFile}),bytes=Buffer.from(generated.script+'\r\n');
  write(path.join(artifactRoot,'checked-entries',entryFile),bytes);write(path.join(workRoot,'checked-entries',entryFile),bytes);
  wrappers.push({entryFile,bytes:bytes.length,sha256:sha(bytes),wrapperSha256:generated.wrapperSha256,manifestSha256:generated.manifestSha256,encodedLength:generated.encoded.length});
 }
 write(path.join(artifactRoot,'checked-entries/checked-entries.json'),json({run:RUN,rows:wrappers,businessStarted:false}));
 const helperGroups={
  'r4-full17':['run-config.json','run-context.ps1','directory-identity.ps1','controls.ps1','native-path.ps1','picker.ps1','step1-lib.ps1'],
  'r4-full17-review':['review-ui.ps1','round-bindings.ps1','step03-assertions.ps1','step4-ui.ps1','group-preparation.ps1'],
  'r4-full17-preview':['preview-ui.ps1'],'r4-full17-handoff':['later-ui.ps1','negative-lib.ps1'],
  'r17-control':['read-initial.ps1','screenshot.ps1','export-step2.ps1','export-settled.ps1','capture-render.ps1','capture-render-final.ps1','capture-workbench.ps1','postcheck.ps1','run-postcheck.ps1','read-active-worker.ps1','read-preview-ready.ps1','focus-policy.ps1','focus-review-data.ps1'],
 };
 const helpers=[],helperStaging=path.join(artifactRoot,'helper-package/staging');
 for(const [group,names]of Object.entries(helperGroups))for(const name of names){
  const plan=plans.get(group+'/'+name),pin=dependencies.files.find(row=>row.name===name);
  if(pin&&pin.sha256!==sha(plan.bytes))throw Error('SHARED_HELPER_DEPENDENCY_DIFFERS '+name);
  write(path.join(helperStaging,name),plan.bytes);helpers.push({name,kind:group==='r17-control'?'read-only collector':'definition/config',bytes:plan.bytes.length,sha256:sha(plan.bytes),source:path.join(workRoot,plan.file),alsoIn24Manifest:!!pin});
 }
 if(helpers.length!==28)throw Error('EXPECTED_28_HELPERS');write(path.join(helperStaging,'helper-libs-manifest.json'),json({run:RUN,members:helpers,businessCalls:0}));
 const pack=(archive,source,count)=>{const members=directoryMembers(source);if(members.length!==count)throw Error('PACKAGE_MEMBER_COUNT '+archive);const bytes=zipStored(members);write(path.join(artifactRoot,archive),bytes);return{archive,bytes:bytes.length,sha256:sha(bytes),entries:count};};
 const step03=pack('R17-step03-tools.zip',transfer,25),helperPackage=pack('helper-package/helper-libs.zip',helperStaging,29),external=pack('external-tools.zip',path.join(workRoot,externalPrefix),12);
 const expected={run:RUN,sha256:helperPackage.sha256,bytes:helperPackage.bytes,members:29,sourceConfigurationSha256:sha(plans.get('r4-full17/run-config.json').bytes)};
 write(path.join(artifactRoot,'helper-package/helper-libs-expected.json'),json(expected));
 write(path.join(artifactRoot,'packages.json'),json({run:RUN,step03:{...step03,files:24,manifestSha256:sha(fs.readFileSync(path.join(transfer,'manifest.json')))},helpers:{...helperPackage,files:28},external:{...external,files:11},businessStarted:false,productStarted:false,vmActions:0}));
 const staged=new Map([...plans].map(([file,plan])=>[file,plan.bytes]));
 write(path.join(workRoot,'auditor-source-origin.json'),auditorOriginBytes);write(path.join(artifactRoot,'auditor-source-origin.json'),auditorOriginBytes);staged.set('auditor-source-origin.json',auditorOriginBytes);
 for(const row of wrappers)staged.set('checked-entries/'+row.entryFile,fs.readFileSync(path.join(workRoot,'checked-entries',row.entryFile)));
 for(const [file,source]of [['helper-libs.zip','helper-package/helper-libs.zip'],['helper-libs-expected.json','helper-package/helper-libs-expected.json'],['external-tools.zip','external-tools.zip']]){
  const bytes=fs.readFileSync(path.join(artifactRoot,source));write(path.join(workRoot,'attachments',file),bytes);staged.set('attachments/'+file,bytes);
 }
 proofToolFile=path.resolve(proofToolFile??path.join(repo,'tools/wb08/r4-round17/stage-current-proof.mjs'));
 const hostToolLineage=[];
 for(const file of CANONICAL){const source=file==='stage-current-proof.mjs'?proofToolFile:path.join(repo,'tools/wb08/r4-host',file),original=fs.readFileSync(source);let bytes=original;if(file==='stage-current-proof.mjs')bytes=Buffer.from(original.toString('utf8').replaceAll("from '../r4-host/planning.mjs'","from './planning.mjs'").replaceAll("from '../r4-host/transport.mjs'","from './transport.mjs'"));write(path.join(workRoot,file),bytes);staged.set(file,bytes);hostToolLineage.push({file,source,sourceBytes:original.length,sourceSha256:sha(original),preparedBytes:bytes.length,preparedSha256:sha(bytes),transform:file==='stage-current-proof.mjs'?'Only two portable planning/transport import literals are rebased to the prepared root.':'IDENTICAL_BYTES'});}
 const table=JSON.parse(rebindRound17(JSON.stringify(template)));
 table.executionScope='ROUND_BOUND';table.run=RUN;table.round=17;table.sourceManifestSha256=sourceManifestSha256;table.previousTableSha256=templateReport.tableSha256;
 table.hostToolLineage=hostToolLineage;
 delete table.auditorDependencies;delete table.hostRevision;
 table.inventory=table.inventory.filter(item=>item.classification!=='AUDIT_DEPENDENCY'&&!['stage-current-proof.mjs','preflight/prestart-offline.ps1'].includes(item.file)).map(item=>{const bytes=staged.get(item.file);if(!bytes)throw Error('INVENTORY_REBIND_MISSING '+item.file);const sourceRow=sourceRows.find(row=>row.source===path.join(workRoot,item.file));return{...item,bytes:bytes.length,sha256:sha(bytes),source:path.join(workRoot,item.file),...(sourceRow?{sourceSnapshot:sourceRow.snapshot}:{} )};});
 const addInventory=(file,bytes,classification,reason)=>{if(table.inventory.some(item=>item.file===file))return;table.inventory.push({file,bytes:bytes.length,sha256:sha(bytes),source:path.isAbsolute(file)?file:path.join(workRoot,file),classification,reason});};
 preservationRoot=path.resolve(preservationRoot??path.join(repo,'.task-work/r17-host-freeze-01'));
 const preservation=[];for(const name of ['host-baseline.json','git-scope-note.json']){const source=path.join(preservationRoot,name),bytes=fs.readFileSync(source),file='preservation/'+name;write(path.join(workRoot,file),bytes);write(path.join(artifactRoot,'host-preservation',name),bytes);addInventory(file,bytes,'HOST_ONLY_PRESERVATION_EVIDENCE','Root actual host old-evidence freeze before round17; no guest dispatch or invented directory identities.');preservation.push({source,file,bytes:bytes.length,sha256:sha(bytes)});}
 guestProtectionRoot=path.resolve(guestProtectionRoot??path.join(repo,'.task-work/r17-protection-preparation-01'));
 for(const row of directoryMembers(guestProtectionRoot)){const file='preservation/guest-protection/'+row.name;write(path.join(workRoot,file),row.bytes);write(path.join(artifactRoot,'host-preservation/guest-protection',row.name),row.bytes);addInventory(file,row.bytes,'HOST_ONLY_PRESERVATION_EVIDENCE','Root original ordinary guest protection probe/input/driver/transport/result, copied byte-for-byte; failed fetch entries remain original PENDING observations.');preservation.push({source:path.join(guestProtectionRoot,row.name),file,bytes:row.bytes.length,sha256:sha(row.bytes)});}
 table.hostPreservation=preservation;
 for(const [file,bytes]of staged){if(table.inventory.some(item=>item.file===file))continue;const name=path.posix.basename(file);let classification='CONFIGURATION_OR_ASSET';
  if(file.startsWith('checked-entries/'))classification=name==='prepare-groups-only.ps1'?'OUT_OF_SCOPE_RECOVERY':'CHECKED_ENTRYPOINT';
  else if(file==='r17-control/initial-readiness.ps1')classification='RAW_READINESS_SOURCE';
  else if(file.startsWith('r4-full17-review/'))classification=name==='group-preparation.ps1'?'SHARED_LIBRARY':dependencies.entrypoints.includes(name)?'RAW_GATED_ENTRYPOINT':name.endsWith('.mjs')?'HOST_ONLY_MODULE':'CONFIGURATION_OR_ASSET';
  else if(CANONICAL.includes(file))classification='CANONICAL_HOST_TOOL';
  addInventory(file,bytes,classification,name==='prepare-groups-only.ps1'?'Frozen canonical recovery implementation is present for complete dependency review; round17 stops first error and gives this recovery leaf no dispatch permission.':'New round17 source, wrapper or complete host dependency, explicitly frozen before product start.');
 }
 table.calls=table.calls.filter(row=>row.id!=='prestart-offline'&&row.id!=='fetch-prestart-offline'&&row.file!=='checked-entries/prepare-groups-only.ps1');
 const refreshId='r4-full17-review-refresh-review-only';table.calls.push({id:refreshId,mode:'ui',label:refreshId,file:'checked-entries/refresh-review-only.ps1',extras:[]},{id:'fetch-'+refreshId,mode:'fetch',label:'bridge-'+refreshId+'.json',extras:[]},{id:'init-round17',mode:'init',label:'init-round17',extras:[]});
 const psQuote=value=>"'"+value.replaceAll("'","''")+"'",helperManifestBytes=fs.readFileSync(path.join(helperStaging,'helper-libs-manifest.json'));
 const readinessGate="$ErrorActionPreference='Stop';function Read-R17ReadinessPin([string]$Name,[long]$Size,[string]$Sha){$p=Join-Path $RunDir $Name;$i=Get-Item -LiteralPath $p -Force -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'READINESS_HELPER_NOT_PLAIN'};$b=[IO.File]::ReadAllBytes($p);$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($b.Length-ne$Size-or$a-cne$Sha){throw ('READINESS_HELPER_SHA_DIFFERS '+$Name)};return ,$b};$m=Read-R17ReadinessPin 'helper-libs-manifest.json' "+helperManifestBytes.length+' '+psQuote(sha(helperManifestBytes))+";$manifest=[Text.Encoding]::UTF8.GetString($m)|ConvertFrom-Json;foreach($r in $manifest.members){$null=Read-R17ReadinessPin $r.name $r.bytes $r.sha256};\n";
 for(let index=1;index<=12;index++){const suffix=String(index).padStart(2,'0'),label='initial-casefield-readiness-observe-'+suffix,file='readiness/observe-'+suffix+'.ps1',bytes=Buffer.from(readinessGate+'& ([scriptblock]::Create('+psQuote(readiness.toString('utf8'))+')) -MaxWaitSeconds 25 -ObservationIndex '+index+'\n');write(path.join(workRoot,file),bytes);addInventory(file,bytes,'OPERATIONAL_ENTRYPOINT','Pure initial-state observation only, fixed ordinal '+index+' of at most12; no click/focus/navigation/intent and no mutation retry.');table.calls.push({id:index===1?'initial-casefield-readiness':label,mode:'ui',label,file,extras:[]},{id:'fetch-'+label,mode:'fetch',label:'bridge-'+label+'.json',extras:[]});}
 table.initialReadiness={labels:Array.from({length:12},(_,i)=>'initial-casefield-readiness-observe-'+String(i+1).padStart(2,'0')),maxObservations:12,maxObservationMs:30000,maxTotalMs:360000,pendingStatus:'PENDING_INITIAL_STATUS',readyStatuses:['READY_TO_FILL','READY_TO_CREATE'],firstUnexpectedFailureStops:true};
 const proofToolBytes=staged.get('stage-current-proof.mjs');
 addInventory('stage-current-proof.mjs',proofToolBytes,'CANONICAL_HOST_TOOL','Independent round17 current scan-proof transfer; no future proof placeholder or SPECIAL audit.');
 table.phaseDataProtocols=[{id:'current-scan-proof',hostTool:'stage-current-proof.mjs',remoteName:'step03-current-scan-valid.json',phase:'after independent current scan audit',dataInventory:'Runtime data is validated by the pinned host tool; never pre-create or inventory a nonexistent proof.'}];
 table.phaseDataProtocols.push({id:'round17-preflight-binding',remoteName:'preflight-binding.json',phase:'after init, before helpers; ordinary preflight-read runs after the strict24 dependency extraction',sourceEvidence:'preservation/guest-protection/result.json',writePolicy:'Root writes the actual ordinary freeze result bytes once with CreateNew; every added special directory, additionalFrozenFiles and additionalRoots stays present. No placeholder or overwrite.',closeoutPolicy:'Existing directory postcheck includes inherited directories; Root independent closeout must additionally compare all additionalFrozenFiles and additionalRoots bytes against this actual binding.'});
 write(path.join(workRoot,'preflight/prestart-offline.ps1'),prestartBytes);
 table.inventory.push({file:'preflight/prestart-offline.ps1',bytes:prestartBytes.length,sha256:sha(prestartBytes),source:prestartFile,sourceKind:'ROUND17_PREFLIGHT',classification:'OPERATIONAL_ENTRYPOINT',reason:'Original ordinary session offline/context guard, fully rebound to round17; Root executes only after binding and authorization.'});
 table.calls.push({id:'prestart-offline',mode:'ui',label:'prestart-offline',file:'preflight/prestart-offline.ps1',extras:[]},{id:'fetch-prestart-offline',mode:'fetch',label:'bridge-prestart-offline.json',extras:[]});
 // Every static module actually imported by either six-material audit is pinned.
 const pinClosure=(entry)=>collectAuditorImportClosure(workRoot,entry).map(row=>{const relative=normalize(path.relative(workRoot,row.file)),inside=relative!=='..'&&!relative.startsWith('../')&&!path.isAbsolute(relative),file=inside?relative:row.file;const bytes=fs.readFileSync(row.file);addInventory(file,bytes,inside?'HOST_ONLY_MODULE':'AUDIT_DEPENDENCY','Complete actual static import closure pinned before dynamic import; existing Paddle05 source and installed zod bytes are unchanged.');return{file,bytes:row.bytes,sha256:row.sha256};});
 table.auditorDependencies=pinClosure('r4-full17-review/audit-current-step03.mjs');table.snapshotAuditorFile='r4-full17-review/snapshot-render-verifier.mjs';table.snapshotAuditorDependencies=pinClosure(table.snapshotAuditorFile);
 const addFetch=remoteName=>{const extension=path.posix.extname(remoteName),label=remoteName.slice(0,-extension.length).replaceAll('.','-')+extension,existing=table.calls.find(row=>row.mode==='fetch'&&row.label===label);if(existing){if((existing.remoteName??existing.label)!==remoteName)throw Error('READBACK_ALIAS_COLLISION '+remoteName);return;}table.calls.push({id:'fetch-'+label.replaceAll('.','-'),mode:'fetch',label,...(label===remoteName?{}:{remoteName}),extras:[]});};
 for(const remoteName of ['step03-group-preparation.json','step03-review-data-read.intent.json','step03-initial-groups.intent.json','step03-review-refresh-after-resolve.intent.json'])addFetch(remoteName);
 const readbackSourceCatalog=[];
 for(const plan of plans.values())if(plan.file.endsWith('.ps1')){
  const text=plan.bytes.toString('utf8');for(const match of text.matchAll(/Save-R17GuardEvidence\s+'([a-z][a-z0-9-]+)'/gu)){const prefix=match[1]+'-';if(!table.readbacks.some(row=>row.prefix===prefix))table.readbacks.push({id:'fetch-'+match[1],prefix,suffix:'.json',tokenKind:'utc7'});readbackSourceCatalog.push({source:plan.file,kind:'TIMESTAMP_GUARD',prefix,suffix:'.json'});}
  for(const match of text.matchAll(/(?:Save-StepEvidence|Save-R17StartEvidence)\s+'([a-z][a-z0-9.-]+\.(?:json|txt|png|zip))'/gu)){addFetch(match[1]);readbackSourceCatalog.push({source:plan.file,kind:'FIXED_RAW_EVIDENCE',remoteName:match[1]});}
 }
 table.readbackSourceCatalog=readbackSourceCatalog;
 write(path.join(workRoot,'call-table.json'),json(table));
 const base=path.join(repo,path.dirname(ARTIFACT));write(path.join(workRoot,'binding.json'),json({schemaVersion:1,authorization:'HOST_ONLY',run:RUN,round:17,sourceManifestSha256,callTableSha256:sha(json(table)),sourceManifest:path.join(artifactRoot,'prepared-tools-manifest.json'),base,startOnce:path.join(base,'r4-start.once.json'),guestRoot:GUEST_ROOT,install:INSTALL,bundle:String.raw`C:\WB08独立验收-R4-20261113\WB08终测-20261112`,maxProductStart:1,nextRoundAllowed:false,limits:'Only approved round17. Root must bind the actual broker session and approval. Stop first unexpected BLOCKED/FAIL/UNKNOWN; no recovery, no round18.'}));
 let existing=rebindRound17(fs.readFileSync(path.join(old,'prepare-existing-inventory.mjs'),'utf8'));
 existing=existing.replace(/const binding=JSON\.parse\(fs\.readFileSync\([^;]+;/u,'const binding=JSON.parse(fs.readFileSync('+JSON.stringify(path.join(workRoot,'binding.json'))+',\'utf8\'));').replace('members.length!==27','members.length!==28').replace('rows.length!==35','rows.length!==36').replaceAll('EXPECTED_35','EXPECTED_36');
 write(path.join(artifactRoot,'prepare-existing-inventory.mjs'),existing);
 const report=preflightTable(workRoot),result={status:'ROUND17_HOST_PREPARATION_PASS_NOT_BUSINESS',run:RUN,round:17,workRoot,artifactRoot,sourceFiles:sourceRows.length,baselineSourceFiles:195,dependencyFiles:24,checkedEntries:17,dispatchableCheckedEntries:16,helperFiles:28,externalFiles:11,auditorDependencyFiles:table.auditorDependencies.length,snapshotAuditorDependencyFiles:table.snapshotAuditorDependencies.length,inventoryFiles:report.files,calls:report.calls,stagedCalls:report.stagedCalls,readbackTemplates:report.readbackTemplates,sourceManifestSha256,callTableSha256:report.tableSha256,businessStarted:false,productStarted:false,vmActions:0};
 write(path.join(artifactRoot,'validation-summary.json'),json(result));return result;
}

if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 if(process.argv.length!==2)throw Error('BUILD_ROUND17_ACCEPTS_NO_ARGUMENTS');
 console.log(JSON.stringify(await buildRound17()));
}
