// Round-17 six-material saved-byte snapshot audit; no controller, native broker,
// IPC, product startup or business operation is imported or invoked.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {auditCurrentStep03} from './audit-current-step03.mjs';
import {validateCurrentScan} from './step03-guard.mjs';
import {buildSensitiveReviewList} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/review-contract.ts';
import {SENSITIVE_DECISIONS_V1,SENSITIVE_DECISIONS_VERSION} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/decision-contract.ts';
import {canonicalDecision,newDecisionJournal,parseDecisionJournal,replayDecisions} from '../../paddle-build/paddle-20261115-05/source/desktop/electron/review/decision-journal.ts';
const need=(ok,code)=>{if(!ok)throw Error(code);},sha=b=>createHash('sha256').update(b).digest('hex'),norm=p=>path.win32.resolve(p).toLowerCase();
const json=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b).replace(/^\uFEFF/u,''));
const header=z.strictObject({decisionsVersion:z.enum([SENSITIVE_DECISIONS_V1,SENSITIVE_DECISIONS_VERSION]),resolutionVersion:z.string().min(1).max(64),saltFingerprint:z.string().regex(/^[a-f0-9]{64}$/u)});
function savedSources(capture){
 const sources=new Map();for(const row of capture.sources){const b=Buffer.from(row.base64,'base64');need(row.stable===true&&b.length===row.bytes&&sha(b)===row.sha256&&b.toString('base64')===row.base64,'R17_SNAPSHOT_SOURCE_BYTES');const key=norm(row.path);need(!sources.has(key),'R17_SNAPSHOT_SOURCE_DUPLICATE');sources.set(key,{...row,data:b});}return sources;
}
function coverage(capture,root){
 const found=capture.directories.filter(row=>norm(row.path)===norm(root));need(found.length===1,'R17_SNAPSHOT_DIRECTORY_COVERAGE_REQUIRED');const d=found[0];
 need(d.present===true&&d.enumerationComplete===true&&!d.error&&Array.isArray(d.entries)&&new Set(d.entries.map(e=>e.name)).size===d.entries.length&&d.entries.every(e=>e.reparse===false),'R17_SNAPSHOT_DIRECTORY_COVERAGE_INVALID');return d.entries;
}
// Mirrors the closed/canonical owning salt and generation-witness read formats.
// Native filesystem readers are deliberately not instantiated in this audit.
function saltOf(source){
 const r=json(source.data);need(Object.keys(r).sort().join()===['saltHex','saltSha256','saltVersion','schemaVersion'].join()&&r.schemaVersion===1&&r.saltVersion==='sensitive-review-salt-v1'&&/^[a-f0-9]{32}$/u.test(r.saltHex)&&r.saltSha256===sha(r.saltHex),'R17_REVIEW_SALT_INVALID');
 need(source.data.equals(Buffer.from(canonicalDecision(r)+'\n')),'R17_REVIEW_SALT_NOT_CANONICAL');return r.saltHex;
}
export function deriveReviewStats(capture,resolution){
 const sources=savedSources(capture),auditRoot=path.win32.join(capture.caseRoot,'04_审计与恢复'),configRoot=path.win32.join(capture.caseRoot,'00_任务配置'),entries=coverage(capture,auditRoot),config=coverage(capture,configRoot);
 const at=(parent,name)=>{const listed=configRoot===parent?config:entries,entry=listed.find(e=>e.name===name),s=sources.get(norm(path.win32.join(parent,name)));need(!entry||(!entry.isDirectory&&s),'R17_REVIEW_LISTED_FILE_NOT_CAPTURED');need(!s||entry,'R17_REVIEW_UNLISTED_CAPTURE');return s??null;};
 const trails={v1:null,v2:null,r1:[],r2:[]};
 for(const e of entries){
  if(!e.name.startsWith('decision-'))continue;need(!e.isDirectory,'R17_REVIEW_TRAIL_NOT_FILE');const s=at(auditRoot,e.name);
  if(e.name==='decision-header.json'||e.name==='decision-v2-header.json'){const h=header.parse(json(s.data)),version=e.name==='decision-header.json'?SENSITIVE_DECISIONS_V1:SENSITIVE_DECISIONS_VERSION;need(h.decisionsVersion===version,'R17_REVIEW_HEADER_VERSION');trails[version===SENSITIVE_DECISIONS_V1?'v1':'v2']=h;continue;}
  const match=/^decision-(v2-)?(\d{6})-([a-f0-9]{16})\.json$/u.exec(e.name);need(match,'R17_REVIEW_TRAIL_NAME_INVALID');const r=json(s.data);need(String(r.seq).padStart(6,'0')===match[2]&&typeof r.digest==='string'&&r.digest.slice(0,16)===match[3],'R17_REVIEW_RECORD_NAME_BINDING');trails[match[1]?'r2':'r1'].push(r);
 }
 trails.r1.sort((a,b)=>a.seq-b.seq);trails.r2.sort((a,b)=>a.seq-b.seq);
 need((trails.v1||trails.r1.length===0)&&(trails.v2||trails.r2.length===0),'R17_REVIEW_HEADER_MISSING');
 const saltSource=at(configRoot,'review-salt.json'),witnessSource=at(configRoot,'decision-generation.json');let journal=null;
 if(trails.v1)parseDecisionJournal({...trails.v1,records:trails.r1});
 if(trails.v2){
  need(witnessSource,'R17_REVIEW_WITNESS_REQUIRED');const w=json(witnessSource.data),wanted={schemaVersion:1,currentGeneration:2,workspaceId:capture.workspaceId,saltFingerprint:trails.v2.saltFingerprint,v1HeaderPresent:!!trails.v1,v1RecordCount:trails.r1.length,v1HeadDigest:trails.r1.at(-1)?.digest??null};
  need(witnessSource.data.equals(Buffer.from(canonicalDecision(wanted)+'\n'))&&canonicalDecision(w)===canonicalDecision(wanted),'R17_REVIEW_WITNESS_BINDING');
  if(trails.v1)need(trails.v1.saltFingerprint===trails.v2.saltFingerprint&&trails.v1.resolutionVersion===trails.v2.resolutionVersion,'R17_REVIEW_GENERATION_SEAL_DIFFERS');
  journal=parseDecisionJournal({...trails.v2,legacyHeaderPresent:!!trails.v1,legacyRecordCount:trails.r1.length,records:[...trails.r1,...trails.r2]});
 }else{need(!witnessSource,'R17_REVIEW_ORPHAN_WITNESS');if(trails.v1)journal=parseDecisionJournal({...trails.v1,records:trails.r1});}
 need(saltSource||!journal,'R17_REVIEW_TRAIL_WITHOUT_SALT');const salt=saltSource?saltOf(saltSource):'no-review-salt-yet',listing=buildSensitiveReviewList(resolution);
 journal??=newDecisionJournal(listing.resolutionVersion,salt);const decision=replayDecisions(journal,listing,salt);
 return {stats:decision.stats,journalRecords:journal.records.length,recordHeadDigest:journal.records.at(-1)?.digest??null,saltState:saltSource?'verified-present':'verified-absent',generation:trails.v2?2:trails.v1?1:null};
}
export function verifySnapshotTextRun(rows,stats){
 const hits=rows.flatMap((r,i)=>r.type==='Text'&&r.id==='review-title'&&r.name==='复核进度'?[i]:[]);need(hits.length===1,'R17_SNAPSHOT_TITLE_NOT_UNIQUE');const title=hits[0];let frame=title-1;while(frame>=0&&rows[frame].type==='Text')frame--;need(frame>=0&&rows[frame].type==='Group'&&rows[frame].name==='复核进度','R17_SNAPSHOT_FRAME_REQUIRED');
 const pieces=[];let end=title+1;for(;end<rows.length&&rows[end].type==='Text';end++){need(typeof rows[end].name==='string','R17_SNAPSHOT_TEXT_UNAVAILABLE');pieces.push(rows[end].name);need(pieces.length<=16&&pieces.join('').length<=512,'R17_SNAPSHOT_TEXT_RUN_LIMIT');}
 const paragraph=pieces.join(''),match=/^共\s*(\d+)\s*处发现、已作决定\s*(\d+)\s*条、仍未决\s*(\d+)\s*处。\s*(?:本页只呈现当前记录的内容，不判断这些记录是否仍然适用。)?$/u.exec(paragraph);need(match,'R17_SNAPSHOT_COUNT_SENTENCE');const [mentions,records,undecided]=match.slice(1).map(Number);
 need([stats.rowCount,stats.recordCount,stats.undecidedCount].every(n=>Number.isInteger(n)&&n>=0)&&mentions===stats.rowCount&&records===stats.recordCount&&undecided===stats.undecidedCount,'R17_SNAPSHOT_COUNTS_DIFFER_FROM_VERIFIED_DECISIONS');
 return {snapshotReadable:true,rendered:true,mentions,records,undecided,titleIndex:title,firstTextIndex:title+1,lastTextIndex:end-1,textRows:pieces.length,paragraph};
}
export function auditRound17Snapshot(input){
 const audit=auditCurrentStep03(input),capture=json(input.captureBytes),resolve=audit.guardFacts.resolveReceipt,view=capture.ui;
 need(audit.run==='full17-20261116-01'&&audit.mode==='strict-r17'&&audit.sourceBindings.length===6&&audit.resources.resolve.kind==='current'&&resolve&&validateCurrentScan(audit.guardFacts.scanView,audit.sourceBindings).valid,'R17_SNAPSHOT_CURRENT_SIX_MATERIAL_STATE_REQUIRED');
 need(view?.workspaceId===audit.workspaceId&&Array.isArray(view.errors)&&view.errors.length===0&&Array.isArray(view.rows),'R17_SNAPSHOT_UI_BINDING_OR_ERRORS');const names=view.rows.map(r=>r.name);need(names.includes('跨文件分组与冲突'),'R17_SNAPSHOT_GROUP_RENDER_REQUIRED');need(!names.some(n=>typeof n==='string'&&/^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行/u.test(n)),'R17_SNAPSHOT_BUSY');const buttons=view.rows.filter(r=>r.type==='Button'&&r.name==='读取本案复核数据');need(buttons.length===1&&buttons[0].enabled===true,'R17_SNAPSHOT_READ_CONTROL_REQUIRED');
 const decision=deriveReviewStats(capture,resolve);need(decision.stats.rowCount===resolve.stats.mentionCount,'R17_SNAPSHOT_RESOLVE_DECISION_ROW_COUNT');const rendering=verifySnapshotTextRun(view.rows,decision.stats);
 return {...audit,step3Pass:false,requiresGroupingAudit:true,completion:{valid:true,documents:resolve.stats.documentCount,mentions:resolve.stats.mentionCount,entityCount:resolve.stats.entityCount,conflictCount:resolve.stats.conflictCount,resolveSequence:audit.resources.resolve.sequence,ledgerRows:audit.ledgerRows,decision:decision.stats,snapshotEvidence:'SCOPED_UIA_TEXT_RUN',rawSnapshot:'NOT_CAPTURED',...rendering,releaseValidity:'NOT_VERIFIED',releaseAllowed:false},limits:[...audit.limits,'Verified review progress is derived by the owning decision-journal replay from preserved case bytes; resolve grouping decisions are a different counter.','The full B03 grouping step also requires the independent six-material business grouping audit; readable snapshot alone cannot pass that step.','UIA rendering is not a raw IPC response. Release permission/validity is not established here.']};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){const [capture,settled,proof,output]=process.argv.slice(2);need(capture&&settled&&proof&&output&&process.argv.length===6,'USAGE: node snapshot-render-verifier.mjs capture settled step01 output');const result=auditRound17Snapshot({captureBytes:fs.readFileSync(capture),settledBytes:fs.readFileSync(settled),proofBytes:fs.readFileSync(proof),paths:{capture:path.resolve(capture),settled:path.resolve(settled),proof:path.resolve(proof)}});fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({run:result.run,step3Pass:result.step3Pass,completion:result.completion,output}));}
