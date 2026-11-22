import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const runner=new URL('../../artifacts/WB-08/r4-round18-20261123-21/payload/runner/',import.meta.url);
const read=name=>readFileSync(new URL(name,runner),'utf8');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const guardFunctions=`
  $scriptFile=${quote(fileURLToPath(new URL('review-ui.ps1',runner)))}
  $ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($scriptFile,[Text.Encoding]::UTF8),[ref]$null,[ref]$null)
  foreach($fn in $ast.FindAll({param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and
      $node.Name -cin 'Get-R18ActionPattern','Get-R18ActionState','Invoke-R18Button','Save-R18Intent'
  },$false)){. ([scriptblock]::Create($fn.Extent.Text))}
  function Save-R18GuardEvidence { 'diagnostic.json' }
  function Assert-R18ActiveCase { @{workspaceId='d797488a-3ac1-46b9-adf4-5930c28a8883';product=@{mainPid=$productPid;handle=$productHandle}} }
  function Get-R18VisibilitySnapshot($control,$main){
    $data=$control.Current
    @{available=$true;intersectsMeasuredClip=(!$data.IsOffscreen);main=@{processId=$productPid;handle=$productHandle};
      target=@{runtimeId=@{status='available';value=$control.GetRuntimeId()};processId=$data.ProcessId;name=$data.Name;enabled=$data.IsEnabled}}
  }
  function Resolve-R18VisibleButton($Pattern,$GetRoot,$FindTarget,[bool]$RequireScrollIntoView){
    $main=& $GetRoot
    $targets=@(& $FindTarget $main $Pattern)
    Check $targets.Count 1
    $snapshot=Get-R18VisibilitySnapshot $targets[0] $main
    @{canInvoke=$snapshot.intersectsMeasuredClip;diagnostic=@{snapshot=$snapshot}}
  }
`;

function runPs(body,timeout=12000){
  const script=`$ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    [Console]::OutputEncoding=[Text.Encoding]::UTF8
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    function Check($Actual,$Expected){if($Actual -cne $Expected){throw "expected $Expected, received $Actual"}}
    ${body}`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout});
  assert.equal(result.status,0,[result.error?.message,result.stdout,result.stderr].filter(Boolean).join('\n'));
  return result.stdout.trim().split(/\r?\n/u).at(-1);
}

test('quick choices opt in to Toggle while the single decision write stays Invoke',()=>{
  const review=read('review-ui.ps1'),step4=read('step4-ui.ps1'),preview=read('preview-ui.ps1');
  assert.match(step4,/\$stage\.id\+'-choose-kind'\) \$areaName -ExpectedPage '03' -ActionPattern Toggle/u);
  assert.match(step4,/\$choice\.status -cnotin @\('INVOKED','ALREADY_SET'\)/u);
  assert.match(step4,/Invoke-R18Button '\^确认并写入这处决定\$' \$ActionId \$areaName -BeforeInvoke/u);
  assert.match(step4,/Set-R18Choice '操作' \$KindOption \$areaName/u);
  assert.match(review,/Get-R18ActionPattern \$control \$ActionPattern[\s\S]*ACTION_PATTERN_UNSUPPORTED[\s\S]*\$event=Save-R18Intent/u);
  assert.match(review,/\$lastReason -ceq 'READY'[\s\S]*ACTION_STATE_CHANGED[\s\S]*\$provider\.Toggle\(\)/u);
  assert.equal([...review.matchAll(/\$provider\.Toggle\(\)/gu)].length,1);
  assert.match(preview,/Get-R18ActionPattern [^\r\n]+ 'Invoke'[\s\S]*Save-R18Intent[\s\S]*\$provider\.Invoke\(\)/u);
  assert.match(read('later-ui.ps1'),/\^案件与工作区[^\r\n]+-ActionPattern Expand[\s\S]*Wait-R18Control '\^打开已有工作区\$'/u);
});

