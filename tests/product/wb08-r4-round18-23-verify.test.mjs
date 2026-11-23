import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertScanOrganization, criteria, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261123-23/checks.mjs';
import {auditCurrentStep03} from '../../artifacts/WB-08/r4-round18-20261123-23/auditors/audit-current-step03.mjs';
import {auditGroups} from '../../artifacts/WB-08/r4-round18-20261123-23/auditors/audit-step03.mjs';
import {auditRound17Snapshot} from '../../artifacts/WB-08/r4-round18-20261123-23/auditors/snapshot-render-verifier.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261123-23/local-tools/network.mjs';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-23/',import.meta.url));
const bytes=name=>readFileSync(join(root,name));
const read=name=>JSON.parse(bytes(name));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const digest=name=>hash(bytes(name));
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);
const manifest=read('manifest.json'), archive=read('execution-verification.json');
const {run,task,networkTask}=manifest;
const {manifestSha256,sequence,workspaceId}=archive;
const report=id=>main('response-'+sequence[id]+'.json').report;
const finalFile=name=>main('final-readback-files/'+name);

test('R4-23 binds one offline and one main dispatch to the approved manifest and bridge session',()=>{
  assert.equal(manifestSha256,'844e429d587d75b60c5ad550b73a51aa7c245b6bf47bc56a34bf856c9df136d9');
  assert.equal(digest('manifest.json'),manifestSha256);
  assert.deepEqual(read('authorization.json'),{run,manifestSha256,approvedFullR4:true,fullR4Allowed:true,
    ocrAllowed:true,maxOcr:1,maxDispatches:1,vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}});
  const bridge=read('state/bridge-ready.json');
  assert.equal(bridge.state,'READY');
  assert.ok(Date.parse(bridge.checkedAt)<Date.parse(bridge.expiresAt));
  const refreshed=read('state/bridge-main-ready.json');
  assert.equal(refreshed.state,'READY');
  assert.ok(Date.parse(refreshed.checkedAt)<Date.parse(refreshed.expiresAt));
  assert.ok(Date.parse(refreshed.checkedAt)>Date.parse(bridge.checkedAt));
  assert.deepEqual([archive.bridge,archive.mainBridge],[bridge,refreshed]);
  assert.deepEqual([net('dispatch.claim.json'),main('dispatch.claim')],[{run,task:networkTask,manifestSha256},{run,task,manifestSha256}]);
  const offline=validateOfflineResult(net('network-result.json'));
  assert.deepEqual(offline.network,[{name:'Ethernet0',status:'Disconnected'}]);
  assert.deepEqual([offline.productStarts,offline.uiaSamples],[0,0]);
});

test('B01 and B02 keep six original byte bindings and prove five text routes and one two-page OCR route',()=>{
  const imported=main('step01-materials.json');
  assert.deepEqual([imported.workspace.workspaceId,imported.status,imported.receiptCount,imported.materials.length],[workspaceId,'PASS',1,6]);
  const expected=read('payload/runner/版本与素材清单.json').materials.filter(row=>row.role==='positive');
  assert.deepEqual(imported.materials.map(row=>[row.sourceSha256,row.storedSha256,row.sourceBytes,row.storedBytes]),
    expected.map(row=>[row.sha256,row.sha256,row.bytes,row.bytes]));
  assert.equal(imported.materials.at(-1).sourceSha256,manifest.scanFixture.sha256);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(manifest.scanFixture.sha256));
  const nav=report('parse');
  assert.deepEqual([nav.status,nav.activation.intendedActivations],['RETURNED_TO_02',1]);
  assert.deepEqual(nav,main('guest-step02-navigation.json'));
  const parsed=report('observe-parse');
  for(const [index,material] of parsed.materials.entries()){
    const [route]=material.routes;
    assert.deepEqual([route.status,route.sourceMatches,route.resultVerified,route.finalEngine],
      ['succeeded',true,true,index===5?'mineru':'markitdown']);
  }
  const settled='state/main/step02-settled-originals.json';
  assert.equal(digest(settled),report('settled').sha256);
  const audit=verifySettledScan(read(settled),imported,parsed,manifest.scanFixture);
  assert.deepEqual(audit,main('step02-material06-ocr-audit.json'));
  assert.deepEqual([audit.pages,audit.organizationMentions],[2,2]);
});

