// Offline addendum only: consume two captured JSON files, never inspect the VM,
// enumerate live directories, rerun business, or rewrite the original evidence.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const parse=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,''));
const nonempty=value=>typeof value==='string'&&value.length>0;
const validPath=value=>nonempty(value)&&!value.includes('\0')&&path.win32.isAbsolute(value);
const key=value=>path.win32.normalize(value).replace(/\\+$/u,'').toLowerCase();
const validId=value=>typeof value==='string'&&/^[a-f0-9]{8}:[a-f0-9]{16}$/iu.test(value);

export function auditFrozenDirectories({baseline,postcheck,baselineSha256}){
 const issues=[];let baselineValid=true,bindingTrusted=true;
 const add=(code,details={})=>issues.push({code,...details});
 const originals=Array.isArray(baseline?.directories)?baseline.directories:[];
 if(!originals.length){add('INITIAL_BASELINE_EMPTY_OR_INVALID');baselineValid=false;}
 const initial=new Map();
 for(const original of originals){
  if(!validPath(original?.path)||!validId(original?.id)||!nonempty(original?.sddl)){add('INITIAL_ENTRY_INVALID',{path:original?.path??null});baselineValid=false;continue;}
  const normalized=key(original.path);
  if(initial.has(normalized)){add('DUPLICATE_INITIAL_PATH',{path:original.path});baselineValid=false;continue;}
  initial.set(normalized,original);
 }
 const snapshot=postcheck?.oldFrozenDirectories;
 if(postcheck?.run!=='full10-20261115-01'){add('POSTCHECK_RUN_DIFFERS');bindingTrusted=false;}
 if(!snapshot||snapshot.checkedOnlyInitialPaths!==true||snapshot.baselineUtc!==baseline?.utc){add('SNAPSHOT_BASELINE_SCOPE_DIFFERS');bindingTrusted=false;}
 if(snapshot?.baselineCount!==originals.length)add('SNAPSHOT_BASELINE_COUNT_DIFFERS',{recorded:snapshot?.baselineCount??null,actual:originals.length});
 const sources=Array.isArray(postcheck?.sources)?postcheck.sources.filter(source=>validPath(source?.path)&&path.win32.basename(source.path).toLowerCase()==='frozen-directories-before.json'):[];
 if(sources.length!==1||sources[0]?.sha256!==baselineSha256||!/^[a-f0-9]{64}$/u.test(baselineSha256??'')){add('CAPTURED_BASELINE_SHA_BINDING_DIFFERS');bindingTrusted=false;}
 const observedRows=Array.isArray(snapshot?.rows)?snapshot.rows:[],observed=new Map();
 if(!Array.isArray(snapshot?.rows))add('OBSERVED_ROWS_MISSING');
 for(const row of observedRows){
  if(!validPath(row?.path)){add('OBSERVED_PATH_INVALID');continue;}
  const normalized=key(row.path);
  if(observed.has(normalized)){add('DUPLICATE_OBSERVED_PATH',{path:row.path});continue;}
  observed.set(normalized,row);
  if(!initial.has(normalized))add('EXTRA_OBSERVED_PATH',{path:row.path});
 }
 const rows=[];
 for(const [normalized,original] of initial){
  const observedRow=observed.get(normalized);
  if(!observedRow){add('MISSING_OBSERVED_PATH',{path:original.path});rows.push({path:original.path,status:'UNKNOWN',reason:'MISSING_OBSERVED_PATH'});continue;}
  const beforeBound=observedRow.idBefore===original.id&&observedRow.sddlBefore===original.sddl;
  const afterPresent=validId(observedRow.idAfter)&&nonempty(observedRow.sddlAfter);
  const identitySame=afterPresent&&observedRow.idAfter===original.id;
  const sddlSame=afterPresent&&observedRow.sddlAfter===original.sddl;
  let status='UNKNOWN',reason=null;
  if(!beforeBound){reason='OBSERVED_BEFORE_BINDING_DIFFERS';add(reason,{path:original.path});}
  else if(!afterPresent){reason='OBSERVED_AFTER_MISSING';add(reason,{path:original.path});}
  else if(!identitySame||!sddlSame){status='FAIL';reason='DIRECTORY_ID_OR_SDDL_DIFFERS';}
  else if(observedRow.status!=='PASS'||observedRow.identitySame!==true||observedRow.sddlSame!==true){reason='OBSERVED_STATUS_OR_FLAGS_NOT_PASS';add(reason,{path:original.path});}
  else status='PASS';
  rows.push({path:original.path,idBefore:original.id,idAfter:observedRow.idAfter??null,identitySame,sddlSame,sddlBeforeSha256:sha(Buffer.from(original.sddl)),sddlAfterSha256:nonempty(observedRow.sddlAfter)?sha(Buffer.from(observedRow.sddlAfter)):null,originalRowStatus:observedRow.status??null,status,...(reason?{reason}:{})});
 }
 const status=!baselineValid||!bindingTrusted?'UNKNOWN':rows.some(row=>row.status==='FAIL')?'FAIL':issues.length||rows.some(row=>row.status!=='PASS')||rows.length!==originals.length||observedRows.length!==originals.length?'UNKNOWN':'PASS';
 const legacyCountDefect=status==='PASS'&&snapshot.status==='UNKNOWN'&&originals.length!==22&&observedRows.every(row=>row.status==='PASS'&&row.identitySame===true&&row.sddlSame===true);
 return {schemaVersion:1,run:'full10-20261115-01',scope:'Offline addendum: initial frozen directory file IDs and SDDL only',auditedUtc:new Date().toISOString(),status,initialDirectoryCount:originals.length,uniqueValidInitialPathCount:initial.size,checkedDirectoryCount:rows.length,observedRowCount:observedRows.length,initialPathsOnly:true,rows,issues,originalFrozenSummary:{status:snapshot?.status??null,baselineCount:snapshot?.baselineCount??null,explanation:legacyCountDefect?{code:'LEGACY_FIXED_22_COUNT',legacyExpectedCount:22,actualInitialCount:originals.length,originalUnknownCause:'Original collector used rows.Count -ne 22, although every captured initial-path row was PASS. The dynamic offline comparison above uses the actual unique valid initial baseline.'}:{code:'NO_LEGACY_COUNT_CORRECTION_ESTABLISHED'}},originalPostcheckStatus:postcheck?.status??null,formalAcceptance:'NOT_REEVALUATED',vmAccessed:false,businessExecuted:false,sourceEvidenceModified:false,limits:['Only the already captured initial directory file IDs and SDDL are compared; no directory is read live.','Original postcheck-final.json remains unchanged, including its overall UNKNOWN and all other findings.','This addendum does not establish descendant file contents, continuous exit timing, complete job coverage, ACL restoration, formal acceptance, or completion of R4.']};
}

