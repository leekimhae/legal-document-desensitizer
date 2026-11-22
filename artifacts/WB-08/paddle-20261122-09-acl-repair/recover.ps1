$r=[ordered]@{status='FAIL';utc=[DateTime]::UtcNow.ToString('o');install=$install;forceUsed=$false}
$step='context'
try{
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 $admin=([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
 $r.context=[ordered]@{account=$identity.Name;session=$session;admin=$admin;network=(Assert-OfflineIdle)}
 if($identity.Name -cne $account -or $identity.User.Value -cne $sid -or $session -ne 1 -or $admin){throw 'ORDINARY_CONTEXT'}
 $step='write-dac'
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class Wb08WriteDac {
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
 static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr sa, uint mode, uint flags, IntPtr template);
 public static int Check(string path) {
   using(var h=CreateFileW(@"\\?\"+path,0x40000,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero))
      return h.IsInvalid ? Marshal.GetLastWin32Error() : 0;
 }
}
'@
 $r.writeDac=@(foreach($name in $candidates){
  $path=if($name -ceq '.'){$install}else{Join-Path $install $name}
  $item=Get-Item -LiteralPath $path -Force
  if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'ACL_REPARSE'}
  [ordered]@{path=$name;owner=(Get-Acl -LiteralPath $path).Owner;win32=[Wb08WriteDac]::Check($path)}
 })
 if($r.writeDac.Count -ne 16 -or @($r.writeDac|Where-Object {$_.win32 -ne 0 -or $_.owner -cne $account}).Count){throw 'WRITE_DAC'}
 $r.before=Get-ReleasePins
 $step='journal-binding'
 $recovery=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces\.sidecar-runtime'
 $job='d913f363-88cd-449c-83af-89ff946d91b6'
 $files=@(Get-ChildItem -LiteralPath $recovery -File -Filter '*.sidecar.json' -Force)
 if($files.Count -ne 1 -or $files[0].Name -cne ($job+'.sidecar.json') -or
   $files[0].Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'JOURNAL_SCOPE'}
 $journal=[IO.File]::ReadAllText($files[0].FullName)|ConvertFrom-Json
 if($journal.version -ne 2 -or $journal.engine -cne 'markitdown' -or $journal.jobId -cne $job -or
    $journal.installKey -cne '411287DA6F7480EB04D47491E8EB2E06800E5E7B00CB2905CD1D9D165660F673'){throw 'JOURNAL_BINDING'}
 $r.journal=$journal
 $step='native-recovery'
 $request=[ordered]@{protocolVersion=1;type='host.recover';installRoot=$install;recoveryRoot=$recovery}
 $exe=Join-Path $install 'out\native\SidecarHost.exe'
 $r.entry=[ordered]@{exe=$exe;arguments=@();request=$request}
 $psi=[Diagnostics.ProcessStartInfo]::new()
 $psi.FileName=$exe;$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true
 $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
 $psi.EnvironmentVariables.Clear()
 $psi.EnvironmentVariables['SystemRoot']=$env:SystemRoot;$psi.EnvironmentVariables['WINDIR']=$env:WINDIR
 $timer=[Diagnostics.Stopwatch]::StartNew()
 $process=[Diagnostics.Process]::Start($psi)
 try{
  $stderr=$process.StandardError.ReadToEndAsync()
  $output=[IO.MemoryStream]::new()
  $outputTask=$process.StandardOutput.BaseStream.CopyToAsync($output)
  $bytes=[Text.Encoding]::UTF8.GetBytes(($request|ConvertTo-Json -Compress))
  $length=[BitConverter]::GetBytes([Net.IPAddress]::HostToNetworkOrder([int]$bytes.Length))
  $stream=$process.StandardInput.BaseStream
  $stream.Write($length,0,4);$stream.Write($bytes,0,$bytes.Length);$stream.Flush()
  $process.StandardInput.Close()
  if(!$process.WaitForExit(70000)){throw 'RECOVERY_EXIT_UNPROVEN'}
  $outputTask.GetAwaiter().GetResult()
  $data=$output.ToArray()
  $r.exitCode=$process.ExitCode
  $r.stderrBytes=[Text.Encoding]::UTF8.GetByteCount($stderr.GetAwaiter().GetResult())
  $r.elapsedMs=$timer.ElapsedMilliseconds
 }finally{$process.Dispose()}
 if($data.Length -le 4 -or $data.Length -gt 8192 -or [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($data,0)) -ne $data.Length-4){throw 'FRAME'}
 $frame=[Text.Encoding]::UTF8.GetString($data,4,$data.Length-4)|ConvertFrom-Json
 $r.native=$frame
 if($r.exitCode -ne 0 -or $r.stderrBytes -ne 0 -or $frame.event -cne 'recovered' -or $frame.jobs -ne 1){throw 'RECOVERY_REFUSED'}
 $step='after'
 $r.journalsRemaining=@(Get-ChildItem -LiteralPath $recovery -File -Filter '*.sidecar.json' -Force).Count
 if($r.journalsRemaining){throw 'RESIDUAL_JOURNAL'}
 $r.after=Get-ReleasePins
 $r.network=Assert-OfflineIdle
 $r.candidateProcesses=0
 $r.status='PASS'
}catch{
 $r.failure=[ordered]@{stage=$step;code=$_.FullyQualifiedErrorId;type=$_.Exception.GetType().Name}
}
Write-Receipt $r
