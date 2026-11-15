// No repository source tree overlay: only exact reviewed files against the frozen R9 source.
import {mkdirSync,cpSync,copyFileSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {REPO,WORK,R9,BASE,ensure,hash,json,inventory,requireChanges,applyInventoryDelta,normalizeDelta,parsePins,checkPins,cli,safeId} from './lib.mjs';
const args=cli(),id=safeId(args.id),target=join(WORK,id),frozen=join(R9,'source');
ensure(args.delta&&args.overlay,'REVIEWED_DELTA_AND_OVERLAY_ARGUMENTS_REQUIRED');
const deltaPath=resolve(args.delta),overlay=resolve(args.overlay),delta=normalizeDelta(json(deltaPath));
const buildTargets=(args.targets??'main,renderer').split(',');ensure(buildTargets.length>0&&new Set(buildTargets).size===buildTargets.length&&buildTargets.every(x=>['main','renderer'].includes(x)),'MAIN_RENDERER_TARGETS_ONLY');
ensure(!existsSync(target),'BUILD_DIRECTORY_ALREADY_EXISTS');
const previousFreeze=json(join(R9,'freeze.json')),previousBuild=json(join(R9,'build-verified.json'));
ensure(hash(join(R9,'freeze.json'))===previousBuild.freezeSha256,'R9_FREEZE_EVIDENCE_CHANGED');
ensure(hash(join(R9,'new-便携清单.json'))===BASE.manifest,'DEPLOYED_R9_MANIFEST_CHANGED');
const expected=applyInventoryDelta(previousFreeze.inputs,previousBuild.sourceDelta),baseline=inventory(frozen);requireChanges(expected,baseline,[]);ensure(baseline.length===315,'FROZEN_SOURCE_FILE_COUNT_CHANGED');
for(const name of ['MineruHost','SidecarHost'])ensure(hash(join(frozen,'out/native',name+'.exe'))===BASE[name],'FROZEN_R9_HOST_CHANGED '+name);
const overlayFiles=inventory(overlay);ensure(overlayFiles.length===delta.length,'OVERLAY_HAS_UNREVIEWED_FILES');
for(const file of delta){ensure(hash(join(frozen,file.path))===file.before,'REVIEWED_BASE_HASH_MISMATCH '+file.path);ensure(hash(join(overlay,file.path))===file.after,'REVIEWED_OVERLAY_HASH_MISMATCH '+file.path);}
ensure(overlayFiles.every(x=>delta.some(d=>d.path===x.path)),'OVERLAY_PATHS_DIFFER_FROM_REVIEW');
mkdirSync(target,{recursive:true});const source=join(target,'source');cpSync(frozen,source,{recursive:true,errorOnExist:true,force:false});
for(const file of delta)copyFileSync(join(overlay,file.path),join(source,file.path));
const inputs=inventory(source);requireChanges(baseline,inputs,delta.map(x=>x.path),delta.map(x=>x.path));
const pinEvidence=['MineruIntegrity.cs','SidecarIntegrity.cs'].map(host=>{const pins=parsePins(readFileSync(join(source,'out/native',host),'utf8'));checkPins(source,pins);return {host,pins};});ensure(pinEvidence.reduce((n,x)=>n+x.pins.length,0)===70,'EXPECTED_70_SOURCE_PINS');
const git=spawnSync('git',['rev-parse','HEAD'],{cwd:REPO,encoding:'utf8',windowsHide:true});ensure(git.status===0,'GIT_PROVENANCE_FAILED');
const record={schemaVersion:1,id,createdUtc:new Date().toISOString(),repoHead:git.stdout.trim(),baselineRoot:frozen,source,buildTargets,reviewedDeltaSha256:hash(deltaPath),approvedOverlays:delta,baseline,inputs,baselineIdentity:BASE,pinEvidence,priorEvidence:{freezeSha256:hash(join(R9,'freeze.json')),buildSha256:hash(join(R9,'build-verified.json'))},excluded:['all unreviewed root checkout source','Native and Python rebuilds','runtime and models','preload build']};
writeFileSync(join(target,'freeze.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({id,source,files:inputs.length,overlays:delta.map(x=>x.path),buildTargets,freezeSha256:hash(join(target,'freeze.json'))}));
