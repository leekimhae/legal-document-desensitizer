import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pinVolatilePeFields} from '../../../../tools/windows/pin-pe-volatile.mjs';
export const directory=dirname(fileURLToPath(import.meta.url)),root=resolve(directory,'../../../..'),sourceCommit='e51b9c7b851629e024192df327c85ce16019ff7a';
export function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function once(text,from,to){if(text.split(from).length!==2)throw Error('SOURCE_TRANSFORM_BINDING');return text.replace(from,to);}
const torchNames=['c10.dll','libiomp5md.dll','libiompstubs5md.dll','shm.dll','torch_cpu.dll','torch_global_deps.dll','torch_python.dll','torch.dll','uv.dll'];
export function controlRows(){const repair=JSON.parse(readFileSync(join(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/repair-contract.json')));return [...repair.entries.map(e=>({path:e.path,...e.next})),...['packages/torch/__init__.py',...torchNames.map(leaf=>'packages/torch/lib/'+leaf)].map(path=>{const relative='.runtime/mineru-3.4.5-cpu/'+path,b=readFileSync(join(root,relative));return{path:relative,bytes:b.length,sha256:sha(b)}})];}
export function transformHost(original,wrapper){
 let source=original;
 const bindings=controlRows();if(bindings.length!==16)throw Error('CONTROL_PIN_COUNT');
 source=once(source,'    static readonly bool IsMineru = SidecarIntegrity.Engine == "mineru";',`    static readonly bool IsMineru = SidecarIntegrity.Engine == "mineru";
    static string ProbePath(){return Canonical(Path.Combine(Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location),"torch-token-control.py"));}
    static void ProbeTarget(bool verify){string p=ProbePath();if(verify)VerifyFile(p,"${sha(wrapper)}",${wrapper.length});else {PinFile(p);Target(p);}}
    static void ProbeRead(Dictionary<string,object> d){
        Keys(d,"protocolVersion","type","jobId");if(JobId==null||!Exited||Text(d,"jobId")!=JobId)Fail("HOST_STATE");object metadata=null;string code=null;
        try{string p=Canonical(Path.Combine(ProfileDirectory,"Temp","WB08-torch-token-control.json"));using(var h=PinOne(p,false))using(var stream=new FileStream(h,FileAccess.Read)){
            if(stream.Length<2||stream.Length>8192)throw new InvalidOperationException();byte[] bytes=new byte[(int)stream.Length];Exact(stream,bytes,0,bytes.Length);metadata=Wb08Probe.ProbeMetadata.Validate(StrictJson(bytes));}}
        catch{code="PROBE_METADATA_UNAVAILABLE";}Event("probe-metadata","metadata",metadata,"metadataCode",code);
    }
    static void ProbeAclCheck(){bool absent=true;foreach(string path in Targets){bool dir=Directory.Exists(path);FileSystemSecurity s=dir?(FileSystemSecurity)Directory.GetAccessControl(path,AccessControlSections.Access):File.GetAccessControl(path,AccessControlSections.Access);foreach(FileSystemAccessRule r in s.GetAccessRules(true,true,typeof(SecurityIdentifier)))if(r.IdentityReference.Equals(Sid))absent=false;}Event("probe-acl","ownedSidAceAbsent",absent);if(!absent)Fail("HOST_CLEANUP");}
    static readonly string[,] ControlFiles={${bindings.map(row=>'{'+[row.path,row.sha256,String(row.bytes)].map(value=>JSON.stringify(value)).join(',')+'}').join(',')}};
    static void VerifyControlBindings(){for(int i=0;i<ControlFiles.GetLength(0);i++){string p=Canonical(Path.Combine(Install,ControlFiles[i,0].Replace('/','\\\\')));var stream=PinFile(p);if(stream.Length!=Convert.ToInt64(ControlFiles[i,2])||Digest(stream)!=ControlFiles[i,1])Fail("HOST_INTEGRITY");}}
    [DllImport("advapi32.dll",SetLastError=true)]static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
    [DllImport("advapi32.dll",SetLastError=true)]static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,uint size,out uint returned);
    [DllImport("kernel32.dll",SetLastError=true)]static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool result);
    static int TokenQueryError(){return Marshal.GetLastWin32Error();}
    static int TokenNumber(IntPtr token,int kind){IntPtr value=Marshal.AllocHGlobal(4);try{uint returned;Check(GetTokenInformation(token,kind,value,4,out returned));Check(returned==4);return Marshal.ReadInt32(value);}finally{Marshal.FreeHGlobal(value);}}
    static SecurityIdentifier TokenUser(IntPtr token){uint size;bool first=GetTokenInformation(token,1,IntPtr.Zero,0,out size);int firstError=TokenQueryError();if(first||firstError!=122||size<8||size>1024)Fail("HOST_CONTROL_TOKEN");IntPtr value=Marshal.AllocHGlobal((int)size);try{uint returned;Check(GetTokenInformation(token,1,value,size,out returned));if(returned>size||returned<8)Fail("HOST_CONTROL_TOKEN");return new SecurityIdentifier(Marshal.ReadIntPtr(value));}finally{Marshal.FreeHGlobal(value);}}
    static void VerifyOrdinaryControlToken(IntPtr process){IntPtr token=IntPtr.Zero;try{Check(OpenProcessToken(process,8,out token));bool inJob;Check(IsProcessInJob(process,Job,out inJob));int app=TokenNumber(token,29),elevated=TokenNumber(token,20);bool sameUser;using(var identity=WindowsIdentity.GetCurrent()){sameUser=TokenUser(token).Equals(identity.User);}if(app!=0||elevated!=0||!inJob||!sameUser)Fail("HOST_CONTROL_TOKEN");Event("control-token","appContainer",false,"inJob",true,"isElevated",false,"sameUserVerified",true,"tokenVerified",true);}finally{Close(ref token);}}
`);
 source=once(source,'VerifyRuntime();GrantCodeRoots();RuntimeAcl(false);Prepared=true;','VerifyRuntime();VerifyControlBindings();GrantCodeRoots();ProbeTarget(true);RuntimeAcl(false);Prepared=true;');
 source=once(source,'worker=Path.Combine(Install,IsMineru?"python-core/desensitizer_core/mineru_worker.py":"python-core/desensitizer_core/sidecar_worker.py");','worker=ProbePath();');
 source=once(source,'Check(UpdateProcThreadAttribute(list,0,new IntPtr(0x20009),caps,new IntPtr(Marshal.SizeOf(capability)),IntPtr.Zero,IntPtr.Zero));','// Fixed ordinary-token diagnostic: SECURITY_CAPABILITIES is intentionally absent.');
 source=once(source,'Check(AssignProcessToJobObject(Job,pi.process));assigned=true;Process=pi.process;pi.process=IntPtr.Zero;','Check(AssignProcessToJobObject(Job,pi.process));assigned=true;VerifyOrdinaryControlToken(pi.process);Process=pi.process;pi.process=IntPtr.Zero;');
 source=once(source,'Prepared=true;Event("prepared","jobId",JobId,"sid",Sid.Value);','Prepared=true;Event("prepared","jobId",JobId,"sid",Sid.Value,"nativeParentIntegrityVerified",true);');
 source=once(source,'RemoveRuntime();ReleasePins();DeleteProfile();if(Journal!=null)','RemoveRuntime();ProbeAclCheck();ReleasePins();DeleteProfile();if(Journal!=null)');
 source=once(source,'RecoveryTargets();RemoveRuntime();Targets.Clear();ReleasePins();DeleteProfile();','RecoveryTargets();ProbeTarget(false);RemoveRuntime();ProbeAclCheck();Targets.Clear();ReleasePins();DeleteProfile();');
 source=once(source,'if(IsSecret(bytes)){DeliverSecret(bytes);Array.Clear(bytes,0,bytes.Length);continue;}','if(IsSecret(bytes))Fail("HOST_PROTOCOL");');
 source=once(source,'else if(type=="request"||type=="cancel"){','else if(type=="request"||type=="cancel")Fail("HOST_PROTOCOL");\n            else if(false){');
 source=once(source,'else if(type=="host.cleanup"){Keys(d,"protocolVersion","type","jobId");Cleanup();return 0;}','else if(type=="host.probe-read"){ProbeRead(d);}\n            else if(type=="host.cleanup"){Keys(d,"protocolVersion","type","jobId");Cleanup();return 0;}');
 return source;
}
export function buildProbe(){
 mkdirSync(directory,{recursive:true});const sourcePath=join(root,'desktop/native/SidecarHost.cs'),original=readFileSync(sourcePath,'utf8');const committed=spawnSync('git',['show',`${sourceCommit}:desktop/native/SidecarHost.cs`],{cwd:root,encoding:null,windowsHide:true});if(committed.status!==0||sha(committed.stdout)!==sha(readFileSync(sourcePath)))throw Error('PRODUCT_SOURCE_DRIFT');
 const wrapper=readFileSync(join(directory,'torch-token-control.py')),pins=readFileSync(join(root,'artifacts/WB-08/inherited-quiet-20261013/native/MineruIntegrity.cs'));
 const source=join(directory,'TorchTokenControlHost.cs'),integrity=join(directory,'MineruIntegrity.cs');writeFileSync(source,transformHost(original,wrapper));writeFileSync(integrity,pins);
 const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 for(const [name,inputs,target] of [['TorchTokenControlHost.exe',[source,integrity,join(directory,'ProbeMetadata.cs')],'exe'],['ProbeController.dll',[join(directory,'ProbeController.cs'),join(directory,'ProbeMetadata.cs')],'library']]){const r=spawnSync(compiler,['/nologo','/optimize+','/codepage:65001',`/target:${target}`,'/platform:x64','/reference:System.Web.Extensions.dll',`/out:${join(directory,name)}`,...inputs],{encoding:'utf8',windowsHide:true});if(r.status!==0)throw Error(`COMPILE_FAILED ${name}: ${r.stdout} ${r.stderr}`);pinVolatilePeFields(join(directory,name),inputs);}
 const repair=JSON.parse(readFileSync(join(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/repair-contract.json'))),productPins=[...pins.toString().matchAll(/\{"([^"]+)","([a-f0-9]{64})"\}/g)].map(([,path,hash])=>({path,sha256:hash,bytes:readFileSync(join(root,path)).length}));if(productPins.length!==13)throw Error('PRODUCT_PIN_COUNT');
 const assets=['TorchTokenControlHost.exe','ProbeController.dll','torch-token-control.py','runner.ps1','run-probe.cmd','README.txt','ProbeMetadata.cs','ProbeController.cs','TorchTokenControlHost.cs','MineruIntegrity.cs'];
 const torchPaths=['packages/torch/__init__.py',...torchNames.map(leaf=>'packages/torch/lib/'+leaf)];
 const torchPins=torchPaths.map(path=>{const relative='.runtime/mineru-3.4.5-cpu/'+path,b=readFileSync(join(root,relative));return{path:relative,bytes:b.length,sha256:sha(b)}});if(torchPins[0].sha256!=='51f02753e29e0fcedd4250bc54c66435a7f9903b0603778b585d4b2ffa79f6be')throw Error('TORCH_SOURCE_BINDING');
 const contract={schemaVersion:1,purpose:'WB08TorchTokenControl',diagnosticVersion:'v1',controlMode:'ordinary-token',integrityAuthority:'native-parent-original-13pins-and-full-tree',guardSkippedReason:'NORMAL_TOKEN_CONTROL',originalOfflineGuardFullyExecuted:false,osNetworkIsolationVerified:false,osPathIsolationVerified:false,strictSingleVariableComparison:false,productSourceCommit:sourceCommit,baseZipSha256:repair.baseZipSha256,adapterSha256:'c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86',torchSourceSha256:torchPins[0].sha256,productHostSourceSha256:sha(readFileSync(sourcePath)),target:repair.entries.map(e=>({path:e.path,...e.next})),productPins,torchPins,assets:assets.map(path=>{const b=readFileSync(join(directory,path));return{path,bytes:b.length,sha256:sha(b)}}),instrumentation:'ctypes-kernel32-one-call-forwarder',torchImportPassed:false,originalInitializationPassed:false,caseAccessed:false,functionalAcceptance:false,cleanEnvironmentVerified:false,distributionAllowed:false,productionReady:false};
 writeFileSync(join(directory,'probe-contract.json'),JSON.stringify(contract,null,2)+'\n');return contract;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){buildProbe();console.log('Torch-only private probe compiled; no Torch or native profile executed.');}