test('durable quick-choice intent blocks a late state change without toggling',
  {skip:process.platform!=='win32'},()=>{
    assert.equal(runPs(`
      ${guardFunctions}
      $productPid=42;$productHandle=84;$RunDir=$env:TEMP
      $main=[pscustomobject]@{Current=@{ProcessId=42;NativeWindowHandle=84}}
      $control=[pscustomobject]@{Current=@{ProcessId=42;IsEnabled=$true;Name='fixture';IsOffscreen=$false}}
      $control|Add-Member ScriptMethod GetRuntimeId { @(42,1) }
      function Get-R18Main { $main }
      $script:toggles=0;$script:intents=0
      $provider=[pscustomobject]@{Current=@{ToggleState='Off'}}
      $provider|Add-Member ScriptMethod Toggle { $script:toggles++ }
      function Get-R18ActionPattern { $provider }
      function Save-R18Intent($ActionId,$Name,$WorkspaceId) {
        $script:intents++
        $provider.Current.ToggleState='On'
        @{actionId=$ActionId;control=$Name;workspaceId=$WorkspaceId}
      }
      $id='r421-local-unit-'+[guid]::NewGuid().ToString('N')
      $result=Invoke-R18Button '^fixture$' $id -ActionPattern Toggle -FindTargets { $control }
      Check $result.status 'BLOCKED'
      Check $result.reason 'ACTION_STATE_CHANGED'
      Check $result.automaticRetryAllowed $false
      Check $script:toggles 0
      Check $script:intents 1
      $provider.Current.ToggleState='Indeterminate'
      $bad=Invoke-R18Button '^fixture$' ($id+'-bad') -ActionPattern Toggle -FindTargets { $control }
      Check $bad.reason 'ACTION_STATE_UNAVAILABLE'
      Check $script:toggles 0
      Check $script:intents 1
      'PASS'
    `),'PASS');
  });