test('the B02 operator receipt binds the real reply and each of its six source attachments',()=>{
  const witness=verifyWitness(join(root,'state/operator'),'parse-evidence',workspaceId);
  assert.deepEqual(witness,main('parse-evidence.json'));
  assert.deepEqual(Object.keys(witness.checks),criteria['parse-evidence']);
  for(const [check,{file}] of Object.entries(witness.checks)){
    const attachment=read('state/operator/evidence/'+file);
    assert.deepEqual([attachment.run,attachment.id,attachment.workspaceId,attachment.check,attachment.result],
      [run,witness.id,workspaceId,check,'PASS']);
    assert.deepEqual(attachment.operatorConfirmation,{outcome:'PASS',messageId:'msg_ac032c4b934a'});
    for(const source of attachment.sources){
      assert.match(source.file,/^(?:state\/(?:main|network)\/|inputs\/truth\/)[^/]+$/u);
      const raw=bytes(source.file);
      assert.deepEqual([raw.length,hash(raw)],[source.bytes,source.sha256]);
    }
  }
});

test('B03 invokes the group action once, then independently verifies grouped, split and final snapshots',()=>{
  const group=report('group'), summary=archive.group;
  assert.deepEqual([group.status,group.submitted,group.intent.status,group.intent.actionId,group.requiresResolveAudit],
    ['SUBMITTED_REQUIRES_RESOLVE_AUDIT',true,'INVOKED','step03-initial-groups',true]);
  assert.equal(sequence.group,summary.seq);
  assert.deepEqual(finalFile('step03-initial-groups.intent.json'),group.intent.intent);
  assert.equal(win32.basename(group.intent.diagnosticPath),summary.diagnostic);
  const guard=finalFile(summary.diagnostic).position;
  assert.deepEqual([guard.status,guard.snapshot.available,guard.snapshot.intersectsMeasuredClip],['READY',true,true]);
  assert.equal(summary.repositioned,!!guard.recoveryDiagnostic);
  const input=stage=>({captureBytes:bytes('state/main/'+stage+'.json'),settledBytes:bytes('state/main/step02-settled-originals.json'),
    proofBytes:bytes('state/main/step01-materials.json')});
  const scope={run,guestRoot:manifest.guestRoot,outputRoot:manifest.outputRoot};
  const scan=auditCurrentStep03(input('scan'),scope);
  assert.deepEqual(scan.currentScanProof,finalFile('step03-current-scan-valid.json'));
  const initial=auditCurrentStep03(input('capture-initial'),scope);
  const split=auditCurrentStep03(input('capture-split'),scope);
  assert.notEqual(initial.resources.resolve.containerSha256,split.resources.resolve.containerSha256);
  const groups=auditGroups(main('capture-split.json'),main('step01-materials.json'));
  assert.equal(groups.status,'PASS');
  assertScanOrganization(groups,manifest.scanFixture);
  assert.equal(auditRound17Snapshot(input('snapshot')).completion.valid,true);
  assert.equal(archive.checkpoints.B03,'PASS');
});

