param([string]$FixtureDir,[string]$RunnerDir,[string]$Mode,[int]$ForeignProcessId=0)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
Add-Type -Path (Join-Path $RunnerDir 'native-dialog.cs')
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class R434DialogProbe {
  delegate bool Callback(IntPtr h, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Callback callback, IntPtr data);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder text, int count);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int count);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h,uint message,IntPtr wParam,StringBuilder text,uint flags,uint timeout,out UIntPtr result);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool EnableWindow(IntPtr h, bool enabled);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint flag);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint message,IntPtr wParam,IntPtr lParam);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint processId);
  public static uint Pid(IntPtr h) { uint processId; GetWindowThreadProcessId(h,out processId);return processId; }
  public static string Class(IntPtr h) { var text=new StringBuilder(256);GetClassName(h,text,text.Capacity);return text.ToString(); }
  public static string Caption(IntPtr h) { var text=new StringBuilder(512);GetWindowText(h,text,text.Capacity);return text.ToString(); }
  public static string MessageText(IntPtr h) { var text=new StringBuilder(512);UIntPtr result;
    SendMessageTimeout(h,0x000D,new IntPtr(text.Capacity),text,0x23,500,out result);return text.ToString(); }
  public static IntPtr[] Children(IntPtr h) { var result=new List<IntPtr>();
    EnumChildWindows(h,delegate(IntPtr child, IntPtr data){result.Add(child);return true;},IntPtr.Zero);return result.ToArray(); }
  public static bool DismissFixture(IntPtr h,IntPtr owner,int pid) {
    return Class(h)=="#32770" && Pid(h)==pid && GetWindow(h,4)==owner && PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero);
  }
}
'@
$RunDir=$FixtureDir
$config=@{steps=@([pscustomobject]@{id='step06-confirm-publication'},[pscustomobject]@{id='step07-v2-confirm-publication'})}
$stepProgress=@{phase='release-entry';readbackFacts=@{}}
$owner=[IO.File]::ReadAllText((Join-Path $FixtureDir 'owner.json'))|ConvertFrom-Json
$scope=[pscustomobject]@{workspaceId='12345678-1234-4567-8000-123456789abc';
 product=[pscustomobject]@{mainPid=$owner.pid;handle=$owner.mainHandle;startedUtc='local-fixture'}}
if($Mode -ceq 'wrong-pid'){$scope.product.mainPid=$ForeignProcessId}
$life=@{active=$true;anchor=@{mainPid=$scope.product.mainPid;handle=$scope.product.handle;startedUtc='local-fixture'}}
foreach($leaf in 'review-ui.ps1','create-dialog.ps1','preview-ui.ps1','fault.ps1'){
 $ast=[scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunnerDir $leaf),[Text.Encoding]::UTF8)).Ast
 foreach($definition in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
  . ([scriptblock]::Create($definition.Extent.Text))
 }
}
function Get-R18Scope {$scope}
function Get-R18Main {[Windows.Automation.AutomationElement]::FromHandle([intptr]$owner.mainHandle)}

$timer=[Diagnostics.Stopwatch]::StartNew()
do{
 $dialogs=@([R18Ui.Native]::FindOwnedMessageDialogs([int]$owner.pid,[intptr]$owner.dialogOwner))
 if($dialogs.Count){break}
 Start-Sleep -Milliseconds 70
}while($timer.ElapsedMilliseconds -lt 8000)
if($dialogs.Count -ne 1){throw ('FIXTURE_DIALOG_COUNT_'+$dialogs.Count)}
$handle=$dialogs[0]
$window=[Windows.Automation.AutomationElement]::FromHandle($handle)
$nodes=@($window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
$uia=@(foreach($node in $nodes){
 $p=$node.Current
 if(!$p.IsPassword){[ordered]@{type=$p.ControlType.ProgrammaticName;name=$p.Name;class=$p.ClassName;id=$p.AutomationId;
  handle=$p.NativeWindowHandle;pid=$p.ProcessId;enabled=$p.IsEnabled;offscreen=$p.IsOffscreen}}
})
$children=@(foreach($child in [R434DialogProbe]::Children($handle)){
 [ordered]@{handle=$child.ToInt64();parent=[R434DialogProbe]::GetParent($child).ToInt64();
  id=[R434DialogProbe]::GetDlgCtrlID($child);class=[R434DialogProbe]::Class($child);pid=[R434DialogProbe]::Pid($child);
  getWindowText=[R434DialogProbe]::Caption($child);messageText=[R434DialogProbe]::MessageText($child);
  visible=[R434DialogProbe]::IsWindowVisible($child);enabled=[R434DialogProbe]::IsWindowEnabled($child)}
})
$facts=[ordered]@{dialog=$handle.ToInt64();owner=[R434DialogProbe]::GetWindow($handle,4).ToInt64();
 pid=[R434DialogProbe]::Pid($handle);class=[R434DialogProbe]::Class($handle);
 visible=[R434DialogProbe]::IsWindowVisible($handle);enabled=[R434DialogProbe]::IsWindowEnabled($handle);
 ownerEnabled=[R434DialogProbe]::IsWindowEnabled([intptr]$owner.dialogOwner);
 uia=$uia;children=$children}

$action=if($Mode -ceq 'v2'){'step07-v2-confirm-publication'}else{'step06-confirm-publication'}
$parent=if($Mode -ceq 'v2'){'step07-v2-publish'}else{'step06-publish'}
$null=Save-R18Intent $parent '发布当前计划' $scope.workspaceId
$record=$null;$fault=$null;$dismiss=$null
$selected=@(Get-R18PublishConfirmation $scope.product).Count
if($Mode -ceq 'drift'){
 $confirmPane=@($uia|Where-Object id -CEQ 'CommandButton_1')
 if($confirmPane.Count -ne 1 -or $confirmPane[0].handle -le 0){throw 'FIXTURE_DRIFT_TARGET'}
 $nativeButton=[intptr]$confirmPane[0].handle
 $save=(Get-Item Function:Save-R18Intent).ScriptBlock
 function Save-R18Intent($ActionId,$Control,$WorkspaceId){
  $saved=& $save $ActionId $Control $WorkspaceId
  [void][R434DialogProbe]::EnableWindow($nativeButton,$false)
  if([R434DialogProbe]::IsWindowEnabled($nativeButton)){throw 'FIXTURE_DRIFT_NOT_SET'}
  $saved
 }
}
try{
 if($Mode -ceq 'dismiss'){$dismiss=Close-R18PendingPublicationDialog $life.anchor}
 else{$record=Confirm-R18PublishDialog $action $parent}
}catch{$fault=$_.Exception.Message}
$stillOpen=@([R18Ui.Native]::FindOwnedMessageDialogs([int]$owner.pid,[intptr]$owner.dialogOwner)) -contains $handle
if($stillOpen -and (!$record -and (!$dismiss))){
 if(![R434DialogProbe]::DismissFixture($handle,[intptr]$owner.dialogOwner,[int]$owner.pid)){throw 'FIXTURE_DISMISS_FAILED'}
}
[ordered]@{facts=$facts;selected=$selected;record=$record;fault=$fault;dismiss=$dismiss;
 stillOpen=$stillOpen;intent=(Test-Path -LiteralPath (Join-Path $RunDir ($action+'.intent.json')))} | ConvertTo-Json -Depth 12 -Compress