test('real local Chromium UIA exercises B04 decisions and B05-B09 pattern families',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_R421_UIA!=='1',timeout:63000},async(t)=>{
    const electron=(await import('electron')).default;
    const prefix=join(realpathSync(tmpdir()),'wb08-r421-patterns-'),dir=mkdtempSync(prefix);
    const fixture=fileURLToPath(new URL('fixtures/wb08-r4-round18-21-chromium.cjs',import.meta.url));
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[fixture,dir],{env,windowsHide:true,stdio:'ignore'});
    const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
    exited.catch(()=>{});
    const signal=()=>writeFileSync(join(dir,'done'),'');
    try{
      const ownerPath=join(dir,'owner.json'),deadline=Date.now()+7000;
      while(!existsSync(ownerPath)&&child.exitCode===null&&Date.now()<deadline)await delay(50);
      const owner=JSON.parse(readFileSync(ownerPath,'utf8'));
      assert.equal(owner.processId,child.pid);
      assert.ok(Number.isSafeInteger(owner.handle)&&owner.handle>0);
      const output=runPs(`
        $RunDir=${quote(dir)}
        $productPid=${owner.processId};$productHandle=${owner.handle}
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]${owner.handle})
        Check $root.Current.ProcessId ${owner.processId}
        function Get-R18Main {return ,$root}
        ${guardFunctions}
        function Find($name,$type) {
          $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$name)
          $timer=[Diagnostics.Stopwatch]::StartNew()
          do {
            $rows=@($root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
              !$type -or $_.Current.ControlType.ProgrammaticName -ceq ('ControlType.'+$type)
            })
            if($rows.Count -eq 1){return ,$rows[0]}
            Start-Sleep -Milliseconds 75
          } while($timer.ElapsedMilliseconds -lt 2500)
          throw "fixture control unavailable: $name ($type, $($rows.Count))"
        }
        $targets={param($Main,$Pattern) Find ($Pattern.TrimStart('^').TrimEnd('$')) Button}
        function Has($element,$id){
          $p=$null
          $element.TryGetCurrentPattern($id,[ref]$p)
        }
        $invoke=[Windows.Automation.InvokePattern]::Pattern
        $toggle=[Windows.Automation.TogglePattern]::Pattern
        $expand=[Windows.Automation.ExpandCollapsePattern]::Pattern
        $select=[Windows.Automation.SelectionItemPattern]::Pattern
        $value=[Windows.Automation.ValuePattern]::Pattern
        $readback={param($name) $null=Find ('本次选择：'+$name+'；点击下方按钮后保存。') 'Text'}
        function WaitState($element,$id,$property,$expected){
          $timer=[Diagnostics.Stopwatch]::StartNew()
          do {
            $observed=$element.GetCurrentPattern($id).Current.$property
            if($observed.ToString() -ceq $expected){return}
            Start-Sleep -Milliseconds 75
          } while($timer.ElapsedMilliseconds -lt 2500)
          throw "expected $property $expected, observed $observed"
        }
        $button=Find '确认建议替换' Button
        'confirm-ready'
        Check (Has $button $invoke) $false
        Check (Has $button $toggle) $true
        Check $button.GetCurrentPattern($toggle).Current.ToggleState.ToString() 'Off'
        $refused=Invoke-R18Button '^确认建议替换$' 'wrong-pattern' -FindTargets $targets
        'unsupported-checked'
        Check $refused.reason 'ACTION_PATTERN_UNSUPPORTED'
        Check ([IO.File]::Exists((Join-Path $RunDir 'wrong-pattern.intent.json'))) $false
        $result=Invoke-R18Button '^确认建议替换$' 'confirm-choice' -ActionPattern Toggle -FindTargets $targets
        'confirm-toggled'
        Check $result.status 'INVOKED'
        & $readback '确认建议替换'
        Check (Find '确认建议替换' Button).GetCurrentPattern($toggle).Current.ToggleState.ToString() 'On'
        $same=Invoke-R18Button '^确认建议替换$' 'already-chosen' -ActionPattern Toggle -FindTargets $targets
        Check $same.status 'ALREADY_SET'
        Check ([IO.File]::Exists((Join-Path $RunDir 'already-chosen.intent.json'))) $false
        Check (Invoke-R18Button '^确认并写入这处决定$' 'confirm-write' -FindTargets $targets).status 'INVOKED'
        'confirm-written'
        $summary=Find '指定代称或撤销已有决定' Button
        WaitState $summary $expand ExpandCollapseState Collapsed
        $summary.GetCurrentPattern($expand).Expand()
        WaitState $summary $expand ExpandCollapseState Expanded
        $writeIndex=0
        foreach($kind in @('指定代称','撤销当前决定')){
          $combo=Find '操作' ComboBox
          WaitState $combo $expand ExpandCollapseState Collapsed
          $combo.GetCurrentPattern($expand).Expand()
          (Find $kind '').GetCurrentPattern($select).Select()
          $choice=Find '操作' ComboBox
          WaitState $choice $value Value $kind
          & $readback $kind
          Check (Invoke-R18Button '^确认并写入这处决定$' ('advanced-write-'+$writeIndex) -FindTargets $targets).status 'INVOKED'
          'dropdown-written'
          $writeIndex++
        }
        $button=Find '保留原文' Button
        'keep-ready'
        Check (Has $button $invoke) $false
        Check (Has $button $toggle) $true
        Check (Invoke-R18Button '^保留原文$' 'keep-choice' -ActionPattern Toggle -FindTargets $targets).status 'INVOKED'
        'keep-toggled'
        & $readback '保留原文'
        Check (Invoke-R18Button '^确认并写入这处决定$' 'keep-write' -FindTargets $targets).status 'INVOKED'
        'keep-written'
        $retry=try{Invoke-R18Button '^确认并写入这处决定$' 'keep-write'}catch{$_.Exception.Message}
        Check $retry 'R18_ACTION_INTENT_EXISTS'
        Check @(Get-ChildItem -LiteralPath $RunDir -Filter '*.intent.json').Count 6
        foreach($name in @('机构名称','确认版本风险')){
          $box=Find $name CheckBox
          Check (Has $box $toggle) $true
          $box.GetCurrentPattern($toggle).Toggle()
          Check (Find $name CheckBox).GetCurrentPattern($toggle).Current.ToggleState.ToString() 'On'
        }
        foreach($name in @('查看第 1 页安全图片','撤销这一条','版本与发布','确认发布')){
          Check (Has (Find $name Button) $invoke) $true
        }
        Check (Has (Find '导出材料' Hyperlink) $invoke) $true
        Check (Has (Find '操作人标识' Edit) $value) $true
        'PASS'
      `,44000);
      assert.equal(output,'PASS');
      signal();
      assert.equal(await exited,0);
      assert.deepEqual(JSON.parse(readFileSync(join(dir,'result.json'),'utf8')),{
        confirm:1,keep:1,writes:['确认建议替换','指定代称','撤销当前决定','保留原文'],
      });
      t.diagnostic(`Chromium ${owner.chromium}; quick Toggle and single decision writes verified`);
    }finally{
      if(child.exitCode===null&&child.pid){
        signal();
        await exited.catch(()=>{});
      }
      const resolved=realpathSync(dir);
      assert(resolved===dir&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
      rmSync(resolved,{recursive:true,force:true});
    }
  });
