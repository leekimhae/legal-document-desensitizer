import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-recorder/window-metadata.cs');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fake=`
public sealed class FixtureWindowApi : Wb08.P2Recorder.IWindowMetadataApi {
 public long[] Items=new long[]{1001,1002,1003};public string Mode="";public int Lists,Owners,Classes,Visibilities;
 private Dictionary<long,int> ownerCalls=new Dictionary<long,int>(),classCalls=new Dictionary<long,int>(),visibleCalls=new Dictionary<long,int>();
 private int Count(Dictionary<long,int> calls,long h){int count;calls.TryGetValue(h,out count);count++;calls[h]=count;return count;}
 public long[] Handles(){Lists++;if(Mode=="denied")throw new Win32Exception(5,"PRIVATE_WINDOW_PAYLOAD");return Items;}
 public int OwnerPid(long h){Owners++;int count=Count(ownerCalls,h);if(Mode=="owner-drift"&&h==1001&&count>1)return 88;return h==1002?88:71;}
 public bool Visible(long h){Visibilities++;int count=Count(visibleCalls,h);if(Mode=="visible-drift"&&h==1001&&count>1)return false;return Mode!="hidden";}
 public string ClassName(long h){Classes++;int count=Count(classCalls,h);if(Mode=="class-denied")throw new Win32Exception(5,"PRIVATE_CLASS_PAYLOAD");if(Mode=="null-class")return null;if(Mode=="class-drift"&&h==1001&&count>1)return "Other";if(h==1003&&Mode!="ambiguous")return "Chrome_WidgetWin_0";return "Chrome_WidgetWin_1";}
}
`;
function run(body){
 assert.ok(fs.existsSync(source),'P2_WINDOW_METADATA_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$f=[Console]::In.ReadToEnd();$s=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));Add-Type -TypeDefinition ($s+[Environment]::NewLine+$f) -Language CSharp;${body}`;
 // Only the injected Fake API is constructed; P/Invoke declarations are compiled without invoking them.
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:fake,encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const projection=`function Error-Projection($r){$e=$r.Exception;while($null-ne$e.InnerException){$e=$e.InnerException};[ordered]@{type=$e.GetType().FullName;safeCode=$e.Message;nativeErrorCode=$e.NativeErrorCode;causeType=$e.CauseType;causeHResult=$e.CauseHResult}}`;

test('the unique visible top-level Chromium window is returned after repeated ownership class and visibility checks',()=>{
 const r=run(`$a=[FixtureWindowApi]::new();$v=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,71);@{view=$v;fields=@($v.PSObject.Properties.Name);lists=$a.Lists;owners=$a.Owners;classes=$a.Classes;visibilities=$a.Visibilities}|ConvertTo-Json -Depth 6`);
 assert.deepEqual(r.view,{Handle:1001,Visible:true});assert.deepEqual(r.fields,['Handle','Visible']);assert.equal(r.lists,1);assert.ok(r.owners>=4);assert.equal(r.classes,4);assert.equal(r.visibilities,4);
});

for(const mode of ['hidden','empty'])test(mode+' windows yield an explicit zero HWND without exposing unrelated windows',()=>{
 const r=run(`$a=[FixtureWindowApi]::new();$a.Mode=${q(mode)};${mode==='empty'?'$a.Items=[long[]]@();':''}$v=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,71);$v|ConvertTo-Json`);
 assert.deepEqual(r,{Handle:0,Visible:false});
});

for(const mode of ['owner-drift','class-drift','visible-drift'])test(mode+' blocks instead of fixing a raced HWND',()=>{
 const r=run(projection+`$a=[FixtureWindowApi]::new();$a.Mode=${q(mode)};$v=$null;$errorView=$null;try{$v=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,71)}catch{$errorView=Error-Projection $_};@{view=$v;error=$errorView}|ConvertTo-Json -Depth 6`);
 assert.equal(r.view,null);assert.equal(r.error.safeCode,'P2_WINDOW_METADATA_IDENTITY_DRIFT');
});