test('the ordered checkpoint proofs and evidence index match the saved run bytes',()=>{
  assert.equal(archive.main.checkpointCount,30);
  assert.deepEqual(archive.completed,manifest.businessSteps.slice(0,archive.completed.length).map(step=>step.id));
  let previous=0;
  for(const id of archive.completed){
    const proof=main('completed-'+id+'.json');
    const name='response-'+proof.seq+'.json', response=main(name);
    assert.ok(proof.seq>previous);
    assert.deepEqual([proof.run,proof.id,proof.seq,proof.sha256],[run,id,sequence[id],digest('state/main/'+name)]);
    assert.deepEqual([response.run,response.id,response.seq],[run,id,proof.seq]);
    previous=proof.seq;
  }
  const files=['authorization.json',...readdirSync(join(root,'state'),{recursive:true})
    .map(name=>('state/'+name).replaceAll('\\','/')).filter(name=>statSync(join(root,name)).isFile())].sort();
  assert.equal(files.length,729);
  assert.deepEqual(Object.keys(archive.evidence),files);
  for(const file of files)assert.equal(archive.evidence[file],digest(file),file);
});


test('B04 submits the buyer once and stops during enterprise readback before enterprise apply',()=>{
  const terminal=main('result.json'),final=main('final-readback.json');
  assert.deepEqual([terminal.status,terminal.requests,terminal.fault.stage,terminal.fault.phase,terminal.fault.code,
    terminal.fault.exceptionType,terminal.fault.hresult],
   ['STOPPED',52,'step04-enterprise-apply','batch-readback','R18_UI_SUBPHASE_EXCEPTION','Other',-2146233087]);
  assert.deepEqual(archive.checkpoints,{
    B01:'PASS',B02:'PASS',B03:'PASS',B04:'PARTIAL',B05:'NOT_RUN',B06:'NOT_RUN',B07:'NOT_RUN',B08:'NOT_RUN',B09:'NOT_RUN',
  });
  assert.equal(archive.completed.at(-1),'step04-enterprise-plan');
  const expected=[
    ['step04-name-confirm','确认建议'],['step04-name-edit','指定代称'],['step04-name-revoke','撤销当前决定'],
    ['step04-name-keep','保留原文'],['step04-name-final','确认建议'],['step04-buyer-confirm','确认建议'],
  ];
  assert.deepEqual(Object.keys(archive.decisions),expected.map(([id])=>id));
  for(const [index,[id,kind]] of expected.entries()){
    const {status,submitted}=report(id);
    assert.deepEqual([sequence[id],status,submitted.status,submitted.intent.status,submitted.kindOption],
      [45+index,'SUBMITTED','SUBMITTED','INVOKED',kind]);
    const name=id+'.intent.json',intent=finalFile(name);
    assert.deepEqual(intent,submitted.intent.intent);
    assert.deepEqual([intent.actionId,intent.workspaceId],[id,workspaceId]);
    assert.deepEqual(archive.decisions[id],{seq:45+index,kind,writeIntent:name,
      quickIntentPresent:final.files.some(row=>row.name===id+'-choose-kind.intent.json')});
    assert.equal(final.files.filter(row=>row.name===name).length,1);
  }
  assert.deepEqual([sequence['step04-enterprise-plan'],report('step04-enterprise-plan').status],[51,'SUBMITTED_PLAN_ONLY']);
  assert.deepEqual(finalFile('step04-enterprise-plan.intent.json'),report('step04-enterprise-plan').intent.intent);
  assert.deepEqual(archive.faultReadback,{request:{run,id:'step04-enterprise-apply',seq:52},responsePresent:false,
    ackPresent:false,intentPresent:false,quickIntentPresent:false,nextRequestPresent:false});
  assert.equal(archive.main.operatorRequests,1);
  assert.deepEqual(finalFile('stop.json'),{run,reason:'R18_HOST_STOP'});
  for(const leaf of ['ack-52.json','response-52.json','step04-enterprise-apply.intent.json','step04-email-plan.intent.json']){
    assert.ok(!final.files.some(row=>row.name===leaf),leaf);
  }
});

