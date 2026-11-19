import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const root = path.resolve('tools/wb08/p2-recorder');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const load = ['recorder.ps1', 'provider.ps1'].map(name =>
 ` . ([scriptblock]::Create([IO.File]::ReadAllText(${quote(path.join(root, name))})));`).join('');

function powershell(body, input) {
 const code = "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"
  + '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);'
  + load + body;
 const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')], {
  input, encoding: 'utf8', windowsHide: true, timeout: 20000,
 });
 assert.equal(result.status, 0, String(result.error ?? '') + result.stderr + result.stdout);
 return JSON.parse(result.stdout);
}

test('the native provider reads the retained CMD, rejects it after exit, and releases all resources', () => {
 const result = powershell(String.raw`
$me=[Security.Principal.WindowsIdentity]::GetCurrent()
$self=[Diagnostics.Process]::GetCurrentProcess()
try{$account=$me.Name;$session=$self.SessionId}finally{$self.Dispose();$me.Dispose()}
$config=@{install='C:\fixture';account=$account;session=[int]$session;maxCallMs=100}
$provider=New-P2NativeProvider $config $null `+quote(root)+String.raw`
$warmup=& $provider.MetadataWarmup
$image=Join-Path $env:SystemRoot 'System32\cmd.exe'
$fixture=Join-Path ([IO.Path]::GetTempPath()) ('wb08-native-cmd-'+[Guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($fixture)
$stub=Join-Path $fixture 'start-portable.cmd'
[IO.File]::WriteAllLines($stub,@('@echo off','set /p "wb08_local_probe="','exit /b 0'),[Text.Encoding]::ASCII)
$info=[Diagnostics.ProcessStartInfo]::new($image,'/d /c start-portable.cmd')
$info.UseShellExecute=$false;$info.RedirectStandardInput=$true;$info.RedirectStandardOutput=$true;$info.CreateNoWindow=$true
$info.WorkingDirectory=$fixture
$child=$null;$pin=$null
try {
 $child=[Diagnostics.Process]::Start($info)
 $row=@{pid=[int]$child.Id;parentPid=[int]$PID;name='cmd.exe'}
 $pin=& $provider.Pin $row
 $metadata=& $provider.Metadata $pin $row
 $reader=[Wb08.P2Recorder.ProcessMetadataReader]::new([Wb08.P2Recorder.NativeProcessMetadataApi]::new())
 $query=$reader.ReadQuery($pin);$owner=$reader.ReadOwner($pin)
 $matches=$query.Pid-eq$child.Id-and$query.ParentPid-eq$PID-and$query.StartedUtc-ceq$pin.StartedUtc-and$query.Session-eq$session-and$query.Exe-ieq$image-and$query.CommandLine.EndsWith('/d /c start-portable.cmd',[StringComparison]::Ordinal)-and($owner.Domain+'\'+$owner.User)-ceq$account
 $child.StandardInput.WriteLine('done')
 if(!$child.WaitForExit(5000)-or$child.ExitCode-ne0){throw 'FIXTURE_EXIT'}
 $note=$null;$proof=$pin.ExitProof()
 try{$null=& $provider.Metadata $pin $row}catch{$note=& $provider.MetadataFailureLookup $_}
 $released=& $provider.Release $pin
 $remaining=& $provider.Remaining
 @{warmup=$warmup;matches=$matches;role=$metadata.role;argumentKind=$metadata.argumentKind;exited=$proof.Exited;heldBirth=$pin.StartedUtc;note=$note;released=$released;closed=$pin.IsClosed;remaining=$remaining;tokens=$reader.OutstandingTokenCount}|ConvertTo-Json -Depth 6
}finally{
 try{if($null-ne$child-and!$child.HasExited){$child.StandardInput.WriteLine('done');if(!$child.WaitForExit(5000)){throw 'FIXTURE_CLEANUP'}}}
 finally{
  try{if($null-ne$pin-and!$pin.IsClosed){$null=& $provider.Release $pin}}
  finally{if($null-ne$child){$child.Dispose()};[IO.File]::Delete($stub);[IO.Directory]::Delete($fixture)}
 }
}`);
 assert.equal(result.warmup, true);
 assert.equal(result.matches, true);
 assert.equal(result.role, 'CMD');
 assert.equal(result.argumentKind, 'START_PORTABLE');
 assert.equal(result.exited, true);
 assert.deepEqual(result.note, {
  metadataSubstage: 'SOURCE_QUERY', reasonCode: 'P2_PROVIDER_METADATA_UNAVAILABLE', fieldCode: 'PIN',
  observedClrType: null, cachedPinStartedUtc: result.heldBirth,
 });
 assert.equal(result.tokens, 0);
 assert.equal(result.released, true);
 assert.equal(result.closed, true);
 assert.deepEqual(result.remaining, {complete: true, remaining: [], error: null, errors: []});
});

