import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {checkedBootstrap} from '../r4-step03/checked-bootstrap.mjs';
import {preflightTable} from './planning.mjs';

const RUN='full16-20261116-01';
const OLD='artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/tool-preparation';
const ARTIFACT='artifacts/WB-08/r4-full-candidate-20261113/'+RUN+'/tool-preparation';
const CANONICAL=['bridge.mjs','runtime.mjs','planning.mjs','transport.mjs','start.mjs','stage-current-proof.mjs'];
const GUEST_ROOT='C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\'+RUN;
const INSTALL=String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const normalize=value=>value.replaceAll('\\','/');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,''));
const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:'wx'});};

export function rebindRound16(text){
 return text.replaceAll('full15','full16').replaceAll('R15','R16').replaceAll('r15','r16').replaceAll('r4-full15','r4-full16')
  .replaceAll('第15次','第16次').replaceAll('第15轮','第16轮').replaceAll('round-15','round-16').replaceAll('round15','round16')
  .replaceAll('round 15','round 16').replaceAll('round-fifteen','round-sixteen').replaceAll('ROUND_FIFTEEN','ROUND_SIXTEEN')
  .replace(/(\.round\s+-(?:ne|eq)\s+)15\b/gu,(_,prefix)=>prefix+'16')
  .replace(/(assert\.equal\(cfg\.round,)15\b/gu,(_,prefix)=>prefix+'16');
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
export async function buildRound16({repo=fileURLToPath(new URL('../../../',import.meta.url)),workRoot,artifactRoot,templateRoot,prestartFile,proofToolFile}={}){
 repo=path.resolve(repo);workRoot=path.resolve(workRoot??path.join(repo,'.task-work/r16-preparation'));artifactRoot=path.resolve(artifactRoot??path.join(repo,ARTIFACT));
 if(fs.existsSync(workRoot)||fs.existsSync(artifactRoot))throw Error('FRESH_R16_ROOTS_REQUIRED');
 const old=path.join(repo,OLD),manifestBytes=fs.readFileSync(path.join(old,'prepared-tools-manifest.json')),previous=JSON.parse(manifestBytes);
 if(previous.files!==195||previous.rows.length!==195)throw Error('EXPECTED_195_FROZEN_SOURCES');
 templateRoot=path.resolve(templateRoot??path.join(repo,'.task-work/wb08-host-tool-fix-20261116-03'));
 const templateReport=preflightTable(templateRoot),template=templateReport.table;
 prestartFile=path.resolve(prestartFile??path.join(repo,path.dirname(ARTIFACT),'prestart-offline.ps1'));
 const prestartBytes=fs.readFileSync(prestartFile);
 if(!prestartBytes.toString('utf8').includes('full16-20261116-01')||prestartBytes.toString('utf8').includes('full15-'))throw Error('PRESTART_NOT_ROUND16_BOUND');
 const plans=new Map(),sourceRows=[];
 for(const row of previous.rows){
  const bytes=fs.readFileSync(safeJoin(old,row.snapshot));
  if(bytes.length!==row.bytes||sha(bytes)!==row.sha256)throw Error('FROZEN_SOURCE_SHA256_DIFFERS '+row.snapshot);
  const original=normalize(row.snapshot).startsWith('prepared-tools-snapshot/')?normalize(row.snapshot).slice('prepared-tools-snapshot/'.length):'r4-full15-handoff/'+normalize(row.snapshot);
  if(!/^(?:r15-control|r4-full15(?:-review|-preview|-handoff)?)\//u.test(original))throw Error('SOURCE_OUTSIDE_FIVE_GROUPS '+original);
  let file=rebindRound16(original),text=rebindRound16(bytes.toString('utf8'));
  if(file==='r4-full16/run-config.json'){const config=JSON.parse(text);config.round=16;text=JSON.stringify(config,null,2)+'\n';}
  if(file==='r4-full16/bridge.mjs')file+='.frozen.txt';
  if(plans.has(file))throw Error('DUPLICATE_REBOUND_SOURCE '+file);
  const plan={file,bytes:Buffer.from(text),oldRow:row};plans.set(file,plan);
 }
 const externalPrefix='r4-full16-handoff/external-tools/',externalRows=[];
 for(const plan of plans.values())if(plan.file.startsWith(externalPrefix)&&!plan.file.endsWith('/tool-manifest.json'))externalRows.push({path:plan.file.slice(externalPrefix.length),bytes:plan.bytes.length,sha256:sha(plan.bytes)});
 if(externalRows.length!==11)throw Error('EXPECTED_11_EXTERNAL_MEMBERS');
 plans.get(externalPrefix+'tool-manifest.json').bytes=json({scope:'WB08-R4-round16-independent-tools',members:externalRows});
 // Every frozen source is validated before either new output root is created.
 fs.mkdirSync(workRoot,{recursive:true});fs.mkdirSync(artifactRoot,{recursive:true});
 for(const plan of plans.values()){
  const source=safeJoin(workRoot,plan.file),snapshot='prepared-tools-snapshot/'+plan.file;
  write(source,plan.bytes);write(safeJoin(artifactRoot,snapshot),plan.bytes);
  sourceRows.push({source,snapshot,bytes:plan.bytes.length,sha256:sha(plan.bytes),sourceKind:'R16_FULL_SOURCE_REBOUND',priorSourceKind:plan.oldRow.sourceKind,priorSnapshot:plan.oldRow.snapshot,priorSha256:plan.oldRow.sha256});
 }
 const sourceManifest={run:RUN,round:16,files:195,rows:sourceRows,previousManifestSha256:sha(manifestBytes),businessStarted:false,productStarted:false,vmActions:0};
 const sourceManifestBytes=json(sourceManifest),sourceManifestSha256=sha(sourceManifestBytes);write(path.join(artifactRoot,'prepared-tools-manifest.json'),sourceManifestBytes);
 const sourceMap=JSON.parse(rebindRound16(fs.readFileSync(path.join(old,'source-map-r15.json'),'utf8')));
 sourceMap.baseDir=repo;sourceMap.sourceRoots=[path.join(workRoot,'r4-full16-review'),path.join(workRoot,'r4-full16')];
 write(path.join(artifactRoot,'source-map-r16.json'),json(sourceMap));
 const prepareSource=fs.readFileSync(path.join(repo,'tools/wb08/r4-step03/prepare-tools.mjs'),'utf8').replaceAll('round13Started','round16Started');
 const preparePath=path.join(artifactRoot,'prepare-tools-r16.mjs');write(preparePath,prepareSource);
 const {prepareTools}=await import(pathToFileURL(preparePath));const transfer=path.join(artifactRoot,'step03-transfer');
 prepareTools(path.join(artifactRoot,'source-map-r16.json'),transfer);
 const dependencies=readJson(path.join(transfer,'manifest.json'));
 if(dependencies.files.length!==21||dependencies.entrypoints.length!==15)throw Error('EXPECTED_21_DEPENDENCIES_15_ENTRIES');
 const wrappers=[];
 for(const entryFile of dependencies.entrypoints){
  const generated=checkedBootstrap({transferRoot:transfer,toolRoot:GUEST_ROOT,install:INSTALL,entryFile}),bytes=Buffer.from(generated.script+'\r\n');
  write(path.join(artifactRoot,'checked-entries',entryFile),bytes);write(path.join(workRoot,'checked-entries',entryFile),bytes);
  wrappers.push({entryFile,bytes:bytes.length,sha256:sha(bytes),wrapperSha256:generated.wrapperSha256,manifestSha256:generated.manifestSha256,encodedLength:generated.encoded.length});
 }
 write(path.join(artifactRoot,'checked-entries/checked-entries.json'),json({run:RUN,rows:wrappers,businessStarted:false}));
 const helperGroups={
  'r4-full16':['run-config.json','run-context.ps1','directory-identity.ps1','controls.ps1','native-path.ps1','picker.ps1','step1-lib.ps1'],
  'r4-full16-review':['review-ui.ps1','round-bindings.ps1','step03-assertions.ps1','step4-ui.ps1'],
  'r4-full16-preview':['preview-ui.ps1'],'r4-full16-handoff':['later-ui.ps1','negative-lib.ps1'],
  'r16-control':['read-initial.ps1','screenshot.ps1','export-step2.ps1','export-settled.ps1','capture-render.ps1','capture-render-final.ps1','capture-workbench.ps1','postcheck.ps1','run-postcheck.ps1','read-active-worker.ps1','read-preview-ready.ps1','focus-policy.ps1','focus-review-data.ps1'],
 };
 const helpers=[],helperStaging=path.join(artifactRoot,'helper-package/staging');
 for(const [group,names]of Object.entries(helperGroups))for(const name of names){
  const plan=plans.get(group+'/'+name),pin=dependencies.files.find(row=>row.name===name);
  if(pin&&pin.sha256!==sha(plan.bytes))throw Error('SHARED_HELPER_DEPENDENCY_DIFFERS '+name);
  write(path.join(helperStaging,name),plan.bytes);helpers.push({name,kind:group==='r16-control'?'read-only collector':'definition/config',bytes:plan.bytes.length,sha256:sha(plan.bytes),source:path.join(workRoot,plan.file),alsoIn21Manifest:!!pin});
 }
 if(helpers.length!==27)throw Error('EXPECTED_27_HELPERS');write(path.join(helperStaging,'helper-libs-manifest.json'),json({run:RUN,members:helpers,businessCalls:0}));
 const pack=(archive,source,count)=>{const members=directoryMembers(source);if(members.length!==count)throw Error('PACKAGE_MEMBER_COUNT '+archive);const bytes=zipStored(members);write(path.join(artifactRoot,archive),bytes);return{archive,bytes:bytes.length,sha256:sha(bytes),entries:count};};
 const step03=pack('R16-step03-tools.zip',transfer,22),helperPackage=pack('helper-package/helper-libs.zip',helperStaging,28),external=pack('external-tools.zip',path.join(workRoot,externalPrefix),12);
 const expected={run:RUN,sha256:helperPackage.sha256,bytes:helperPackage.bytes,members:28,sourceConfigurationSha256:sha(plans.get('r4-full16/run-config.json').bytes)};
 write(path.join(artifactRoot,'helper-package/helper-libs-expected.json'),json(expected));
 write(path.join(artifactRoot,'packages.json'),json({run:RUN,step03:{...step03,files:21,manifestSha256:sha(fs.readFileSync(path.join(transfer,'manifest.json')))},helpers:{...helperPackage,files:27},external:{...external,files:11},businessStarted:false,productStarted:false,vmActions:0}));
 const staged=new Map([...plans].map(([file,plan])=>[file,plan.bytes]));
 for(const row of wrappers)staged.set('checked-entries/'+row.entryFile,fs.readFileSync(path.join(workRoot,'checked-entries',row.entryFile)));
 for(const [file,source]of [['helper-libs.zip','helper-package/helper-libs.zip'],['helper-libs-expected.json','helper-package/helper-libs-expected.json'],['external-tools.zip','external-tools.zip']]){
  const bytes=fs.readFileSync(path.join(artifactRoot,source));write(path.join(workRoot,'attachments',file),bytes);staged.set('attachments/'+file,bytes);
 }
 for(const file of CANONICAL){const source=file==='stage-current-proof.mjs'&&proofToolFile?proofToolFile:path.join(repo,'tools/wb08/r4-host',file);const bytes=fs.readFileSync(source);write(path.join(workRoot,file),bytes);staged.set(file,bytes);}
 const table=JSON.parse(rebindRound16(JSON.stringify(template)));
 table.executionScope='ROUND_BOUND';table.run=RUN;table.round=16;table.sourceManifestSha256=sourceManifestSha256;table.previousTableSha256=templateReport.tableSha256;
 table.inventory=table.inventory.map(item=>{const bytes=staged.get(item.file);if(!bytes)throw Error('INVENTORY_REBIND_MISSING '+item.file);const sourceRow=sourceRows.find(row=>row.source===path.join(workRoot,item.file));return{...item,bytes:bytes.length,sha256:sha(bytes),source:path.join(workRoot,item.file),...(sourceRow?{sourceSnapshot:sourceRow.snapshot}:{} )};});
 const proofToolBytes=staged.get('stage-current-proof.mjs');
 table.inventory.push({file:'stage-current-proof.mjs',bytes:proofToolBytes.length,sha256:sha(proofToolBytes),sourceKind:'CANONICAL_HOST_TOOL',classification:'CANONICAL_HOST_TOOL',reason:'Separate current scan-proof transfer protocol: validate the approved table and live audit/evidence before exclusive delivery; no future proof bytes or placeholder is inventoried.'});
 table.phaseDataProtocols=[{id:'current-scan-proof',hostTool:'stage-current-proof.mjs',remoteName:'step03-current-scan-valid.json',phase:'after independent current scan audit',dataInventory:'Runtime data is validated by the pinned host tool; never pre-create or inventory a nonexistent proof.'}];
 write(path.join(workRoot,'preflight/prestart-offline.ps1'),prestartBytes);
 table.inventory.push({file:'preflight/prestart-offline.ps1',bytes:prestartBytes.length,sha256:sha(prestartBytes),source:prestartFile,sourceKind:'ROUND16_PREFLIGHT',classification:'OPERATIONAL_ENTRYPOINT',reason:'Original ordinary session offline/context guard, fully rebound to round16; Root executes only after binding and authorization.'});
 table.calls.push({id:'prestart-offline',mode:'ui',label:'prestart-offline',file:'preflight/prestart-offline.ps1',extras:[]},{id:'fetch-prestart-offline',mode:'fetch',label:'bridge-prestart-offline.json',extras:[]});
 write(path.join(workRoot,'call-table.json'),json(table));
 write(path.join(workRoot,'binding.json'),json({schemaVersion:1,authorization:'HOST_ONLY',run:RUN,round:16,sourceManifestSha256,callTableSha256:sha(json(table)),sourceManifest:path.join(artifactRoot,'prepared-tools-manifest.json'),limits:'Root must independently supply live authorization, session/base/startOnce/install/bundle before any transport.'}));
 let existing=rebindRound16(fs.readFileSync(path.join(old,'prepare-existing-inventory.mjs'),'utf8'));
 existing=existing.replace(/const outbox=String\.raw`[^`]+`;/u,'const binding=JSON.parse(fs.readFileSync('+JSON.stringify(path.join(workRoot,'binding.json'))+',\'utf8\'));if(!binding.session)throw Error(\'BOUND_SESSION_REQUIRED\');const outbox=path.join(binding.session,\'outbox\');');
 write(path.join(artifactRoot,'prepare-existing-inventory.mjs'),existing);
 const report=preflightTable(workRoot),result={status:'ROUND16_HOST_PREPARATION_PASS_NOT_BUSINESS',run:RUN,round:16,workRoot,artifactRoot,sourceFiles:195,dependencyFiles:21,checkedEntries:15,helperFiles:27,externalFiles:11,inventoryFiles:report.files,calls:report.calls,stagedCalls:report.stagedCalls,readbackTemplates:report.readbackTemplates,sourceManifestSha256,callTableSha256:report.tableSha256,businessStarted:false,productStarted:false,vmActions:0};
 write(path.join(artifactRoot,'validation-summary.json'),json(result));return result;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==2)throw Error('BUILD_ROUND16_ACCEPTS_NO_ARGUMENTS');
 console.log(JSON.stringify(await buildRound16()));
}
