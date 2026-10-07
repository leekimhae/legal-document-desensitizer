import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
function validate(request){
 const script=String.raw`Add-Type -AssemblyName System.Web.Extensions
$assembly=[Reflection.Assembly]::LoadFile($env:WB05_PROTOCOL_HOST)
$type=$assembly.GetType('CaseRedactor.SidecarHost',$true)
$method=$type.GetMethod('ValidateRequest',[Reflection.BindingFlags]'NonPublic,Static')
$serializer=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
$request=$serializer.DeserializeObject([Console]::In.ReadToEnd())
try { $method.Invoke($null,@($request)) | Out-Null; 'accepted' }
catch { $_.Exception.GetBaseException().Message }`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:JSON.stringify(request),encoding:'utf8',
  windowsHide:true,timeout:30000,env:{...process.env,WB05_PROTOCOL_HOST:resolve('out/native/SidecarHost.exe')}});
 assert.equal(result.status,0,result.stderr);return result.stdout.trim();
}
test('WB05 actual Native request validator accepts closed v2 signature binding and rejects another case',()=>{
 const workspaceId=randomUUID(),frame={protocolVersion:1,type:'request',jobId:randomUUID(),requestId:randomUUID(),caseId:workspaceId,
  method:'sensitive.signature',timeoutMs:60000,params:{manifestBase64:'e30=',manifestSha256:'a'.repeat(64),report:null,
   materialReadings:[{path:'safety-report.json',byteSize:1,digest:'a'.repeat(64)}],reviewer:'lawyer-001',signedAt:'2026-10-07T10:00:00.000Z',
   correlationId:randomUUID(),ledgerBase64:null,publicationBinding:{workspaceId,epochId:randomUUID(),headDigest:'b'.repeat(64),sourcePlanDigest:'c'.repeat(64)}}};
 assert.equal(validate(frame),'accepted');
 assert.equal(validate({...frame,caseId:randomUUID()}),'HOST_PROTOCOL');
 assert.equal(validate({...frame,params:{...frame.params,publicationBinding:{...frame.params.publicationBinding,extra:true}}}),'HOST_PROTOCOL');
 const {publicationBinding:_binding,...legacy}=frame.params;assert.equal(validate({...frame,params:legacy}),'accepted');
});