const bufferFixture = String.raw`
namespace Wb08.P2Recorder {
 using System;
 using System.Runtime.InteropServices;
 public static class MetadataBufferFixture {
  private static bool Reject(Action read, string field) {
   try { read(); return false; }
   catch (ProcessMetadataException error) { return error.FieldCode == field && error.NativeErrorCode == 13; }
  }
  public static int Check() {
   int header = 2 * IntPtr.Size, size = header + 12;
   IntPtr buffer = Marshal.AllocHGlobal(size);
   try {
    IntPtr payload = IntPtr.Add(buffer, header);
    Marshal.WriteInt16(buffer, 4);
    Marshal.WriteInt16(buffer, 2, 6);
    Marshal.WriteIntPtr(buffer, IntPtr.Size, payload);
    Marshal.WriteInt16(payload, 'o'); Marshal.WriteInt16(payload, 2, 'k'); Marshal.WriteInt16(payload, 4, 0);
    if (NativeProcessMetadataApi.DecodeCommandLine(buffer, size, header + 6) != "ok") return -1;
    int rejected = 0;
    if (Reject(() => NativeProcessMetadataApi.DecodeCommandLine(buffer, size, header + 4), "ARGUMENT_TEXT")) rejected++;
    if (Reject(() => NativeProcessMetadataApi.DecodeCommandLine(buffer, size, size + 1), "ARGUMENT_TEXT")) rejected++;
    Marshal.WriteInt16(buffer, 3);
    if (Reject(() => NativeProcessMetadataApi.DecodeCommandLine(buffer, size, size), "ARGUMENT_TEXT")) rejected++;
    Marshal.WriteInt16(buffer, 0);
    if (Reject(() => NativeProcessMetadataApi.DecodeCommandLine(buffer, size, size), "ARGUMENT_TEXT")) rejected++;
    Marshal.WriteInt16(buffer, 4);
    foreach (IntPtr outside in new[]{buffer, IntPtr.Add(payload, 1), IntPtr.Add(payload, 8), new IntPtr(-1)}) {
     Marshal.WriteIntPtr(buffer, IntPtr.Size, outside);
     if (Reject(() => NativeProcessMetadataApi.DecodeCommandLine(buffer, size, size), "ARGUMENT_TEXT")) rejected++;
    }
    Marshal.WriteIntPtr(buffer, payload);
    Marshal.WriteByte(payload, 0, 1); Marshal.WriteByte(payload, 1, 1);
    if (NativeProcessMetadataApi.DecodeTokenUserSid(buffer, size, size) != payload) return -2;
    if (Reject(() => NativeProcessMetadataApi.DecodeTokenUserSid(buffer, size, size - 1), "OWNER_STATUS")) rejected++;
    Marshal.WriteByte(payload, 1, 255);
    if (Reject(() => NativeProcessMetadataApi.DecodeTokenUserSid(buffer, size, size), "OWNER_STATUS")) rejected++;
    Marshal.WriteByte(payload, 0, 0); Marshal.WriteByte(payload, 1, 1);
    if (Reject(() => NativeProcessMetadataApi.DecodeTokenUserSid(buffer, size, size), "OWNER_STATUS")) rejected++;
    Marshal.WriteIntPtr(buffer, IntPtr.Add(payload, 12));
    if (Reject(() => NativeProcessMetadataApi.DecodeTokenUserSid(buffer, size, size), "OWNER_STATUS")) rejected++;
    return rejected;
   }
   finally { Marshal.FreeHGlobal(buffer); }
  }
 }
}
`;

test('command line and token buffers reject empty, truncated, unaligned and out-of-range data', () => {
 const source = fs.readFileSync(path.join(root, 'query-pin.cs'), 'utf8') + bufferFixture;
 const result = powershell('Add-Type -TypeDefinition ([Console]::In.ReadToEnd());[Wb08.P2Recorder.MetadataBufferFixture]::Check()|ConvertTo-Json', source);
 assert.equal(result, 12);
});

