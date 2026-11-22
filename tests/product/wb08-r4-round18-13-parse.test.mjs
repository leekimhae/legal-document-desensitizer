import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const path=new URL('../../artifacts/WB-08/r4-round18-20261122-13/src/parse-ui.ps1',import.meta.url);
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
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:25000});
  if(result.error) throw result.error;
  assert.equal(result.status,0,result.stderr);
  return result.stdout;
}
function verify(body){assert.match(runPs(body),/PASS/u);}

test('the pinned tree retains only recognized offscreen headings, workspace and links',windowsOnly,()=>verify(`
    function Item($name,$type,$processId=78){
      [pscustomobject]@{Current=[pscustomobject]@{Name=$name;ProcessId=$processId;IsPassword=$false;
        ControlType=[pscustomobject]@{ProgrammaticName='ControlType.'+$type};
        IsOffscreen=$true;IsEnabled=$true;HasKeyboardFocus=$false}}
    }
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883'
    $rows=@(
      (Item '导入案件材料' 'Text'), (Item '批量解析案件材料' 'Text'),
      (Item ('工作区编号：'+$id) 'Text'),
      (Item '添加材料 添加待处理的案件文件' 'Hyperlink'),
      (Item ('自动解析'+[char]10+'点击开始，本机处理') 'Hyperlink'),
      (Item '自动解析' 'Button'), (Item '添加材料' 'Hyperlink' 77), (Item 'CASE_CONTENT' 'Text'))
    $password=Item '自动解析' 'Hyperlink';$password.Current.IsPassword=$true;$rows+=@($password)
    $root=[pscustomobject]@{Items=$rows}
    $root|Add-Member ScriptMethod FindAll { param($scope,$condition) return ,$this.Items }
    $life=@{anchor=@{mainPid=78;handle=17};pin=$null}
    function Get-P3LiveGui($config,$pin,$handle,$sid,$api){Check $handle 17;$root}
    $view=Read-R18ParseView
    Check $view.elements.Count 5
    Check @($view.elements|Where-Object type -ceq 'Hyperlink').Count 2
    Check (Assert-R18ParseView $view $id -AllowOffscreenBinding) $true
  `));

test('position and fresh invoke each clipped link once and preserve one parse activation',windowsOnly,()=>verify(`
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883'
    $state=@{page='02';positioned='';activated=$false;calls=@();positions=@();writes=@{}}
    function Read-R18ParseView {
      $rows=@(Row ('工作区编号：'+$id) 'Text' $true)
      $name=if($state.page -ceq '01'){'导入案件材料'}else{'批量解析案件材料'}
      $rows+=@(Row $name 'Text' $true)
      if($state.page -ceq '01'){
        $rows+=@(Row '工作区正在处理另一项操作，请稍后重试。（BUSY）')
        $rows+=@(Row '正在选择或校验材料，请稍候；选择窗口可以取消。')
      }
      if($state.page -ceq '02' -and $state.activated){$rows+=@(Row '停止本批解析' 'Button' $true)}
      $action=if(!$state.activated){'parse'}elseif($state.page -ceq '01'){'to02'}else{'to01'}
      $label=switch($action){'parse'{'解析全部待处理（6）'}'to01'{'添加材料 添加待处理的案件文件'}'to02'{'自动解析 点击开始，本机处理'}}
      $type=if($action -ceq 'parse'){'Button'}else{'Hyperlink'}
      $isFocused=$state.positioned -ceq $action
      $element=if($isFocused){'fresh-'+$action}else{'initial-'+$action}
      $rows+=@(Row $label $type (!$isFocused) $true $element $isFocused)
      [pscustomobject]@{elements=$rows;utc='2026-11-22T00:00:00Z'}
    }
    function Set-R18ParseActionPosition($element){
      if($element -cnotmatch '^initial-(parse|to01|to02)$'){throw 'stale positioning state'}
      $state.positioned=$Matches[1];$state.positions+=@($Matches[1])
    }
    function Get-R18ParseInvokePattern($element){
      Check $element ('fresh-'+$state.positioned)
      $state.positioned
    }
    function Invoke-R18ParsePattern($action){
      $state.calls+=@($action)
      $state.positioned=''
      switch($action){'parse'{$state.activated=$true};'to01'{$state.page='01'};'to02'{$state.page='02'}}
    }
    function Invoke-StepElement($element){throw 'unpositioned legacy invocation'}
    function Save-StepEvidence($name,$record){$state.writes.Add($name,$record)}
    $progress=@{}
    $result=Invoke-R18ParseActivation $id @('synthetic') $progress
    Check $result.status 'RETURNED_TO_02'
    Check $result.workspaceId $id
    Check ($state.calls -join ',') 'parse,to01,to02'
    Check ($state.positions -join ',') 'parse,to01,to02'
    Check $state.writes['step02-activation-intent.json'].intendedActivations 1
    Check $state.writes.Count 2
  `));