export function runCli(args){
 if(args.length!==3)throw Error('Usage: node tools/wb08/audit-r10-freeze.mjs <frozen-directories-before.json> <postcheck-final.json> <NEW-addendum.json>');
 const [baselinePath,postcheckPath,outputPath]=args.map(value=>path.resolve(value));
 if(outputPath===baselinePath||outputPath===postcheckPath)throw Error('OUTPUT_IS_INPUT');
 const baselineBytes=fs.readFileSync(baselinePath),postcheckBytes=fs.readFileSync(postcheckPath);
 const report=auditFrozenDirectories({baseline:parse(baselineBytes),postcheck:parse(postcheckBytes),baselineSha256:sha(baselineBytes)});
 report.inputs=[{path:baselinePath,bytes:baselineBytes.length,sha256:sha(baselineBytes)},{path:postcheckPath,bytes:postcheckBytes.length,sha256:sha(postcheckBytes)}];
 fs.writeFileSync(outputPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const report=runCli(process.argv.slice(2));console.log(JSON.stringify({status:report.status,initialDirectoryCount:report.initialDirectoryCount,checkedDirectoryCount:report.checkedDirectoryCount,originalFrozenSummary:report.originalFrozenSummary.status,originalUnknownReason:report.originalFrozenSummary.explanation.code,originalPostcheckStatus:report.originalPostcheckStatus,formalAcceptance:report.formalAcceptance}));if(report.status!=='PASS')process.exitCode=1;}catch(error){console.error(error.message);process.exitCode=1;}
}