const performanceFixture = String.raw`
$me=[Security.Principal.WindowsIdentity]::GetCurrent()
$self=[Diagnostics.Process]::GetCurrentProcess()
try{$account=$me.Name;$session=$self.SessionId;$elevated=([Security.Principal.WindowsPrincipal]::new($me)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
finally{$self.Dispose();$me.Dispose()}
$null=Initialize-P2NativeTypes ROOT
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Wb08HandleCount {
 [DllImport("kernel32.dll", SetLastError=true)] private static extern bool GetProcessHandleCount(IntPtr process, out uint count);
 public static uint Read() {
  uint count;
  if (!GetProcessHandleCount(new IntPtr(-1), out count)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
  return count;
 }
}
'@
$query=[Wb08.P2Recorder.NativeQueryApi]::new()
$reader=[Wb08.P2Recorder.ProcessMetadataReader]::new([Wb08.P2Recorder.NativeProcessMetadataApi]::new())
$projection=@{Store=@{}}
$context=@{ProcessMetadataReader=$reader;WindowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new();Projection=$projection;Annotate=${"${function:Add-P2MetadataFailure}"};FindException=${"${function:Get-P2ProviderException}"}}
$milliseconds=1000.0/[Diagnostics.Stopwatch]::Frequency
$clock={param($budget,$start)
 $now=[Diagnostics.Stopwatch]::GetTimestamp()
 if($null-ne$start){$budget.elapsed.Add(($now-$start)*$milliseconds)}
 $now
}.GetNewClosure()
$budget=@{ReadClock=$clock;elapsed=[Collections.Generic.List[double]]::new()}
$image=Join-Path $env:SystemRoot 'System32\cmd.exe'
$info=[Diagnostics.ProcessStartInfo]::new($image,'/d /q /k')
$info.UseShellExecute=$false;$info.RedirectStandardInput=$true;$info.RedirectStandardOutput=$true;$info.CreateNoWindow=$true
$child=[Diagnostics.Process]::Start($info);$pin=$null
try {
 $pin=[Wb08.P2Recorder.QueryPin]::Acquire($query,$child.Id)
 $samples=@(for($i=0;$i-lt13;$i++){
  $budget.elapsed.Clear()
  $start=[Diagnostics.Stopwatch]::GetTimestamp()
  $value=Read-P2RetainedMetadata $context $pin $budget
  $total=([Diagnostics.Stopwatch]::GetTimestamp()-$start)*$milliseconds
  if($budget.elapsed.Count-ne3-or$value.pid-ne$child.Id-or$value.parentPid-ne$PID-or$value.account-cne$account-or$value.session-ne$session-or$value.exe-ine$image-or$value.startedUtc-cne$pin.StartedUtc-or!$value.commandLine.EndsWith('/d /q /k',[StringComparison]::Ordinal)){throw 'NATIVE_SAMPLE_INVALID'}
  if($i-eq0){$heldBefore=[Wb08HandleCount]::Read()}
  ,@($budget.elapsed[0],$budget.elapsed[1],$budget.elapsed[2],$total)
 })
 $heldAfter=[Wb08HandleCount]::Read()
 # Same process and stable workload. Verify repeatedly opening and closing independent query pins too.
 for($i=0;$i-lt12;$i++){ $temporary=[Wb08.P2Recorder.QueryPin]::Acquire($query,$child.Id);$temporary.Dispose() }
 $afterTemporaryPins=[Wb08HandleCount]::Read()
 @{samples=$samples;outstanding=$reader.OutstandingTokenCount;tokenHandleDelta=$heldAfter-$heldBefore;processHandleDelta=$afterTemporaryPins-$heldAfter;elevated=$elevated;version=$PSVersionTable.PSVersion.ToString();sta=([Threading.Thread]::CurrentThread.GetApartmentState()-eq'STA')}|ConvertTo-Json -Depth 6 -Compress
}finally{
 try{if(!$child.HasExited){$child.StandardInput.WriteLine('exit');if(!$child.WaitForExit(5000)-or$child.ExitCode-ne0){throw 'FIXTURE_EXIT'}}}
 finally{try{if($null-ne$pin){$pin.Dispose()}}finally{$child.Dispose()}}
}
`;

test('native retained metadata measures 24 cold and 288 warm subprocess samples', t => {
 const script = performanceFixture.replace('ROOT', quote(root));
 const cold = [], warm = [];
 const sessions = Array.from({length:24}, () => powershell(script));
 for (const session of sessions) {
  assert.match(session.version, /^5\.1\./u);
  assert.equal(session.sta, true);
  assert.equal(session.samples.length, 13);
  assert.equal(session.outstanding, 0);
  assert.equal(session.tokenHandleDelta, 0);
  assert.equal(session.processHandleDelta, 0);
  cold.push(session.samples[0]);
  warm.push(...session.samples.slice(1));
 }
 assert.equal(cold.length, 24);
 assert.equal(warm.length, 288);
 const summary = (samples, index) => {
  const values = samples.map(row => row[index]).sort((a, b) => a - b);
  const center = values.length / 2;
  return {
   median: (values[center - 1] + values[center]) / 2,
   p95: values[Math.ceil(values.length * .95) - 1],
   max: values.at(-1),
   over100: values.filter(value => value > 100).length,
  };
 };
 const results = Object.fromEntries(['query', 'owner', 'window', 'total'].map((stage, index) =>
  [stage, {cold:summary(cold,index), warm:summary(warm,index)}]));
 t.diagnostic(JSON.stringify({version:sessions[0].version,elevated:sessions[0].elevated,stages:results}));
 assert.ok(results.total.cold.p95 < 100);
 assert.ok(results.total.warm.p95 < 100);
});
