// Read-only provenance for the archived S donor. No Git, owning-module import,
// subprocess, file mutation, product, Native host, model, G or network operation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {win32 as p} from 'node:path';
import {createHash} from 'node:crypto';

const MAIN='E:/CodexData/Projects/2026案件脱敏软件';
export const DONOR_ROOT='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件';
export const HISTORICAL_COMMIT='7b59e84c4de3c500e41376752c944cc3a1739638';
export const DONOR_KIND='ARCHIVED_RAW_PINNED_SCENE';
export const HISTORY_FACTS_PIN=Object.freeze({path:MAIN+'/artifacts/WB-08/formal-g03-20261031/admission-facts.json',bytes:857459,rawSha256:'c61f60bd692a064c30a4a82b838474f99fceb39d39e84c8016a000c2b3e4ab83'});
const HELPER_PATH=MAIN+'/artifacts/WB-08/formal-g04-20261031/archived-donor-provenance.mjs';
const BINARIES=['out/native/SidecarHost.exe','out/native/MineruHost.exe','out/native/PathBroker.exe','out/native/SidecarIntegrity.cs','out/native/MineruIntegrity.cs'];
const norm=x=>p.resolve(x).toLowerCase(),sha=b=>createHash('sha256').update(b).digest('hex');
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const id=s=>({bytes:Number(s.size),dev:String(s.dev),ino:String(s.ino),mtimeNs:String(s.mtimeNs),ctimeNs:String(s.ctimeNs),nlink:Number(s.nlink),kind:'file'});
function relative(value){check(typeof value==='string'&&value.length>0&&!value.includes('\\')&&!p.isAbsolute(value),'ARCHIVE_RELATIVE');for(const part of value.split('/'))check(part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f]/u.test(part)&&!/[. ]$/u.test(part),'ARCHIVE_PATH_COMPONENT');return value;}
function expectedPath(row){relative(row.relative);const result=p.resolve(DONOR_ROOT,...row.relative.split('/'));check(norm(result).startsWith(norm(DONOR_ROOT)+'\\')&&norm(row.path)===norm(result),'ARCHIVE_MEMBER_ROOT');return result;}
function unique(rows){check(new Set(rows.map(r=>r.relative.toLowerCase())).size===rows.length,'ARCHIVE_DUPLICATE_MEMBER');}
function memberShape(row){expectedPath(row);check(Number.isSafeInteger(row.bytes)&&row.bytes>=0&&row.bytes<=64*1024*1024&&/^[a-f0-9]{64}$/u.test(row.rawSha256)&&row.kind==='file'&&row.reparse===false,'ARCHIVE_MEMBER_PIN');}
export function validateHistoricalFacts(facts){
  check(facts?.schemaVersion===1&&facts.kind==='formal-g03-readonly-admission-facts'&&facts.status==='READONLY_ADMISSION_FACTS_PASS_NOT_EXECUTION','ARCHIVE_HISTORY_SHAPE');
  check(norm(facts.source?.root??'')===norm(DONOR_ROOT)&&facts.source.head===HISTORICAL_COMMIT,'ARCHIVE_HISTORY_ROOT_COMMIT');
  const sourceClosure=facts.contention?.sourceClosure,buildMembers=facts.build?.files,bindings=facts.contention?.originalCurrentBindings;
  check(Array.isArray(sourceClosure)&&sourceClosure.length===131&&Array.isArray(buildMembers)&&buildMembers.length===33,'ARCHIVE_HISTORY_COUNTS');unique(sourceClosure);unique(buildMembers);
  check(sourceClosure.filter(r=>r.domain==='sources').length===126&&sourceClosure.filter(r=>r.domain==='binaries').length===5&&Object.keys(bindings?.sources??{}).length===126&&Object.keys(bindings?.binaries??{}).length===5,'ARCHIVE_HISTORY_DOMAINS');
  for(const row of sourceClosure){memberShape(row);if(row.domain==='sources'){check(/^[a-f0-9]{64}$/u.test(row.normalizedSha256)&&bindings.sources[row.relative]===row.normalizedSha256,'ARCHIVE_HISTORY_NORMALIZED');if(row.relative==='contracts/acceptance/current-generation.json')check(row.normalizedSha256===row.rawSha256,'ARCHIVE_CONFIG_RAW_EXCEPTION');}
    else check(row.domain==='binaries'&&BINARIES.includes(row.relative)&&row.normalizedSha256===null&&bindings.binaries[row.relative]===row.rawSha256,'ARCHIVE_BINARY_RAW_ONLY');}
  for(const row of buildMembers){memberShape(row);check(row.relative.startsWith('out/'),'ARCHIVE_BUILD_ROOT');}
  for(const binary of sourceClosure.filter(r=>r.domain==='binaries')){const same=buildMembers.find(r=>r.relative===binary.relative);check(same?.rawSha256===binary.rawSha256&&same.bytes===binary.bytes,'ARCHIVE_BUILD_BINARY_ASSOCIATION');}
  return {sourceClosure,buildMembers};
}
export function assertArchivedGitAbsent(io=fs){
  try{io.lstatSync(p.join(DONOR_ROOT,'.git'));}catch(e){if(e.code==='ENOENT')return true;throw e;}
  check(false,'ARCHIVED_DONOR_GIT_METADATA_PRESENT');
}
function parents(io,directory){let at=p.resolve(directory);for(;;){const s=io.lstatSync(at,{bigint:true});check(s.isDirectory()&&!s.isSymbolicLink(),'ARCHIVE_PARENT_REPARSE');check(norm(io.realpathSync.native(at))===norm(at),'ARCHIVE_PARENT_REALPATH');const next=p.dirname(at);if(next===at)break;at=next;}}
function plainRead(io,file){
  parents(io,p.dirname(file));const before=io.lstatSync(file,{bigint:true});check(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1n,'ARCHIVE_PRIVATE_REGULAR_FILE');check(norm(io.realpathSync.native(file))===norm(file),'ARCHIVE_FILE_REALPATH');
  const data=io.readFileSync(file);assert.deepEqual(id(io.lstatSync(file,{bigint:true})),id(before),'ARCHIVE_FILE_CHANGED_DURING_READ');check(data.length===Number(before.size),'ARCHIVE_FILE_SIZE_CHANGED');return {data,identity:id(before)};
}
export function readArchivedMember(io,row,normalizeSource){
  const file=expectedPath(row);check(Number.isSafeInteger(row.bytes)&&row.bytes>=0&&row.bytes<=64*1024*1024,'ARCHIVE_MEMBER_SIZE');
  const value=plainRead(io,file);check(value.data.length===row.bytes&&sha(value.data)===row.rawSha256,'ARCHIVE_CURRENT_RAW_MISMATCH');
  const result={relative:row.relative,...(row.domain?{domain:row.domain}:{}),path:file,bytes:row.bytes,rawSha256:row.rawSha256,identity:value.identity};
  if(normalizeSource){check(row.domain==='sources','ARCHIVE_NORMALIZE_DOMAIN');const normalizedSha256=row.relative==='contracts/acceptance/current-generation.json'?sha(value.data):sha(Buffer.from(new TextDecoder('utf-8',{fatal:true}).decode(value.data).replace(/\r\n/gu,'\n')));check(normalizedSha256===row.normalizedSha256,'ARCHIVE_CURRENT_NORMALIZED_MISMATCH');result.normalizedSha256=normalizedSha256;}
  return result;
}
export function getArchivedDonorProvenanceHelperPin(){const value=plainRead(fs,HELPER_PATH);return {path:HELPER_PATH,bytes:value.data.length,rawSha256:sha(value.data)};}
export function readArchivedDonorProvenance(){
  assertArchivedGitAbsent();parents(fs,DONOR_ROOT);const history=plainRead(fs,HISTORY_FACTS_PIN.path);check(history.data.length===HISTORY_FACTS_PIN.bytes&&sha(history.data)===HISTORY_FACTS_PIN.rawSha256,'ARCHIVE_HISTORY_RAW_PIN');
  const spec=validateHistoricalFacts(JSON.parse(history.data)),sourceClosure=spec.sourceClosure.map(row=>readArchivedMember(fs,row,row.domain==='sources')),buildMembers=spec.buildMembers.map(row=>readArchivedMember(fs,row,false));
  for(const row of [...sourceClosure,...buildMembers])assert.deepEqual(id(fs.lstatSync(row.path,{bigint:true})),row.identity,'ARCHIVE_SNAPSHOT_MEMBER_CHANGED');
  assertArchivedGitAbsent();const current131And33Pins={sourceClosure,buildMembers,sourceClosureCounts:{sources:126,binaries:5}};
  return {kind:DONOR_KIND,root:DONOR_ROOT,historicalCommit:HISTORICAL_COMMIT,historyFactsPin:{...HISTORY_FACTS_PIN},liveGitVerified:false,currentGitMetadata:'ABSENT',current131And33Pins,currentSnapshotSha256:sha(Buffer.from(JSON.stringify(current131And33Pins)))};
}
function header(value){check(value?.kind===DONOR_KIND&&norm(value.root??'')===norm(DONOR_ROOT)&&value.historicalCommit===HISTORICAL_COMMIT&&value.liveGitVerified===false&&value.currentGitMetadata==='ABSENT','ARCHIVE_PROVENANCE_KIND');assert.deepEqual(value.historyFactsPin,HISTORY_FACTS_PIN,'ARCHIVE_PROVENANCE_HISTORY_PIN');check(value.current131And33Pins?.sourceClosure?.length===131&&value.current131And33Pins?.buildMembers?.length===33&&/^[a-f0-9]{64}$/u.test(value.currentSnapshotSha256),'ARCHIVE_PROVENANCE_COUNTS');}
export function assertSameArchivedDonorProvenance(recorded,current){header(recorded);header(current);assert.deepEqual(current,recorded,'ARCHIVED_DONOR_PROVENANCE_CHANGED');return true;}
export function verifyArchivedDonorProvenance(recorded){const current=readArchivedDonorProvenance();assertSameArchivedDonorProvenance(recorded,current);return {ok:true,donorProvenance:current};}
