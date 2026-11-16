import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const PREPARATION='artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/tool-preparation';
const ORIGINAL_ROOT='.task-work/r15-preparation';
const OUTPUT='.task-work/wb08-host-tool-fix-20261116';
const RUN='full15-20261116-01';
const CANONICAL=['bridge.mjs','runtime.mjs','planning.mjs','transport.mjs','start.mjs'];
const GROUPS=new Set(['r15-control','r4-full15','r4-full15-review','r4-full15-preview','r4-full15-handoff']);
const LIBRARIES=new Set([
 'r4-full15/run-context.ps1','r4-full15/directory-identity.ps1','r4-full15/controls.ps1',
 'r4-full15/native-path.ps1','r4-full15/picker.ps1','r4-full15/step1-lib.ps1',
 'r4-full15-review/review-ui.ps1','r4-full15-review/round-bindings.ps1',
 'r4-full15-review/step03-assertions.ps1','r4-full15-review/step4-ui.ps1',
 'r4-full15-preview/preview-ui.ps1','r4-full15-handoff/later-ui.ps1','r4-full15-handoff/negative-lib.ps1',
]);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const normalized=value=>value.replaceAll('\\','/');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,''));

function within(root,file){
 const absolute=path.resolve(root,normalized(file)),relative=path.relative(path.resolve(root),absolute);
 if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('PATH_OUTSIDE_ROOT '+file);
 return absolute;
}

function readRegular(root,file){
 const absolute=within(root,file),relative=path.relative(path.resolve(root),absolute);
 let current=path.resolve(root);
 for(const part of relative.split(path.sep)){
  current=path.join(current,part);
  if(fs.lstatSync(current).isSymbolicLink())throw Error('SOURCE_REPARSE_POINT '+file);
 }
 if(!fs.statSync(absolute).isFile())throw Error('SOURCE_NOT_REGULAR_FILE '+file);
 return fs.readFileSync(absolute);
}

function classify(file,gated){
 if(file==='r4-full15/bridge.mjs')return['FROZEN_LEGACY_DISPATCHER','Original dispatcher is preserved as non-executable text; use the canonical root bridge only.'];
 if(file.startsWith('r4-full15-handoff/external-tools/'))return['EXTERNAL_TOOL_DEPENDENCY','Nested external tool is reachable through its bound step wrapper, never through direct bridge dispatch.'];
 if(LIBRARIES.has(file))return['SHARED_LIBRARY','Definitions and bindings loaded by an operational entry; not a direct action.'];
 if(file.startsWith('r4-full15-review/')&&gated.has(path.posix.basename(file)))return['RAW_GATED_ENTRYPOINT','Only the corresponding checked-entries wrapper is dispatchable.'];
 if(file==='r4-full15-review/prepare-r12-snapshot-sample.ps1')return['HISTORICAL_SAMPLE','Historical R12 sample preparation is outside the current run.'];
 if(file==='r4-full15/stage-step03-package.ps1')return['HOST_ONLY_PREPARATION_ENTRYPOINT','Independent host transport entry; excluded from business bridge calls and never run by this builder.'];
 if(file==='r4-full15/extract-and-verify-step03.ps1')return['STAGING_HELPER','Invoked only by the separately bound host preparation pipeline, not a direct business action.'];
 if(file==='r4-full15/action-create-positive.ps1')return['ACTION_DEPENDENCY','Exact extra of the unique create-positive call.'];
 if(file==='r4-full15/create-case.ps1')return['DUPLICATE_ACTION_IMPLEMENTATION','Duplicate create implementation; resume-create plus its exact helper is the unique create-positive entry.'];
 if(file.endsWith('.ps1'))return['OPERATIONAL_ENTRYPOINT','Reviewed candidate action with one explicit mode, label, file and extras tuple; HOST_ONLY binding prevents execution.'];
 if(file.endsWith('.mjs'))return['HOST_ONLY_MODULE','Host analysis, syntax tests or shared module; not a guest PowerShell action.'];
 return['CONFIGURATION_OR_ASSET','Configuration or supporting asset, not directly executable through the bridge.'];
}

