import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {runR18SingleMaterialStep03} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/single-material-step03.mjs';
import {inspectR18Sources, run} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/prepare-step03.mjs';

const pending = JSON.parse(fs.readFileSync(new URL(
  '../../artifacts/WB-08/r18-step03-single-20261120-04/state/main/received/response-0007.json',
  import.meta.url), 'utf8').replace(/^\uFEFF/u, '')).report;
const parsed = {...pending, specialStatus:'TXT_PARSE_PASS_NO_OCR', status:[]};
const reachedChain = Error('TEST_REACHED_CHAIN');
const preliminary = {
  admission:{status:'READ_ONLY_ADMISSION_PASS'}, start:{status:'SPECIAL_PRODUCT_STARTED'},
  create:{status:'SINGLE_CASE_CREATED', workspace:{workspaceId:pending.workspaceId}},
  import:{stage:'confirmed-once',selected:[{}]}, verifyImport:{status:'PASS'},
  parse:{status:'NOT_EXECUTED',reason:'SPECIAL_STAY02_NO_OCR_NO03',remainedOnPage:'02'},
};
function fixture(observations, overrides = {}) {
  let elapsed = 0;
  const calls = [];
  const result = runR18SingleMaterialStep03({
    async invoke(phase, id) {
      assert.equal(phase, 'basic');
      calls.push(id);
      return id === 'observeParse' ? observations.shift() ?? pending : preliminary[id];
    },
    prepareChain: id => { assert.equal(id, pending.workspaceId); throw reachedChain; },
    observeMs:20, intervalMs:5, clock:()=>elapsed, pause:ms=>{elapsed += ms;},
    ...overrides,
  });
  return {result, calls};
}

test('04 receipt PENDING advances only after a later parse completion', async () => {
  assert.deepEqual([pending.page02,pending.specialStatus,pending.errors],[true,'PENDING',[]]);
  const {result,calls} = fixture([pending, parsed]);
  await assert.rejects(result, error=>error === reachedChain);
  assert.deepEqual(calls,[...Object.keys(preliminary),'observeParse','observeParse']);
});

test('persistent parse PENDING times out without resubmitting or invoking at the deadline', async () => {
  const {result,calls} = fixture([]);
  await assert.rejects(result, /R18_TIMEOUT_OBSERVEPARSE/u);
  assert.deepEqual(calls,[...Object.keys(preliminary),...Array(4).fill('observeParse')]);
});

test('parse accepts only explicit, error-free, on-page observations', async () => {
  for (const report of [
    {...pending,specialStatus:''}, {...pending,specialStatus:'FAILED'}, {...pending, page02:false},
    {...pending,errors:['ERROR']}, {...pending,errors:null}, {...parsed,errors:['ERROR']},
  ]) {
    const {result,calls} = fixture([report,parsed]);
    await assert.rejects(result, /R18_FAILED_OBSERVEPARSE/u);
    assert.deepEqual(calls,[...Object.keys(preliminary),'observeParse']);
  }
});

test('read-only recognition and resolve observations can wait while each action runs once', async () => {
  const scan = 'a'.repeat(64);
  const resolve = 'b'.repeat(64);
  const workspaceId = pending.workspaceId;
  const responses = {
    ...preliminary,
    verifyImport:[{status:'UNKNOWN',errors:[]},preliminary.verifyImport],
    observeParse:[pending,parsed],
    exportSettled:{complete:true,materials:1},
    categories:{status:'POLICY_READ_ON02',policyValidationPassed:true,entered03:false},
    detect:{status:'SUBMITTED_ON02_ONCE',entered03:false},
    recognize:[{status:'PENDING',view:{errors:[]}},{status:'RECEIPT_OBSERVED'}],
    capture:{complete:true},
    review:{status:'GROUP_PREPARATION_VIEW_ONLY'},
    group:{status:'SUBMITTED_REQUIRES_RESOLVE_AUDIT',submitted:true},
    resolve:[{status:'RESOLVE_PENDING'},{status:'RESOLVE_OBSERVED_REQUIRES_AUDIT',scanSha256:scan,resolveSha256:resolve}],
    snapshot:{status:'READ_REVIEW_DATA_REFRESH_SUBMITTED',scanContainerSha256:scan,resolveContainerSha256:resolve},
  };
  let clock = 0;
  const calls = [];
  const proofs = [];
  const result = await runR18SingleMaterialStep03({
    invoke(_phase,id) {
      calls.push(id);
      const response=responses[id];
      return Array.isArray(response) ? response.shift() : response;
    },
    prepareChain:id=>assert.equal(id,workspaceId),
    readEvidence:()=>null,
    stageProof(name,data) {
      proofs.push(name);
      return {name,sha256:createHash('sha256').update(data).digest('hex')};
    },
    clock:()=>clock,pause:ms=>{clock+=ms;},
    audit:{
      scan:()=>({run,status:'CURRENT_SCAN_VALID',valid:true,workspaceId,sourceBindings:[{}],scanContainerSha256:scan}),
      resolve:()=>({run,status:'CURRENT_RESOLVE_VALID',workspaceId,scanSha256:scan,resolveSha256:resolve}),
      snapshot:()=>({step3Pass:true,workspaceId,completion:{valid:true,resolveContainerSha256:resolve}}),
    },
  });
  assert.deepEqual(calls,['admission','start','create','import','verifyImport','verifyImport','parse',
    'observeParse','observeParse','exportSettled','categories','detect','recognize','recognize',
    'capture','review','group','resolve','resolve','capture','snapshot','capture']);
  assert.deepEqual(proofs,['step03-current-scan-valid.json','step03-resolve-valid.json']);
  assert.deepEqual([result.step3Pass,result.fullR4Allowed,result.ocrAllowed],[true,false,false]);
});

