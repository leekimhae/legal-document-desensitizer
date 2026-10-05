import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Synthetic QA value only. Production secrets are entered in SecretPrompt.exe.
export const syntheticSecret='wb04b-window-synthetic-secret';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:a>b?1:0)):item);
export async function withSyntheticPrompt(repo,body){
  const driver=spawn(join(repo,'.runtime/python/python.exe'),['-X','utf8','-B',join(repo,'tools/acceptance/answer-secret-prompt.py'),
    '--mode','answer','--timeout-ms','90000','--text',syntheticSecret],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';driver.stdout.on('data',b=>{output+=b;});driver.stderr.on('data',b=>{output+=b;});
  const exit=new Promise((resolve,reject)=>{driver.once('error',reject);driver.once('close',resolve);});
  try{const answer=await body();assert.equal(await exit,0,output);assert.equal(output.includes(syntheticSecret),false);return answer;}
  catch(error){driver.kill();await exit.catch(()=>undefined);throw error;}
}
export async function sensitiveActions(a){
  const tab=label=>a.click(`tab-${label}`,'[data-release-panel] .release-tabs button',label);
  const data={};
  await a.stage('sign',async()=>{
    await tab('签署');await a.click('sign-status','[data-release-tab="sign"] button','读取当前版本');
    const status=(await a.response('sign-status','release.status')).result;assert.ok(status.signing);
    await a.input('sign-reviewer','[data-release-tab="sign"] input','lawyer-qa-001');
    await a.click('sign-current','[data-release-tab="sign"] button','签署当前版本');
    data.signed=(await a.response('sign-current','release.sign')).result;
    assert.equal(data.signed.releaseId,status.signing.releaseId);
    const rows=(await readFile(join(a.caseRoot,'04_审计与恢复/release-signatures.jsonl'),'utf8')).trim().split('\n');
    assert.equal(rows.length,1);data.signatureSha256=sha(Buffer.from(rows[0]+'\n'));
  });
  await a.stage('seal',async()=>{
    const resolution=await a.ask('caseActions','resolve.receipt');
    const receipt=await withSyntheticPrompt(a.repo,()=>a.ask('caseActions','vault.seal',
      {resolutionDigest:sha(Buffer.from(canonical(resolution))),clientToken:a.token()}));
    assert.ok(receipt.envelopeSha256);data.vaultReceipt=receipt;
  });
  await tab('恢复');
  await a.stage('warning',async()=>{
    await a.click('recovery-warning','[data-release-tab="recover"] button','读取恢复警示');
    data.warning=(await a.response('recovery-warning','recovery.warning')).result;
    assert.equal(data.warning.facts.length,5);
  });
  await a.stage('confirm',async()=>{
    for(let i=0;i<5;i++)await a.click(`warning-check-${i}`,`[data-release-tab="recover"] label:nth-of-type(${i+1}) input[type="checkbox"]`);
    await a.click('recovery-confirm','[data-release-tab="recover"] button','确认五项警示');
    data.grant=(await a.response('recovery-confirm','recovery.confirm')).result;
    await a.assertDisabled('[data-release-tab="recover"] button','读取恢复警示');
  });
  await a.stage('recover',async()=>{
    data.recovered=await withSyntheticPrompt(a.repo,async()=>{
      await a.click('recovery-run','[data-release-tab="recover"] button','输入口令并恢复映射');
      return (await a.response('recovery-run','recovery.run')).result;
    });
    const raw=await readFile(join(a.caseRoot,'04_审计与恢复/recovered-mapping.json')),container=JSON.parse(raw);
    assert.equal(Object.keys(container).length,10);assert.equal(container.action,'recovery.run');
    assert.equal(container.resultPayload.recordCount,data.recovered.recordCount);
    assert.equal(Object.hasOwn(data.recovered,'records'),false);data.recoveredSha256=sha(raw);
    data.runIntent=a.requestFor('recovery-run','recovery.run');
    const privateValues=container.payload.records.flatMap(row=>row.values);
    assert.ok(privateValues.length>0);await a.assertNoPrivate(privateValues);
  });
  await a.stage('audit-read',async()=>{
    await a.click('audit-read','[data-release-tab="recover"] button','读取审计记录');
    data.audit=(await a.response('audit-read','audit.read')).result;
    assert.ok(data.audit.entries.some(e=>e.action==='mapping-recovered'&&e.outcome==='succeeded'));
  });
  await a.stage('audit-verify',async()=>{
    data.verification=await withSyntheticPrompt(a.repo,async()=>{
      await a.click('audit-verify','[data-release-tab="recover"] button','校验映射三项完整性');
      return (await a.response('audit-verify','audit.verify')).result;
    });
    assert.deepEqual(data.verification,{ok:true,claims:{tokens:true,envelope:true,binding:true},issues:[]});
  });
  return data;
}