/** Pure filesystem preparation. It never imports copied code or invokes a process. */
export function buildRepair({repo=fileURLToPath(new URL('../../../',import.meta.url)),output,canonicalRoot}={}){
 repo=path.resolve(repo);output=within(repo,output??OUTPUT);
 if(fs.existsSync(output))throw Error('OUTPUT_EXISTS '+output);
 const preparation=within(repo,PREPARATION),sourceRoot=within(repo,ORIGINAL_ROOT);
 const manifestBytes=readRegular(preparation,'prepared-tools-manifest.json');
 const manifest=JSON.parse(manifestBytes.toString('utf8').replace(/^\uFEFF/u,''));
 if(manifest.files!==195||manifest.rows?.length!==195)throw Error('EXPECTED_195_PREPARED_SOURCES');
 const dependencyManifest=readJson(within(preparation,'step03-transfer/manifest.json'));
 const entries=dependencyManifest.entrypoints;
 if(!Array.isArray(entries)||entries.length!==15||new Set(entries).size!==15||entries.some(file=>!/^[-a-z0-9]+\.ps1$/u.test(file)))throw Error('EXPECTED_15_CHECKED_ENTRYPOINTS');
 const gated=new Set(entries),inventory=[],copies=[],calls=[],destinations=new Set();
 const add=(file,bytes,metadata)=>{
  if(path.isAbsolute(file)||file!==normalized(file)||file.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('INVALID_OUTPUT_FILE '+file);
  const key=file.toLowerCase();if(destinations.has(key))throw Error('DUPLICATE_OUTPUT_FILE '+file);destinations.add(key);
  inventory.push({file,bytes:bytes.length,sha256:sha(bytes),...metadata});copies.push({file,bytes});
 };
 for(const row of manifest.rows){
  const source=within(repo,row.source),relative=normalized(path.relative(sourceRoot,source));
  if(relative.startsWith('../')||!GROUPS.has(relative.split('/')[0]))throw Error('SOURCE_OUTSIDE_FIVE_GROUPS '+row.source);
  const bytes=readRegular(repo,row.source),snapshot=readRegular(preparation,row.snapshot);
  if(bytes.length!==row.bytes||sha(bytes)!==row.sha256)throw Error('SOURCE_SHA256_DIFFERS '+row.source);
  if(snapshot.length!==row.bytes||sha(snapshot)!==row.sha256)throw Error('SNAPSHOT_SHA256_DIFFERS '+row.snapshot);
  const [classification,reason]=classify(relative,gated);
  const file=classification==='FROZEN_LEGACY_DISPATCHER'?relative+'.frozen.txt':relative;
  add(file,bytes,{sourceKind:'FROZEN_PREPARED_SOURCE',source:row.source,sourceSnapshot:normalized(row.snapshot),originalFile:relative,classification,reason});
  if(classification!=='OPERATIONAL_ENTRYPOINT')continue;
  let label=relative.replace(/\.ps1$/u,'').replaceAll('/','-'),mode='ui',extras=[];
  if(relative==='r4-full15/start.ps1')label='start-product';
  if(relative==='r15-control/resume-create.ps1'){label='create-positive';extras=['r4-full15/action-create-positive.ps1'];}
  if(relative==='r4-full15/stage-helper-libs.ps1'){mode='admin';label='stage-helper-libs';extras=['attachments/helper-libs-expected.json'];}
  if(relative==='r4-full15-handoff/stage-tools.ps1'){mode='admin';label='stage-external-tools';}
  calls.push({id:label,mode,label,file,extras});
 }
 for(const entry of entries){
  const file='checked-entries/'+entry,bytes=readRegular(preparation,file),label='r4-full15-review-'+entry.slice(0,-4);
  add(file,bytes,{sourceKind:'CHECKED_WRAPPER',source:PREPARATION+'/'+file,classification:'CHECKED_ENTRYPOINT',reason:'Actual wrapper pins and invokes the checked dependency gate before the raw leaf.'});
  calls.push({id:label,mode:'ui',label,file,extras:[]});
 }
 const attachments=[['helper-package/helper-libs.zip','helper-libs.zip'],['helper-package/helper-libs-expected.json','helper-libs-expected.json'],['external-tools.zip','external-tools.zip']];
 for(const [source,name]of attachments)add('attachments/'+name,readRegular(preparation,source),{sourceKind:'PREPARATION_ATTACHMENT',source:PREPARATION+'/'+source,classification:'PREPARATION_ATTACHMENT',reason:'Exact archive or expected JSON used by the documented preparation tuple.'});
 for(const label of ['helper-libs','external-tools'])calls.push({id:'upload-'+label,mode:'upload',label,file:'attachments/'+label+'.zip',extras:[]});
 for(const call of [...calls].filter(row=>['ui','admin'].includes(row.mode))){const label='bridge-'+call.label+'.json';calls.push({id:'fetch-'+call.id,mode:'fetch',label,extras:[]});}
 for(const name of ['step01-materials.json','step02-settled-originals.json','final-render-export.json','postcheck-final.raw.json'])calls.push({id:'fetch-'+name,mode:'fetch',label:name.replace('.raw.','-raw.'),remoteName:name,extras:[]});
 const collection=calls.find(row=>row.file==='r4-full15-handoff/step10-collect.ps1');
 if(collection)for(const [label,kind] of [['final-results.zip','collection-zip'],['collection-report.json','collection-report']])calls.push({id:'fetch-'+label,mode:'fetch',label,fromReceipt:{callId:collection.id,kind},extras:[]});
 const prefixes=['review-capture-','native-capture-','step02-settled-','postcheck-','stop-evidence-','network-originals-',
  'step03-policy-before-','step03-visibility-run-after-policy-','step03-policy-after-','step03-visibility-policy-final-',
  'step03-before-groups-','step03-before03-','step03-before-review-data-read-','step03-group-preparation-view-',
  'step03-scan-before-','step03-visibility-position-','step03-visibility-before-intent-','step03-visibility-submission-unknown-'];
 const readbacks=[{id:'fetch-workbench-capture',prefix:'workbench-',suffix:'.png',tokenKind:'time6-or-uuid32'},...prefixes.map(prefix=>({id:'fetch-'+prefix.slice(0,-1),prefix,suffix:'.json',tokenKind:'utc7'}))];
 canonicalRoot=path.resolve(canonicalRoot??within(repo,'tools/wb08/r4-host'));
 for(const file of CANONICAL)add(file,readRegular(canonicalRoot,file),{sourceKind:'CANONICAL_HOST_TOOL',classification:'CANONICAL_HOST_TOOL',reason:'Canonical host parser, planning, transport or dispatch entry; copied without importing or executing it.'});
 const keys=new Set();
 for(const call of calls){
  const key=call.mode+'/'+call.label;if(keys.has(key))throw Error('DUPLICATE_CALL_TUPLE '+key);keys.add(key);
  for(const file of [call.file,...call.extras].filter(Boolean))if(call.mode!=='fetch'&&!destinations.has(file.toLowerCase()))throw Error('UNINVENTORIED_CALL_FILE '+file);
 }
 const table={schemaVersion:1,executionScope:'HOST_REPAIR_ONLY',run:RUN,sourceInventoryCount:195,checkedWrapperCount:15,classificationPolicy:'EXPLICIT_V1',inventory,calls,readbacks};
 const binding={schemaVersion:1,authorization:'HOST_ONLY',run:RUN,round:15,sourceManifestSha256:sha(manifestBytes),businessCalls:0,productStarted:false,vmActions:0,round16Started:false,limits:'Host-only repair and dry-run preparation. Any future approved run requires a new authorization binding and new source snapshots.'};
 // All inputs and call references are validated before the new output root exists.
 fs.mkdirSync(output);
 const write=(file,bytes)=>{const destination=within(output,file);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,bytes,{flag:'wx'});};
 for(const copy of copies)write(copy.file,copy.bytes);
 write('call-table.json',JSON.stringify(table,null,2)+'\n');write('binding.json',JSON.stringify(binding,null,2)+'\n');
 return{output,inventoryFiles:inventory.length,calls:calls.length,businessCalls:0,productStarted:false,vmActions:0};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==2)throw Error('BUILD_REPAIR_ACCEPTS_NO_ARGUMENTS');
 console.log(JSON.stringify(buildRepair()));
}