test('wait-01 and wait-02 fault diagnostics allow only counters and flags',windowsOnly,()=>verify(`
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883'
    function Read-R18ParseView{[pscustomobject]@{elements=@(
      (Row ('工作区编号：'+$id) 'Text' $true),
      (Row $opposite 'Text' $true),
      (Row 'CASE_CONTENT Q:\\private synthetic file')
    );utc='2026-11-22T00:00:00Z'}}
    function Get-R18StepFault($record,$stage){@{stage=$stage;exceptionType=$record.Exception.GetType().FullName}}
    foreach($page in '01','02'){
      $opposite=if($page -ceq '01'){'批量解析案件材料'}else{'导入案件材料'}
      $tick=@{now=0};$progress=@{phase='wait-'+$page};$fault=$null
      try{Wait-R18ParsePage $id $page $progress -BudgetMs 300 -Clock {$tick.now} -Pause {param($ms)$tick.now+=$ms}}
      catch {Check $_.Exception.Message 'R18_PARSE_WAIT_EXPIRED';$fault=Get-R18ParseStepFault $_ 'parse' $progress}
      Check $fault.code ('R18_PARSE_WAIT_'+$page+'_FAILED')
      $d=$fault.pageWaitDiagnostics
      Check ((@($d.Keys|Sort-Object))-join ',') 'headingOffscreen,headingVisible,otherHeadingCount,samples,timedOut,workspaceSeen'
      Check $d.samples 2
      Check $d.headingVisible 0
      Check $d.headingOffscreen 0
      Check $d.otherHeadingCount 1
      Check $d.workspaceSeen $true
      Check $d.timedOut $true
      if(($fault|ConvertTo-Json -Depth 6) -match 'CASE_CONTENT|private|d797488a|导入案件材料|批量解析案件材料'){throw 'private fields in timeout'}
    }
  `));

test('offscreen workspace drift and real errors still stop navigation',windowsOnly,()=>verify(`
    $id='d797488a-3ac1-46b9-adf4-5930c28a8883'
    $busy=Row '工作区正在处理另一项操作，请稍后重试。（BUSY）'
    $marker=Row ('工作区编号：'+$id) 'Text' $true
    $from01=Row '导入案件材料' 'Text' $true
    Check (Assert-R18ParseView @{elements=@($marker,$from01,$busy)} $id -AllowOffscreenBinding -AllowImportBusy) $true
    foreach($case in @(
      @{rows=@($marker,(Row '工作区编号：fc221a0c-6f94-4f28-aebd-3c60107625cb' 'Text' $true),$from01);code='R18_PARSE_WORKSPACE_CHANGED'},
      @{rows=@($marker,(Row '批量解析案件材料' 'Text' $true),$busy);code='R18_PARSE_PRODUCT_ERROR'},
      @{rows=@($marker,$from01,(Row '硬盘错误（WORKSPACE_IO）'));code='R18_PARSE_PRODUCT_ERROR'}
    )){
      $caught=$null
      try{Assert-R18ParseView @{elements=$case.rows} $id -AllowOffscreenBinding -AllowImportBusy}
      catch{$caught=$_.Exception.Message}
      Check $caught $case.code
    }
    $ambiguous=@{elements=@((Row '自动解析' 'Hyperlink'),(Row '自动解析 点击开始，本机处理' 'Hyperlink' $true))}
    $caught=$null
    try{Get-R18ParseAction $ambiguous 'Hyperlink' '^自动解析' -AllowOffscreen}catch{$caught=$_.Exception.Message}
    Check $caught 'R18_PARSE_ACTION_AMBIGUOUS'
  `));

