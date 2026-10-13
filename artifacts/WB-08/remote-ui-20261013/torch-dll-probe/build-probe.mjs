import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pinVolatilePeFields} from '../../../../tools/windows/pin-pe-volatile.mjs';
export const directory=dirname(fileURLToPath(import.meta.url)),root=resolve(directory,'../../../..'),sourceCommit='e51b9c7b851629e024192df327c85ce16019ff7a';
export function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function once(text,from,to){if(text.split(from).length!==2)throw Error('SOURCE_TRANSFORM_BINDING');return text.replace(from,to);}
export function transformHost(original,wrapper){
 let source=original;
 source=once(source,'    static readonly bool IsMineru = SidecarIntegrity.Engine == "mineru";',`    static readonly bool IsMineru = SidecarIntegrity.Engine == "mineru";
    static string ProbePath(){return Canonical(Path.Combine(Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location),"torch-dll-probe.py"));}
    static void ProbeTarget(bool verify){string p=ProbePath();if(verify)VerifyFile(p,"${sha(wrapper)}",${wrapper.length});else {PinFile(p);Target(p);}}
    static void ProbeRead(Dictionary<string,object> d){
        Keys(d,"protocolVersion","type","jobId");if(JobId==null||!Exited||Text(d,"jobId")!=JobId)Fail("HOST_STATE");object metadata=null;string code=null;
        try{string p=Canonical(Path.Combine(ProfileDirectory,"Temp","WB08-torch-dll.json"));using(var h=PinOne(p,false))using(var stream=new FileStream(h,FileAccess.Read)){
            if(stream.Length<2||stream.Length>8192)throw new InvalidOperationException();byte[] bytes=new byte[(int)stream.Length];Exact(stream,bytes,0,bytes.Length);metadata=Wb08Probe.ProbeMetadata.Validate(StrictJson(bytes));}}
        catch{code="PROBE_METADATA_UNAVAILABLE";}Event("probe-metadata","metadata",metadata,"metadataCode",code);
    }
    static void ProbeAclCheck(){bool absent=true;foreach(string path in Targets){bool dir=Directory.Exists(path);FileSystemSecurity s=dir?(FileSystemSecurity)Directory.GetAccessControl(path,AccessControlSections.Access):File.GetAccessControl(path,AccessControlSections.Access);foreach(FileSystemAccessRule r in s.GetAccessRules(true,true,typeof(SecurityIdentifier)))if(r.IdentityReference.Equals(Sid))absent=false;}Event("probe-acl","ownedSidAceAbsent",absent);if(!absent)Fail("HOST_CLEANUP");}
`);
 source=once(source,'VerifyRuntime();GrantCodeRoots();RuntimeAcl(false);Prepared=true;','VerifyRuntime();GrantCodeRoots();ProbeTarget(true);RuntimeAcl(false);Prepared=true;');
 source=once(source,'worker=Path.Combine(Install,IsMineru?"python-core/desensitizer_core/mineru_worker.py":"python-core/desensitizer_core/sidecar_worker.py");','worker=ProbePath();');
 source=once(source,'RemoveRuntime();ReleasePins();DeleteProfile();if(Journal!=null)','RemoveRuntime();ProbeAclCheck();ReleasePins();DeleteProfile();if(Journal!=null)');
 source=once(source,'RecoveryTargets();RemoveRuntime();Targets.Clear();ReleasePins();DeleteProfile();','RecoveryTargets();ProbeTarget(false);RemoveRuntime();ProbeAclCheck();Targets.Clear();ReleasePins();DeleteProfile();');
 source=once(source,'if(IsSecret(bytes)){DeliverSecret(bytes);Array.Clear(bytes,0,bytes.Length);continue;}','if(IsSecret(bytes))Fail("HOST_PROTOCOL");');
 source=once(source,'else if(type=="request"||type=="cancel"){','else if(type=="request"||type=="cancel")Fail("HOST_PROTOCOL");\n            else if(false){');
 source=once(source,'else if(type=="host.cleanup"){Keys(d,"protocolVersion","type","jobId");Cleanup();return 0;}','else if(type=="host.probe-read"){ProbeRead(d);}\n            else if(type=="host.cleanup"){Keys(d,"protocolVersion","type","jobId");Cleanup();return 0;}');
 return source;
}
export function buildProbe(){
 mkdirSync(directory,{recursive:true});const sourcePath=join(root,'desktop/native/SidecarHost.cs'),original=readFileSync(sourcePath,'utf8');const committed=spawnSync('git',['show',`${sourceCommit}:desktop/native/SidecarHost.cs`],{cwd:root,encoding:null,windowsHide:true});if(committed.status!==0||sha(committed.stdout)!==sha(readFileSync(sourcePath)))throw Error('PRODUCT_SOURCE_DRIFT');
 const wrapper=readFileSync(join(directory,'torch-dll-probe.py')),pins=readFileSync(join(root,'artifacts/WB-08/inherited-quiet-20261013/native/MineruIntegrity.cs'));
 const source=join(directory,'TorchProbeHost.cs'),integrity=join(directory,'MineruIntegrity.cs');writeFileSync(source,transformHost(original,wrapper));writeFileSync(integrity,pins);
 const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 for(const [name,inputs,target] of [['TorchProbeHost.exe',[source,integrity,join(directory,'ProbeMetadata.cs')],'exe'],['ProbeController.dll',[join(directory,'ProbeController.cs'),join(directory,'ProbeMetadata.cs')],'library']]){const r=spawnSync(compiler,['/nologo','/optimize+','/codepage:65001',`/target:${target}`,'/platform:x64','/reference:System.Web.Extensions.dll',`/out:${join(directory,name)}`,...inputs],{encoding:'utf8',windowsHide:true});if(r.status!==0)throw Error(`COMPILE_FAILED ${name}: ${r.stdout} ${r.stderr}`);pinVolatilePeFields(join(directory,name),inputs);}
 const repair=JSON.parse(readFileSync(join(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/repair-contract.json'))),productPins=[...pins.toString().matchAll(/\{"([^"]+)","([a-f0-9]{64})"\}/g)].map(([,path,hash])=>({path,sha256:hash,bytes:readFileSync(join(root,path)).length}));if(productPins.length!==13)throw Error('PRODUCT_PIN_COUNT');
 const assets=['TorchProbeHost.exe','ProbeController.dll','torch-dll-probe.py','runner.ps1','run-probe.cmd','README.txt','ProbeMetadata.cs','ProbeController.cs','TorchProbeHost.cs','MineruIntegrity.cs'];
 const torchPaths=['packages/torch/__init__.py',...['c10.dll','libiomp5md.dll','libiompstubs5md.dll','shm.dll','torch_cpu.dll','torch_global_deps.dll','torch_python.dll','torch.dll','uv.dll'].map(leaf=>'packages/torch/lib/'+leaf)];
 const torchPins=torchPaths.map(path=>{const relative='.runtime/mineru-3.4.5-cpu/'+path,b=readFileSync(join(root,relative));return{path:relative,bytes:b.length,sha256:sha(b)}});if(torchPins[0].sha256!=='51f02753e29e0fcedd4250bc54c66435a7f9903b0603778b585d4b2ffa79f6be')throw Error('TORCH_SOURCE_BINDING');
 const contract={schemaVersion:1,purpose:'WB08TorchDllProbe',productSourceCommit:sourceCommit,baseZipSha256:repair.baseZipSha256,adapterSha256:'c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86',torchSourceSha256:torchPins[0].sha256,productHostSourceSha256:sha(readFileSync(sourcePath)),target:repair.entries.map(e=>({path:e.path,...e.next})),productPins,torchPins,assets:assets.map(path=>{const b=readFileSync(join(directory,path));return{path,bytes:b.length,sha256:sha(b)}}),instrumentation:'ctypes-kernel32-one-call-forwarder',torchImportPassed:false,originalInitializationPassed:false,caseAccessed:false,functionalAcceptance:false,cleanEnvironmentVerified:false,distributionAllowed:false,productionReady:false};
 writeFileSync(join(directory,'probe-contract.json'),JSON.stringify(contract,null,2)+'\n');return contract;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){buildProbe();console.log('Torch-only private probe compiled; no Torch or native profile executed.');}
