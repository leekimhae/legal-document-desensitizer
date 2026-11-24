param([string]$Root,[string]$ConfigSha,[string]$TerminalSha,[string]$ProductSha,[long]$Handle,[switch]$DismissVerifiedPrompt)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$run='r4-round18-20261124-33'
$install='C:\PaddleCandidate-09\CaseRedactor-Paddle'
$expectedRoot='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\'+$run
if($Root -cne $expectedRoot){throw 'CLOSE_SCOPE_ROOT'}
$receipt=[ordered]@{run=$run;kind='COOPERATIVE_ADMINISTRATIVE_CLOSE';status='UNKNOWN';closeCalls=0;
 normalCloseRequested=$false;forceUsed=$false;exitProof=$null;remainingChecked=$false;remaining=@();
 modalCandidates=$null;promptMatches=$null;renderedCancelCandidates=$null;ownedWindows=@();cancelMethod=$null;closeError=$null}
$pin=$null
function Read-Bound([string]$Name,[string]$Sha){
 $file=Get-Item -LiteralPath (Join-Path $Root $Name) -Force -ErrorAction Stop
 if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
   (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Sha){throw 'CLOSE_SCOPE_FILE'}
 $file.FullName
}
try{
 $config=[IO.File]::ReadAllText((Read-Bound 'runner-config.json' $ConfigSha),[Text.Encoding]::UTF8)|ConvertFrom-Json
 $terminal=[IO.File]::ReadAllText((Read-Bound 'result.json' $TerminalSha),[Text.Encoding]::UTF8)|ConvertFrom-Json
 $product=[IO.File]::ReadAllText((Read-Bound 'product-bound.json' $ProductSha),[Text.Encoding]::UTF8)|ConvertFrom-Json
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 if($config.run -cne $run -or $config.guestRoot -cne $Root -or $config.install -cne $install -or
    $identity.Name -cne $config.account -or (Get-Process -Id $PID).SessionId -ne $product.session -or $product.session -ne 1 -or
    $product.identity -cne $identity.Name -or $product.exe -ine (Join-Path $install 'runtime\electron\electron.exe') -or
    $product.mainPid -le 0 -or $Handle -le 0 -or $terminal.run -cne $run -or $terminal.status -cne 'STOPPED' -or
    $terminal.requests -ne 88 -or $terminal.fault.code -cne 'R18_PUBLISH_DIALOG_NOT_READY' -or
    $terminal.closes.Count -ne 1 -or $terminal.closes[0].status -cne 'UNKNOWN' -or $terminal.closes[0].forceUsed){throw 'CLOSE_SCOPE_IDENTITY'}
 $boundPaths=@{}
 foreach($name in 'context-source.ps1','initial-readiness-p3.ps1','query-pin.cs','window-metadata.cs'){
  $row=@($config.files|Where-Object name -ceq $name)
  if($row.Count -ne 1){throw 'CLOSE_SCOPE_DEPENDENCY'}
  $boundPaths[$name]=Read-Bound $name $row[0].sha256
 }
 $ast=[scriptblock]::Create([IO.File]::ReadAllText($boundPaths['context-source.ps1'],[Text.Encoding]::UTF8)).Ast
 foreach($name in 'Get-P3LiveGui','Close-P3Gui','Get-P3CandidateSnapshot','Assert-P3CandidateSnapshot'){
  $definition=@($ast.FindAll({param($a) $a -is [Management.Automation.Language.FunctionDefinitionAst] -and $a.Name -ceq $name},$true))
  if($definition.Count -ne 1){throw 'CLOSE_SCOPE_DEPENDENCY'}
  . ([scriptblock]::Create($definition[0].Extent.Text))
 }
 . ([scriptblock]::Create([IO.File]::ReadAllText($boundPaths['initial-readiness-p3.ps1'],[Text.Encoding]::UTF8)))
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
 Add-Type -Path @($boundPaths['query-pin.cs'],$boundPaths['window-metadata.cs'])
 Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class R433CloseWindows {
 delegate bool WindowCallback(IntPtr window, IntPtr dummy);
 [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback cb, IntPtr dummy);
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint command);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
 [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr parent, int id);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
 static uint Pid(IntPtr window) { uint pid; return GetWindowThreadProcessId(window,out pid)==0 ? 0u : pid; }
 public static string Class(IntPtr window) { var s=new StringBuilder(256); GetClassName(window,s,s.Capacity); return s.ToString(); }
 static bool Owns(IntPtr main,IntPtr child,int pid) {
  if (child==main || Pid(main)!=pid || Pid(child)!=pid) return false;
  var owner=GetWindow(child,4);
  for (int i=0;i<10 && owner!=IntPtr.Zero && Pid(owner)==pid;i++,owner=GetWindow(owner,4)) if(owner==main)return true;
  return false;
 }
 public static IntPtr[] Owned(IntPtr main,int pid) {
  var windows=new List<IntPtr>();
  EnumWindows(delegate(IntPtr child, IntPtr dummy) { if (IsWindowVisible(child)&&Owns(main,child,pid))windows.Add(child);return true; },IntPtr.Zero);
  return windows.ToArray();
 }
 public static bool PostCancel(IntPtr main,IntPtr modal,int pid) {
  var button=GetDlgItem(modal,2);
  return Owns(main,modal,pid)&&Class(modal)=="#32770"&&button!=IntPtr.Zero&&Pid(button)==pid&&Class(button)=="Button"
    &&IsWindowEnabled(button)&&IsWindowVisible(button)&&PostMessage(modal,0x111,new IntPtr(2),IntPtr.Zero);
 }
 public static bool Dismiss(IntPtr main,IntPtr modal,int pid) {
  return Owns(main,modal,pid)&&Class(modal)=="#32770"&&IsWindowVisible(modal)&&IsWindowEnabled(modal)
    &&PostMessage(modal,0x0010,IntPtr.Zero,IntPtr.Zero);
 }
}
'@
 $query=[Wb08.P2Recorder.NativeQueryApi]::new()
 $windowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new()
 $pin=[Wb08.P2Recorder.QueryPin]::Acquire($query,[int]$product.mainPid)
 if($pin.StartedUtc -cne $product.startedUtc){throw 'CLOSE_SCOPE_PROCESS_START'}
 $anchor=@{mainPid=$product.mainPid;startedUtc=$product.startedUtc;handle=$Handle;windowClass='Chrome_WidgetWin_1'}
 $null=Get-P3LiveGui $config $pin $Handle $identity.User.Value $windowApi
 $owned=@([R433CloseWindows]::Owned([intptr]$Handle,[int]$product.mainPid))
 $receipt.modalCandidates=$owned.Count
 if($owned.Count -gt 0){
  $candidateWindows=@(foreach($hwnd in $owned){
   $window=[Windows.Automation.AutomationElement]::FromHandle($hwnd)
   $nodes=@($window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
   if(@($nodes|Where-Object {$_.Current.IsPassword}).Count){throw 'CLOSE_UNEXPECTED_PASSWORD'}
   $localNodes=@($nodes|Where-Object {$_.Current.ProcessId -eq $product.mainPid})
   $labels=@($localNodes|ForEach-Object {$_.Current.Name})
   $prompt=($labels -join '').Contains('确认发布当前已复核的安全材料')
   $enabledButtons=@($localNodes|Where-Object {
    $_.Current.ControlType -eq [Windows.Automation.ControlType]::Button -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen
   })
   $cancel=@($enabledButtons|Where-Object {$_.Current.Name -cmatch '^(?:取消(?:\s*[（(][Cc][）)])?|Cancel)$'})
   @{handle=$hwnd;class=[R433CloseWindows]::Class($hwnd);prompt=$prompt;cancel=$cancel;
     exactPromptNodes=@($labels|Where-Object {$_ -like '*确认发布当前已复核的安全材料*'}).Count;
     enabledButtons=$enabledButtons.Count;
     originalConfirmMatches=@($enabledButtons|Where-Object {$_.Current.Name -match '^(确定|确认|OK|是)$'}).Count;
     acceleratorConfirmMatches=@($enabledButtons|Where-Object {$_.Current.Name -match '^(确定|确认|OK|是)\s*[（(]&?[A-Za-z][）)]$'}).Count;
     acceleratorCancelMatches=@($enabledButtons|Where-Object {$_.Current.Name -match '^(取消|Cancel)\s*[（(]&?[A-Za-z][）)]$'}).Count}
  })
  $receipt.ownedWindows=@($candidateWindows|ForEach-Object {@{class=$_.class;prompt=$_.prompt;cancelCount=$_.cancel.Count;
    exactPromptNodes=$_.exactPromptNodes;enabledButtons=$_.enabledButtons;originalConfirmMatches=$_.originalConfirmMatches;
    acceleratorConfirmMatches=$_.acceleratorConfirmMatches;acceleratorCancelMatches=$_.acceleratorCancelMatches}})
  $matched=@($candidateWindows|Where-Object prompt)
  $receipt.promptMatches=$matched.Count
  if($owned.Count -ne 1 -or $matched.Count -ne 1){throw 'CLOSE_PUBLICATION_MODAL_UNPROVEN'}
  $modal=$matched[0]
  $receipt.renderedCancelCandidates=$modal.cancel.Count
  if($modal.cancel.Count -gt 1){throw 'CLOSE_CANCEL_AMBIGUOUS'}
  if($DismissVerifiedPrompt){
   if(![R433CloseWindows]::Dismiss([intptr]$Handle,$modal.handle,[int]$product.mainPid)){throw 'CLOSE_DISMISS_NOT_POSTED'}
   $receipt.cancelMethod='WIN32_OWNED_MODAL_WM_CLOSE'
  }elseif($modal.class -ceq '#32770' -and [R433CloseWindows]::PostCancel([intptr]$Handle,$modal.handle,[int]$product.mainPid)){
   $receipt.cancelMethod='WIN32_IDCANCEL'
  }elseif($modal.cancel.Count -eq 1){
   $invoke=$null
   if(!$modal.cancel[0].TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$invoke)){throw 'CLOSE_CANCEL_UNSUPPORTED'}
   $invoke.Invoke()
   $receipt.cancelMethod='UIA_CANCEL_INVOKE'
  }else{throw 'CLOSE_CANCEL_UNAVAILABLE'}
  $clock=[Diagnostics.Stopwatch]::StartNew()
  do{
   if(![R433CloseWindows]::IsWindow($modal.handle) -and [R433CloseWindows]::IsWindowEnabled([intptr]$Handle)){break}
   Start-Sleep -Milliseconds 150
  }while($clock.ElapsedMilliseconds -lt 6000)
  if([R433CloseWindows]::IsWindow($modal.handle) -or ![R433CloseWindows]::IsWindowEnabled([intptr]$Handle)){
   throw 'CLOSE_MODAL_REMAINS'
  }
 }elseif(![R433CloseWindows]::IsWindowEnabled([intptr]$Handle)){
  throw 'CLOSE_DISABLED_WITHOUT_OWNED_MODAL'
 }
 Close-P3Gui $config $anchor $pin $identity.User.Value $windowApi $receipt
}catch{
 $message=$_.Exception.Message
 $receipt.closeError=if($message -cmatch '^(?:CLOSE_|P3_|P2_)[A-Z0-9_]+$'){$message}else{$_.Exception.GetType().Name}
}finally{
 if($pin){$pin.Dispose()}
 $leaf=if($DismissVerifiedPrompt){'cooperative-dismiss.json'}else{'cooperative-close.json'}
 $path=Join-Path $Root $leaf
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($receipt|ConvertTo-Json -Depth 9 -Compress))
 $file=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$file.Write($bytes,0,$bytes.Length);$file.Flush($true)}finally{$file.Dispose()}
}