function psFunctions(source, names, body) {
  const script=`
    $ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    [Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
    [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
    $inputData=[Console]::In.ReadToEnd()|ConvertFrom-Json
    $tree=[Management.Automation.Language.Parser]::ParseInput($inputData.source,[ref]$null,[ref]$null)
    foreach($name in $inputData.names){
      $entries=@($tree.FindAll({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true))
      if($entries.Count -ne 1){throw 'POLL_FUNCTION_MISSING'}
      . ([scriptblock]::Create($entries[0].Extent.Text))
    }
    ${body}
  `;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {input:JSON.stringify({source,names,pending,parsed}),encoding:'utf8',timeout:10000,windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout);
}

test('PS5.1 mailbox retains the command position only for authorized waiting states', () => {
  const source = fs.readFileSync(new URL('../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/runner.ps1',import.meta.url),'utf8');
  const result=psFunctions(source,['Test-R18ParseObservation','Test-R18PollPending'],`
    @(
      Test-R18PollPending observeParse $inputData.pending
      Test-R18PollPending observeParse $inputData.parsed
      Test-R18PollPending observeParse @{page02=$false;specialStatus='PENDING';errors=@()}
      Test-R18PollPending observeParse @{page02=$true;specialStatus='PENDING';errors=@('ERROR')}
      Test-R18PollPending verifyImport @{status='UNKNOWN';errors=@()}
      Test-R18PollPending recognize @{status='PENDING';view=@{errors=@()}}
      Test-R18PollPending recognize @{status='PENDING';view=@{errors=@('ERROR')}}
      Test-R18PollPending resolve @{status='RESOLVE_PENDING'}
      Test-R18PollPending detect @{status='SUBMISSION_UNKNOWN'}
    )|ConvertTo-Json -Compress
  `);
  assert.deepEqual(result,[true,false,false,false,true,true,false,true,false]);
});

test('PS5.1 waits for an enabled Step 02/03 button and idle view without acting',()=>{
  const {chain} = inspectR18Sources();
  const source=['review-ui.ps1','step03-assertions.ps1'].map(name=>chain.get(name).bytes.toString('utf8')).join('\n');
  const result=psFunctions(source,['Wait-R18Step03Button','Assert-R18ViewScope','Assert-R18NoViewErrors'],`
    $scope=@{workspaceId='round-05'}
    $disabled=@{type='Button';name='test-button';enabled=$false}
    $enabled=@{type='Button';name='test-button';enabled=$true}
    $busyRow=@{type='Text';name='正在读取本案件的复核状态'}
    $script:samples=0
    function Start-Sleep {}
    function Get-R18View {
      $script:samples++
      switch -CaseSensitive ($mode) {
        'hydration' {
          $rows=@(switch ($script:samples) { 1 {$disabled} 2 {$enabled;$busyRow} default {$enabled} })
          return @{workspaceId=$scope.workspaceId;rows=$rows;errors=@()}
        }
        'duplicate' { return @{workspaceId=$scope.workspaceId;rows=@($enabled,$enabled);errors=@()} }
        'error' { return @{workspaceId=$scope.workspaceId;rows=@($disabled);errors=@('CANARY_ERROR')} }
        'identity' { return @{workspaceId='other';rows=@($disabled);errors=@()} }
      }
    }
    $mode='hydration'
    $view=Wait-R18Step03Button $scope 'test-button'
    $result=@([bool]$view.rows[0].enabled,$script:samples)
    foreach($mode in 'duplicate','error','identity') {
      $script:samples=0
      try { $null=Wait-R18Step03Button $scope 'test-button'; throw 'TEST_UNEXPECTED_SUCCESS' }
      catch { $result+=@($_.Exception.Message,$script:samples) }
    }
    $result|ConvertTo-Json -Compress
  `);
  assert.deepEqual(result,[true,3,'R18_STEP03_BUTTON_NOT_UNIQUE',1,
    'R18_STEP03_PRODUCT_ERROR CANARY_ERROR',1,'R18_FLOW_ERROR_WORKSPACE_BINDING',1]);
  for (const name of ['load-policy.ps1','load-review.ps1','refresh-review-only.ps1','capture-review.ps1']) {
    assert.match(chain.get(name).bytes.toString('utf8'),/Wait-R18Step03Button \$scope/u,name);
  }
  assert.match(chain.get('capture-review.ps1').bytes.toString('utf8'),/if \(.*step03-review-refresh-after-resolve\.intent\.json/u);
});