test('local Chromium UIA completes scrolled 02 to 01 to 02 with exactly one parse click',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_NATIVE_PICKER_TEST!=='1',timeout:33000},async(t)=>{
    const electron=(await import('electron')).default;
    const prefix=join(realpathSync(tmpdir()),'wb08-r413-navigation-');
    const dir=mkdtempSync(prefix);
    const fixture=fileURLToPath(new URL('fixtures/wb08-r4-round18-13-chromium.cjs',import.meta.url));
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[fixture,dir],{env,windowsHide:true,stdio:'ignore'});
    const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
    exited.catch(()=>{});
    try{
      const ownerPath=join(dir,'owner.json'),expires=Date.now()+7000;
      while(!existsSync(ownerPath)&&child.exitCode===null&&Date.now()<expires){
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      const owner=JSON.parse(readFileSync(ownerPath,'utf8'));
      assert.equal(owner.processId,child.pid);
      const output=runPs(`
        $id='d797488a-3ac1-46b9-adf4-5930c28a8883'
        $life=@{anchor=@{handle=${owner.handle};mainPid=${owner.processId}}}
        function Get-P3LiveGui($config,$pin,$handle,$sid,$api){
          $main=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$handle)
          Check $main.Current.ProcessId $life.anchor.mainPid
          return ,$main
        }
        $p01=Get-R18ParsePage '01'
        $p02=Get-R18ParsePage '02'
        $first=Wait-R18ParseRead -BudgetMs 4000 -Read {
          $v=Read-R18ParseView
          if($v.elements.name -ccontains $p02.heading){$v}
        }
        foreach($p in @($p01,$p02)){
          $link=Get-R18ParseAction $first 'Hyperlink' $p.link -AllowOffscreen
          if(!$link){throw 'native nav link missing'}
          Check $link.Current.IsOffscreen $true
        }
        $observed=@{importHeadingOffscreen=$false;returnHeadingOffscreen=$false;returnLinkOffscreen=$false}
        $originalRead=Get-Command Read-R18ParseView | Select-Object -ExpandProperty ScriptBlock
        function Read-R18ParseView{
          $view=& $originalRead
          $names=@($view.elements | Where-Object offscreen | ForEach-Object name)
          if($names -ccontains $p01.heading){
            $observed.importHeadingOffscreen=$true
            if(@($view.elements|Where-Object {$_.offscreen -and $_.type -ceq 'Hyperlink' -and $_.name -cmatch $p02.link}).Count){
              $observed.returnLinkOffscreen=$true
            }
          }
          if($observed.importHeadingOffscreen -and $names -ccontains $p02.heading){$observed.returnHeadingOffscreen=$true}
          $view
        }
        $writes=@{}
        function Save-StepEvidence($name,$receipt){$writes.Add($name,$receipt)}
        $progress=@{}
        try{$nav=Invoke-R18ParseActivation $id @('synthetic') $progress}
        catch{throw ('probe phase '+$progress.phase+' '+($progress.pageWaitDiagnostics|ConvertTo-Json -Compress)+' '+$_.Exception.Message)}
        Check $nav.status 'RETURNED_TO_02'
        Check $nav.workspaceId $id
        Check $writes['step02-activation-intent.json'].intendedActivations 1
        Check $writes.Count 2
        Check $progress.liveSignalDiagnostics.active $true
        Check ($progress.pageWaitDiagnostics.headingOffscreen -gt 0) $true
        $observed|ConvertTo-Json -Compress
      `);
      const observed=JSON.parse(output.split(/\r?\n/u).find(line=>line.startsWith('{')));
      assert.deepEqual(observed,{importHeadingOffscreen:true,returnHeadingOffscreen:true,returnLinkOffscreen:true});
      t.diagnostic(JSON.stringify(observed));
      writeFileSync(join(dir,'done'),'');
      assert.equal(await exited,0);
      assert.deepEqual(JSON.parse(readFileSync(join(dir,'result.json'),'utf8')),{
        counts:{parse:1,import:1,recognize:1},hash:'#recognize',
      });
    }finally{
      if(child.exitCode===null&&child.pid){
        writeFileSync(join(dir,'done'),'');
        await exited.catch(()=>{});
      }
      const resolved=realpathSync(dir);
      assert(resolved===dir&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
      rmSync(resolved,{recursive:true,force:true});
    }
  });
