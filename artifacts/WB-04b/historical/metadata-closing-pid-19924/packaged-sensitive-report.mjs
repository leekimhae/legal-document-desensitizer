import { packagedReleaseUiOutcome } from './packaged-release-ui-report.mjs';
import { exactUtc } from '../acceptance/release-sign-recovery-window-report.mjs';
export const sensitiveUiActions=Object.freeze({'sign-current':'release.sign','recovery-warning':'recovery.warning',
  'recovery-confirm':'recovery.confirm','recovery-run':'recovery.run','audit-read':'audit.read','audit-verify':'audit.verify'});
export function packagedSensitiveOutcome(report){
  const base=packagedReleaseUiOutcome(report);if(!base.ok)return base;
  const first=report.phases[0].transcript.bootstrap;
  if(first?.verified!==true||first.manifestSha256!==report.phases[1].transcript.bootstrap?.manifestSha256)return {ok:false,message:'first package import raw bootstrap'};
  return sensitiveProjectionOutcome(report.phases[1].transcript,report.phases[2].transcript);
}
export function sensitiveProjectionOutcome(publish,restart){
  const fail=message=>({ok:false,message});
  const s=publish.sensitive;
  if(!s||!restart.sensitiveRestart?.oldGrantRefused||!publish.bootstrap?.verified||!restart.bootstrap?.verified)return fail('sensitive package/bootstrap/restart evidence');
  const isolation=restart.sensitiveRestart.agentIsolation;
  if(isolation?.harnessExit!==0||isolation.profileDeleted!==true||isolation.grantRevoked!==true
    ||JSON.stringify(isolation.rows?.map(row=>row.label))!==JSON.stringify(['recoveryContainer','recoveryStage','mappingContainer'])
    ||isolation.rows.some(row=>row.ok!==true||row.exitCode!==0||row.result?.publicationRead!==true||row.result?.privateRead!==false))return fail('actual Agent private denial/positive control/cleanup');
  for(const t of [publish,restart])if(!/^[a-f0-9]{64}$/u.test(t.bootstrap.manifestSha256)||t.bootstrap.fileCount<20)return fail('package bootstrap source set');
  let last=0;
  for(const [id,action] of Object.entries(sensitiveUiActions)){
    const rows=publish.steps.filter(row=>row.origin?.id===id&&row.action===action);
    if(rows.length!==1)return fail(`unique actual UI receipt: ${action}`);
    const row=rows[0],control=publish.controls.find(c=>c.id===id&&c.seq===row.origin.seq);
    if(!control||control.kind!=='click'||control.before?.found!==true||control.before.enabled!==true||control.before.hash!=='#publish'
      ||control.before.tag!=='BUTTON'||row.channel!=='caseRelease'||!row.response?.ok||control.seq<=last)return fail(`actual sensitive control: ${action}`);
    last=control.seq;
    if(JSON.stringify(row.request).match(/"(?:secret|master|records|outputPath)"/u))return fail('private request surface');
    const key={'release.sign':'signed','recovery.warning':'warning','recovery.confirm':'grant','recovery.run':'recovered','audit.read':'audit','audit.verify':'verification'}[action];
    if(JSON.stringify(row.response.result)!==JSON.stringify(s[key]))return fail('sensitive result differs from actual Main receipt');
  }
  if(s.warning?.facts?.length!==5||s.runIntent?.grantId!==s.grant?.grantId||s.recovered?.recordCount!==s.vaultReceipt?.recordCount)return fail('continuous recovery evidence');
  if(JSON.stringify(s.verification)!==JSON.stringify({ok:true,claims:{tokens:true,envelope:true,binding:true},issues:[]}))return fail('three mapping claims');
  if(!/^[a-f0-9]{64}$/u.test(s.signatureSha256??'')||!/^[a-f0-9]{64}$/u.test(s.recoveredSha256??'')
    ||restart.sensitiveRestart.signatureSha256!==s.signatureSha256||restart.sensitiveRestart.recoveredSha256!==s.recoveredSha256)return fail('persisted sensitive output');
  if(JSON.stringify(s.stages?.map(row=>row.name))!==JSON.stringify(['sign','seal','warning','confirm','recover','audit-read','audit-verify']))return fail('sensitive stage set');
  try{let previous=-1n;for(const row of s.stages){const start=exactUtc(row.startedAt),end=exactUtc(row.completedAt);if(start<previous||end<start)return fail('stage time');previous=end;}}catch{return fail('stage UTC');}
  if(!/^[a-f0-9]{64}$/u.test(s.screenshot?.sha256??''))return fail('sensitive screenshot');
  return {ok:true,message:'Actual package signing, contained recovery, audit verification and independent restart verified'};
}
