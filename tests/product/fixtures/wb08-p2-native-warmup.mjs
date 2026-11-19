export const fake=String.raw`
public sealed class P2WarmupDefaultClock { public long ElapsedMilliseconds { get { return 0L; } } }
public static class P2WarmupDefaultControl {
 public static int SelfPid,QueryCalls,OwnerCalls,WindowCalls,QueryConstructed,SnapshotConstructed,WindowConstructed,Opened,Closed,TimesCalls,QueryRemaining,SnapshotCreated,SnapshotClosed,SnapshotRemaining,DuplicateClose,LastQueryPid,LastProbePid;
 public static readonly System.DateTime Born=System.DateTime.Parse("2026-11-18T00:00:00Z").ToUniversalTime();
 public static readonly System.Collections.Concurrent.ConcurrentQueue<string> Events=new System.Collections.Concurrent.ConcurrentQueue<string>();
}
namespace Wb08.P2Recorder {
 public sealed class NativeQueryApi : IQueryApi {
  private readonly System.Collections.Generic.Dictionary<long,int> held=new System.Collections.Generic.Dictionary<long,int>();private long sequence=4000;
  public NativeQueryApi(){P2WarmupDefaultControl.QueryConstructed++;}
  public System.IntPtr Open(uint access,bool inherit,int pid){if(access!=0x00101000||inherit||pid!=P2WarmupDefaultControl.SelfPid)throw new System.InvalidOperationException("FORBIDDEN_QUERY_TARGET");P2WarmupDefaultControl.Events.Enqueue("PROBE_OPEN");long handle=++sequence;held.Add(handle,pid);P2WarmupDefaultControl.Opened++;P2WarmupDefaultControl.QueryRemaining++;P2WarmupDefaultControl.LastProbePid=pid;return new System.IntPtr(handle);}
  public uint Pid(System.IntPtr handle){return (uint)held[handle.ToInt64()];}
  public bool Times(System.IntPtr handle,out long born,out long exit){if(!held.ContainsKey(handle.ToInt64()))throw new System.InvalidOperationException("FORBIDDEN_CLOSED_QUERY");P2WarmupDefaultControl.TimesCalls++;born=P2WarmupDefaultControl.Born.ToFileTimeUtc();exit=0;return true;}
  public uint Wait(System.IntPtr handle){if(!held.ContainsKey(handle.ToInt64()))throw new System.InvalidOperationException("FORBIDDEN_CLOSED_WAIT");return 258;}
  public bool Close(System.IntPtr handle){if(!held.Remove(handle.ToInt64())){P2WarmupDefaultControl.DuplicateClose++;return false;}P2WarmupDefaultControl.Events.Enqueue("PROBE_CLOSE");P2WarmupDefaultControl.Closed++;P2WarmupDefaultControl.QueryRemaining--;return true;}
  public int LastError { get { return 6; } }
 }
 public sealed class NativeProcessSnapshotApi : IProcessSnapshotApi {
  private readonly System.Collections.Generic.HashSet<long> held=new System.Collections.Generic.HashSet<long>();private long sequence=8000;
  public NativeProcessSnapshotApi(){P2WarmupDefaultControl.SnapshotConstructed++;}
  public System.IntPtr Create(uint flags,uint pid){if(flags!=2||pid!=0)throw new System.InvalidOperationException("FORBIDDEN_SNAPSHOT_FLAGS");long handle=++sequence;held.Add(handle);P2WarmupDefaultControl.Events.Enqueue("SNAPSHOT");P2WarmupDefaultControl.SnapshotCreated++;P2WarmupDefaultControl.SnapshotRemaining++;return new System.IntPtr(handle);}
  public bool First(System.IntPtr handle,out ProcessRow row){if(!held.Contains(handle.ToInt64()))throw new System.InvalidOperationException("FORBIDDEN_CLOSED_SNAPSHOT");row=new ProcessRow(4,0,"System");return true;}
  public bool Next(System.IntPtr handle,out ProcessRow row){row=null;return false;}
  public bool Close(System.IntPtr handle){if(!held.Remove(handle.ToInt64())){P2WarmupDefaultControl.DuplicateClose++;return false;}P2WarmupDefaultControl.SnapshotClosed++;P2WarmupDefaultControl.SnapshotRemaining--;return true;}
  public int LastError { get { return 18; } }
 }
 public sealed class NativeWindowMetadataApi : IWindowMetadataApi {
  public NativeWindowMetadataApi(){P2WarmupDefaultControl.WindowConstructed++;}
  public long[] Handles(){P2WarmupDefaultControl.Events.Enqueue("WINDOW");P2WarmupDefaultControl.WindowCalls++;return new long[0];}
  public int OwnerPid(long handle){throw new System.InvalidOperationException("FORBIDDEN_WINDOW_OWNER");}
  public bool Visible(long handle){throw new System.InvalidOperationException("FORBIDDEN_WINDOW_VISIBILITY");}
  public string ClassName(long handle){throw new System.InvalidOperationException("FORBIDDEN_WINDOW_CLASS");}
 }
}
`;