test('the archived PS5.1 polling callback can reenter itself before any plan sample', {skip:process.platform!=='win32'},()=>{
  const script=String.raw`
    $ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    [Console]::OutputEncoding=[Text.Encoding]::UTF8
    foreach($item in @(@('controls.ps1','Wait-R18UiRead'),@('step4-ui.ps1','Wait-R18PlanReadback'))){
      $tokens=$null;$errors=$null
      $content=[IO.File]::ReadAllText((Join-Path 'payload/runner' $item[0]),[Text.Encoding]::UTF8)
      $ast=[Management.Automation.Language.Parser]::ParseInput($content,[ref]$tokens,[ref]$errors)
      if($errors.Count){throw 'PARSE_FAILED'}
      $entry=$item[1]
      $fn=$ast.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $entry},$false)
      $definition=$fn.Extent.Text
      if($entry -ceq 'Wait-R18PlanReadback'){
        # Stop the local reproduction on the second callback entry.
        $needle='$facts=& $Read'
        if(!$definition.Contains($needle)){throw 'CALLBACK_NOT_FOUND'}
        $definition=$definition.Replace($needle,('$script:entries++; if($script:entries -gt 1){throw "REENTRANT_CALLBACK"}; '+$needle))
      }
      . ([scriptblock]::Create($definition))
    }
    function Test-R18TransientUiRead { $false }
    function Set-R18ReadbackFacts {}
    $script:samples=0
    $script:entries=0
    try{Wait-R18PlanReadback {$script:samples++;@{ready=$true}} 'R18_BATCH_PLAN_UNVERIFIED'}
    catch{@{failure=$_.Exception.Message;entries=$script:entries;samples=$script:samples}|ConvertTo-Json -Compress}
  `;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {cwd:root,encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{failure:'REENTRANT_CALLBACK',entries:2,samples:0});
});

test('the protection snapshots and shutdown receipts prove unchanged inputs and both task removals',()=>{
  const terminal=main('result.json'), readback=main('administrative-readback.json'), final=main('final-readback.json');
  assert.equal(terminal.protectionUnchanged,true);
  assert.equal(digest('state/main/guest-before.json'),digest('state/main/guest-after.json'));
  assert.equal(digest('state/main/before.json'),digest('state/main/after.json'));
  assert.deepEqual(main('guest-before.json').flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  assert.deepEqual(readback.candidateProcesses,[]);
  assert.deepEqual([archive.protection.snapshotMs,archive.protection.guestSnapshotBytes],[35324,5255877]);
  assert.deepEqual(archive.workspaceRecovery,readback.workspaceRecovery.value);
  for(const phase of archive.workspaceRecovery){
    assert.equal(phase.outcome,'passed');
    assert.ok(Number.isInteger(phase.elapsedMs)&&phase.elapsedMs>=0);
  }
  assert.deepEqual(final.tasks,[{task,remaining:false},{task:networkTask,remaining:false}]);
  assert.equal(main('cleanup.json').xmlSha256,digest('state/main/task.xml'));
  assert.equal(net('cleanup.json').xmlSha256,digest('state/network/task.xml'));
  assert.deepEqual([main('cleanup.json').remaining,net('cleanup.json').remaining,main('cleanup.json').forceUsed,net('cleanup.json').forceUsed],
    [false,false,false,false]);
  assert.ok(terminal.closes.length>0);
  for(const close of terminal.closes){
    assert.deepEqual([close.status,close.closeCalls,close.forceUsed,close.remainingChecked,close.remaining],['CLOSED',1,false,true,[]]);
    assert.deepEqual([close.exitProof.source,close.exitProof.checked,close.exitProof.exited],['GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',true,true]);
    assert.ok(Date.parse(close.exitProof.startedUtc)<=Date.parse(close.exitProof.exitUtc));
  }
  assert.equal(final.nextRequestPresent,false);
  for(const {name,bytes:count,sha256} of final.files){
    const raw=bytes('state/main/final-readback-files/'+name);
    assert.deepEqual([raw.length,hash(raw)],[count,sha256]);
  }
});
