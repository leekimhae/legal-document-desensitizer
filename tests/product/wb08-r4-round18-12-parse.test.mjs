import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const path=new URL('../../artifacts/WB-08/r4-round18-20261122-12/src/parse-ui.ps1',import.meta.url);
const source=fileURLToPath(path).replaceAll("'","''");
const windowsOnly={skip:process.platform!=='win32'};
function runPs(body){
  const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    . ([scriptblock]::Create([IO.File]::ReadAllText('${source}',[Text.Encoding]::UTF8)))
    function Check($value,$expected){if($value -cne $expected){throw "unexpected: $value / $expected"}}
    function Row($name,$type='Text',$offscreen=$false,$enabled=$true,$element=$null,$focused=$false){
      [pscustomobject]@{name=$name;type=$type;offscreen=$offscreen;enabled=$enabled;element=$element;focused=$focused}
    }
    ${body}
    'PASS'
  `;
  return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
}
function verify(body){assert.match(runPs(body),/PASS/u);}

test('running paragraphs, split status and the exact enabled stop button can prove live activity, even offscreen',windowsOnly,()=>verify(`
    $views=@(
      @{elements=@((Row '正在批量解析；切换页面后任务仍会继续。 已处理 1/6 份' 'Group' $true))},
      @{elements=@((Row '正在批量解析'),(Row '；切换页面后任务仍会继续。'),(Row '已处理 0/6 份'))},
      @{elements=@((Row '正在批量'),(Row '解析'),(Row '停止本批解析' 'Button' $true))}
    )
    foreach($view in $views){Check (Measure-R18ParseSignals $view).active $true}
    Check (Measure-R18ParseSignals $views[0]).runningOffscreen 1
    Check (Measure-R18ParseSignals $views[2]).cancelEnabledOffscreen 1
    $reject=@(
      @{elements=@((Row '停止本批解析' 'Button' $true $false))},
      @{elements=@((Row '停止本批解析' 'Text'),(Row '正在批量解析文件.txt' 'ListItem'))},
      @{elements=@((Row '正在批量解析 非状态文件.txt'),(Row '正在批量解析；非状态文件.txt' 'Group'))},
      @{elements=@((Row '停止本批解析' 'Button'),(Row '正在停止并回收运行中的任务，请稍候。' 'Text' $true))},
      @{elements=@((Row '停止本批解析' 'Button'),(Row '本批解析已结束，请查看每份结果。'))},
      @{elements=@((Row '停止本批解析' 'Button'),(Row '停止本批解析' 'Button' $true))}
    )
    foreach($view in $reject){Check (Measure-R18ParseSignals $view).active $false}
`));

test('offscreen status is retained and offscreen navigation, foreign and password nodes stay excluded',windowsOnly,()=>verify(`
    function Item($name,$kind,$offscreen,$processId=78){
      @{Current=@{IsPassword=$false;ProcessId=$processId;IsOffscreen=$offscreen;Name=$name;
        ControlType=@{ProgrammaticName='ControlType.'+$kind};IsEnabled=$true;HasKeyboardFocus=$false}}
    }
    $secret=[pscustomobject]@{IsPassword=$true}
    $secret | Add-Member ScriptProperty Name {throw 'raw password was read'}
    $root=[pscustomobject]@{items=@(
      (Item '停止本批解析' 'Button' $true),(Item '正在批量解析' 'Group' $true),(Item '解析全部待处理（6）' 'Button' $true),
      (Item '添加材料' 'Hyperlink' $true),(Item '停止本批解析' 'Button' $false 79),@{Current=$secret})}
    $root | Add-Member ScriptMethod FindAll {$this.items}
    $life=@{pin=@{};anchor=@{handle=17;mainPid=78}}
    function Get-P3LiveGui($config,$pin,$handle,$sid,$api){Check $handle 17;$root}
    $view=Read-R18ParseView
    Check $view.elements.Count 3
    Check ((Measure-R18ParseSignals $view).cancelEnabledOffscreen) 1
    Check ((Measure-R18ParseSignals $view).runningOffscreen) 1
    Check ([bool](Get-R18ParseAction $view 'Button' '^解析全部待处理')) $false
    Check ([bool](Get-R18ParseAction $view 'Button' '^解析全部待处理' -AllowOffscreen)) $true
`));

test('live timeout exports only enumerated counters and flags, without case, path or control data',windowsOnly,()=>verify(`
    $clockState=@{now=0};$progress=@{phase='live-signal'}
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883'
    function Read-R18ParseView{[pscustomobject]@{elements=@(
      (Row "工作区编号：$id"),(Row '批量解析案件材料'),(Row '机密案名 C:\\private\\sample.txt'),
      (Row '停止本批解析' 'Button' $true $false),(Row '解析全部待处理（6）' 'Button' $false $false))}}
    function Get-R18StepFault($record,$stage){@{stage=$stage;exceptionType=$record.Exception.GetType().FullName;hresult=$record.Exception.HResult}}
    $fault=$null
    try{Wait-R18ParseLiveSignal $id $progress -BudgetMs 325 -Clock {$clockState.now} -Pause {param($ms) $clockState.now+=$ms}}
    catch{$fault=Get-R18ParseStepFault $_ 'parse' $progress}
    Check $fault.code 'R18_PARSE_LIVE_SIGNAL_FAILED'
    $diag=$fault.liveSignalDiagnostics
    Check $diag.samples 3;Check $diag.timedOut $true;Check $diag.workspaceSeen $true;Check $diag.page02Seen $true
    Check $diag.cancelDisabled 1;Check $diag.parseDisabled 1
    if(($fault|ConvertTo-Json -Depth 6) -match '机密案名|private|sample\.txt|d797488a|停止本批解析'){throw 'case data in diagnostics'}
`));

test('position and reacquisition occur before the durable intent, followed by exactly one Invoke attempt',windowsOnly,()=>verify(`
    $history=[Collections.Generic.List[string]]::new();$progress=@{}
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883';$state=@{focused=$false}
    function Read-R18ParseView {
      [pscustomobject]@{elements=@((Row "工作区编号：$id"),(Row '批量解析案件材料'),
        (Row '解析全部待处理（6）' 'Button' (!$state.focused) $true $(if($state.focused){'fresh'}else{'stale'}) $state.focused))}
    }
    function Set-R18ParseButtonPosition($button){Check $button 'stale';$history.Add('position');$state.focused=$true}
    function Get-R18ParseInvokePattern($button){Check $button 'fresh';$history.Add('bind-pattern');'pattern'}
    function Invoke-R18ParsePattern($pattern){Check $pattern 'pattern';$history.Add('invoke');throw 'fault after invocation attempt'}
    function Save-StepEvidence($name,$value){Check $value.intendedActivations 1;$history.Add($name)}
    $caught=$false
    try{Invoke-R18ParseActivation $id @('1','2','3','4','5','6') $progress}catch{$caught=$true}
    Check $caught $true;Check $progress.phase 'invoke'
    Check ($history -join ',') 'position,bind-pattern,step02-activation-intent.json,invoke'
`));

test('the activation entry completes 02 to 01 to 02 using the offscreen stop button as its only live signal',windowsOnly,()=>verify(`
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883';$progress=@{}
    $state=@{page='02';activated=$false;positioned=$false;calls=@();writes=@{}}
    function Read-R18ParseView {
      $rows=@((Row "工作区编号：$id"),(Row '添加材料' 'Hyperlink' $false $true '01'),
        (Row '自动解析' 'Hyperlink' $false $true '02'))
      if($state.page -ceq '02'){
        $rows+=Row '批量解析案件材料'
        $rows+=Row '解析全部待处理（6）' 'Button' (!$state.positioned) (!$state.activated) 'parse' $state.positioned
        if($state.activated){$rows+=Row '停止本批解析' 'Button' $true}
      }else{$rows+=Row '导入案件材料'}
      [pscustomobject]@{utc=[DateTime]::UtcNow.ToString('o');elements=$rows}
    }
    function Set-R18ParseButtonPosition($button){Check $button 'parse';$state.positioned=$true}
    function Get-R18ParseInvokePattern($button){Check $button 'parse';'bound-pattern'}
    function Invoke-R18ParsePattern($pattern){Check $pattern 'bound-pattern';$state.activated=$true;$state.calls+=@('parse')}
    function Save-StepEvidence($name,$record){$state.writes.Add($name,$record)}
    function Invoke-StepElement($element){$state.page=$element;$state.calls+=@($element)}
    $nav=Invoke-R18ParseActivation $id @('1','2','3','4','5','6') $progress
    Check $nav.status 'RETURNED_TO_02';Check $nav.workspaceId $id
    Check ($state.calls -join ',') 'parse,01,02';Check $state.writes.Count 2
    Check $progress.liveSignalDiagnostics.cancelEnabledOffscreen 1
`));

test('local Chromium UIA positions a clipped HTML button and proves activity after one Invoke',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_NATIVE_PICKER_TEST!=='1',timeout:30000},async(t)=>{
    const electron=(await import('electron')).default;
    const temp=realpathSync(tmpdir());
    const prefix=join(temp,'wb08-chromium-');
    const dir=mkdtempSync(prefix);
    const fixture=fileURLToPath(new URL('fixtures/wb08-r4-round18-12-chromium.cjs',import.meta.url));
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[fixture,dir],{env,windowsHide:true,stdio:['ignore','ignore','ignore']});
    const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
    exited.catch(()=>{});
    try{
      const ownerPath=join(dir,'owner.json'),expires=Date.now()+7000;
      while(!existsSync(ownerPath)&&child.exitCode===null&&Date.now()<expires){await new Promise(r=>setTimeout(r,50));}
      const owner=JSON.parse(readFileSync(ownerPath,'utf8'));
      assert.equal(owner.processId,child.pid);
      const output=runPs(`
        $id='d797488a-3ac1-46b9-adf4-5930c28a8883';$life=@{anchor=@{handle=${owner.handle};mainPid=${owner.processId}}}
        function Get-P3LiveGui($config,$pin,$handle,$sid,$api){
          $main=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$handle)
          Check $main.Current.ProcessId $life.anchor.mainPid
          return ,$main
        }
        $pattern='^解析全部待处理[（(]6[）)]$'
        $original=Wait-R18ParseRead -BudgetMs 4500 -Read {
          Get-R18ParseAction (Read-R18ParseView) 'Button' $pattern -AllowOffscreen
        }
        Check $original.Current.IsOffscreen $true
        Set-R18ParseButtonPosition $original
        $target=Wait-R18ParseRead -BudgetMs 4000 -Read {
          Get-R18ParseAction (Read-R18ParseView) 'Button' $pattern -RequireFocus
        }
        Invoke-R18ParsePattern (Get-R18ParseInvokePattern $target)
        $progress=@{}
        $null=Wait-R18ParseLiveSignal $id $progress -BudgetMs 4000
        $progress.liveSignalDiagnostics|ConvertTo-Json -Compress
      `);
      const diagnostics=JSON.parse(output.split(/\r?\n/u).find(line=>line.startsWith('{')));
      assert.equal(diagnostics.active,true);
      assert.equal(diagnostics.runningOffscreen>0,true);
      assert.equal(diagnostics.cancelEnabledVisible+diagnostics.cancelEnabledOffscreen,1);
      t.diagnostic(JSON.stringify(diagnostics));
      writeFileSync(join(dir,'done'),'');
      assert.equal(await exited,0);
      assert.deepEqual(JSON.parse(readFileSync(join(dir,'result.json'),'utf8')),{count:1});
    }finally{
      if(child.exitCode===null&&child.pid){writeFileSync(join(dir,'done'),'');await exited.catch(()=>{});}
      const resolved=realpathSync(dir);
      assert(resolved===dir&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
      rmSync(resolved,{recursive:true,force:true});
    }
  });