export const retainedMetadataFake=String.raw`
namespace Wb08.P2Recorder {
 public sealed class NativeProcessMetadataApi : IProcessMetadataApi {
  private System.IntPtr self;
  public string Image(System.IntPtr handle){
   if(handle.ToInt64()!=4001||self!=System.IntPtr.Zero)throw new System.InvalidOperationException("FORBIDDEN_METADATA_HANDLE");
   self=handle;P2WarmupDefaultControl.QueryCalls++;P2WarmupDefaultControl.Events.Enqueue("QUERY");
   return @"C:\fixture\powershell.exe";
  }
  public uint Session(int pid){if(pid!=P2WarmupDefaultControl.SelfPid)throw new System.InvalidOperationException("FORBIDDEN_METADATA_PID");P2WarmupDefaultControl.LastQueryPid=pid;return 1;}
  public int ParentPid(System.IntPtr handle,int pid){Check(handle);return 1;}
  public string CommandLine(System.IntPtr handle){Check(handle);return "PRIVATE_WARMUP_COMMAND";}
  public IProcessMetadataToken OpenToken(System.IntPtr handle){Check(handle);P2WarmupDefaultControl.OwnerCalls++;P2WarmupDefaultControl.Events.Enqueue("OPEN_TOKEN");return new FakeToken();}
  private void Check(System.IntPtr handle){if(handle!=self||P2WarmupDefaultControl.QueryRemaining!=1)throw new System.InvalidOperationException("FORBIDDEN_METADATA_HANDLE");}
  private sealed class FakeToken : IProcessMetadataToken {
   private bool closed;
   public ProcessMetadataAccount ReadAccount(){if(closed)throw new System.InvalidOperationException("FORBIDDEN_TOKEN");P2WarmupDefaultControl.Events.Enqueue("OWNER");return new ProcessMetadataAccount("fixture","user");}
   public void Dispose(){if(closed)throw new System.InvalidOperationException("FORBIDDEN_TOKEN");closed=true;P2WarmupDefaultControl.Events.Enqueue("CLOSE_TOKEN");}
  }
 }
}
`;
export const legacyCimSetup=String.raw`

function global:Start-Process {throw 'FORBIDDEN_REAL_START'}
function global:Get-Process {throw 'FORBIDDEN_REAL_PROCESS'}
function global:Get-CimInstance {
 [CmdletBinding()]param([string]$ClassName,[string]$Filter,[string[]]$Property)
 if($ClassName-cne'Win32_Process'-or$Filter-cnotmatch'^ProcessId = ([1-9][0-9]*)$'-or($Property-join'|')-cne'ProcessId|ParentProcessId|CreationDate|SessionId|ExecutablePath|CommandLine'){throw 'FORBIDDEN_QUERY_FORM'}
 [P2WarmupDefaultControl]::SelfPid=[int]$PID
 $requested=[int]$Matches[1];if($requested-ne$PID){throw 'FORBIDDEN_QUERY_PID'}
 [P2WarmupDefaultControl]::QueryCalls++;[P2WarmupDefaultControl]::LastQueryPid=$requested;[P2WarmupDefaultControl]::Events.Enqueue('QUERY')
 [pscustomobject]@{ProcessId=[uint32]$requested;ParentProcessId=[uint32]1;CreationDate=[P2WarmupDefaultControl]::Born;SessionId=[uint32]1;ExecutablePath='C:\fixture\powershell.exe';CommandLine='PRIVATE_WARMUP_COMMAND'}
}
function global:Invoke-CimMethod {
 [CmdletBinding()]param($InputObject,[string]$MethodName)
 if($MethodName-cne'GetOwner'-or$InputObject.ProcessId-ne$PID){throw 'FORBIDDEN_OWNER_TARGET'}
 [P2WarmupDefaultControl]::OwnerCalls++;[P2WarmupDefaultControl]::Events.Enqueue('OWNER')
 [pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'}
}
`;
