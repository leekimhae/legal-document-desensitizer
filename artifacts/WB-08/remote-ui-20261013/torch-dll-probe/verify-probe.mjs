import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {directory,root,sha} from './build-probe.mjs';
const checks=[];
for(const [name,exe,args] of [
 ['native-controller-green',process.execPath,['--test',join(directory,'tests/probe.test.mjs')]],
 ['python-final-green',join(root,'.runtime/python/python.exe'),['-I','-B',join(directory,'tests/test_torch_dll_probe.py')]],
]){
 const r=spawnSync(exe,args,{encoding:'utf8',windowsHide:true,timeout:60000});const output=(r.stdout??'')+(r.stderr??'');const log=join(directory,'tests',name+'.log');writeFileSync(log,output);checks.push({name,exitCode:r.status,logSha256:sha(readFileSync(log))});if(r.error||r.status!==0)throw Error(`CHECK_FAILED ${name}`);
}
const packed=spawnSync(join(root,'.runtime/python/python.exe'),['-I','-B',join(directory,'package-probe.py')],{encoding:'utf8',windowsHide:true,timeout:30000});writeFileSync(join(directory,'tests/package-green.log'),(packed.stdout??'')+(packed.stderr??''));if(packed.error||packed.status!==0)throw Error('PACKAGE_FAILED');const zip=JSON.parse(packed.stdout);
const contract=JSON.parse(readFileSync(join(directory,'probe-contract.json')));
const priorPath=join(directory,'../diagnostics/stage-probe-result/receipt.json');
const priorEvidence={path:'diagnostics/stage-probe-result/receipt.json',sha256:sha(readFileSync(priorPath)),runId:'429a197efd094f07ab08df391a82eab3',stage:'import-torch',errorKind:'OSError',errno:22,winerror:1114};
const handoff={schemaVersion:1,purpose:'WB08TorchDllProbeHandoff',atUtc:new Date().toISOString(),productSourceCommit:contract.productSourceCommit,baseZipSha256:contract.baseZipSha256,contractSha256:sha(readFileSync(join(directory,'probe-contract.json'))),priorEvidence,checks,nativeControllerTests:14,pythonMetadataTests:21,compilationConfirmed:true,actualNativeProfileRun:false,actualLocalTorchImportRun:false,actualLocalOcrRun:false,modelInitializationRun:false,scope:'Compilation, synthetic no-request Torch-only controller, bounded native metadata-file read, Python one-call forwarder/LastError/privacy, preflight and package identity only.',instrumentation:contract.instrumentation,...zip,assets:contract.assets,target:contract.target,productPins:contract.productPins,torchPins:contract.torchPins,torchImportPassed:false,originalInitializationPassed:false,caseAccessed:false,functionalAcceptance:false,cleanEnvironmentVerified:false,distributionAllowed:false,productionReady:false,ownedDiagnosticCleanupVerified:false,globalCleanupVerified:false};
writeFileSync(join(directory,'../torch-dll-probe-handoff.json'),JSON.stringify(handoff,null,2)+'\n');console.log(JSON.stringify({checks:checks.map(({name,exitCode})=>({name,exitCode})),...zip}));