test('two visible windows with the required class remain ambiguous',()=>{
 const r=run(projection+`$a=[FixtureWindowApi]::new();$a.Mode='ambiguous';$v=$null;$errorView=$null;try{$v=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,71)}catch{$errorView=Error-Projection $_};@{view=$v;error=$errorView}|ConvertTo-Json -Depth 6`);
 assert.equal(r.view,null);assert.equal(r.error.safeCode,'P2_WINDOW_METADATA_AMBIGUOUS');
});

for(const mode of ['null','duplicate','zero','negative','limit'])test(mode+' handle enumeration is rejected before any window property query',()=>{
 const change={null:'$a.Items=$null;',duplicate:'$a.Items=[long[]]@(1001,1001);',zero:'$a.Items=[long[]]@(0);',negative:'$a.Items=[long[]]@(-1);',limit:'$a.Items=[long[]](1..8193);'}[mode];
 const r=run(projection+`$a=[FixtureWindowApi]::new();${change}$errorView=$null;try{$null=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,71)}catch{$errorView=Error-Projection $_};@{error=$errorView;owners=$a.Owners;classes=$a.Classes;visibilities=$a.Visibilities}|ConvertTo-Json -Depth 6`);
 assert.equal(r.error.safeCode,'P2_WINDOW_METADATA_HANDLES_INVALID');assert.equal(r.owners,0);assert.equal(r.classes,0);assert.equal(r.visibilities,0);
});

for(const mode of ['denied','class-denied','null-class'])test(mode+' is safely projected without retaining raw API payload',()=>{
 const r=run(projection+`$a=[FixtureWindowApi]::new();$a.Mode=${q(mode)};$errorView=$null;try{$null=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,71)}catch{$errorView=Error-Projection $_};$errorView|ConvertTo-Json -Depth 6`);
 assert.equal(r.safeCode,mode==='null-class'?'P2_WINDOW_METADATA_CLASS_INVALID':'P2_WINDOW_METADATA_API_FAILED');assert.doesNotMatch(JSON.stringify(r),/PRIVATE/u);if(mode!=='null-class'){assert.equal(r.nativeErrorCode,5);assert.equal(r.causeType,'System.ComponentModel.Win32Exception');}
});

test('a missing API or invalid process identity is rejected without a source query',()=>{
 const r=run(projection+`$a=[FixtureWindowApi]::new();$errors=@(foreach($pidValue in @(0,-1)){try{$null=[Wb08.P2Recorder.WindowMetadataReader]::Read($a,$pidValue)}catch{Error-Projection $_}});try{$null=[Wb08.P2Recorder.WindowMetadataReader]::Read($null,71)}catch{$errors+=@(Error-Projection $_)};@{errors=$errors;lists=$a.Lists}|ConvertTo-Json -Depth 6`);
 assert.equal(r.errors.length,3);assert.ok(r.errors.every(e=>e.safeCode==='P2_WINDOW_METADATA_ARGUMENT_INVALID'));assert.equal(r.lists,0);
});

test('the native API surface only reads window handles owners classes and visibility',()=>{
 assert.ok(fs.existsSync(source),'P2_WINDOW_METADATA_NOT_IMPLEMENTED');
 const text=fs.readFileSync(source,'utf8');
 const entries=[...text.matchAll(/extern\s+\w+\s+(\w+)\(/gu)].map(x=>x[1]).sort();
 assert.deepEqual(entries,['EnumWindows','GetClassNameW','GetWindowThreadProcessId','IsWindowVisible']);
 assert.doesNotMatch(text,/GetWindowText|MainWindowTitle|SendMessage|PostMessage|SetWindow|CloseWindow|DestroyWindow|OpenProcess|CloseHandle|CreateProcess|CommandLine|\bValue\b/u);
});
