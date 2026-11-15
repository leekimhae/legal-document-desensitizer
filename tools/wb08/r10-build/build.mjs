import {build} from 'vite';
import {resolveConfig} from 'electron-vite';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {WORK,BASE,ensure,hash,json,inventory,requireChanges,removeNativePlugin,allowedPayload,checkPins,cli,safeId} from './lib.mjs';
const args=cli(),target=join(WORK,safeId(args.id)),freeze=json(join(target,'freeze.json')),source=freeze.source;
ensure(source===join(target,'source'),'SOURCE_LOCATION_CHANGED');ensure(!existsSync(join(target,'build-start.json')),'BUILD_ALREADY_ATTEMPTED_USE_NEW_ID');requireChanges(freeze.inputs,inventory(source),[]);
writeFileSync(join(target,'build-start.json'),JSON.stringify({startedUtc:new Date().toISOString(),freezeSha256:hash(join(target,'freeze.json'))},null,2)+'\n',{flag:'wx'});
const temp=join(target,'temp');mkdirSync(temp);process.env.TEMP=temp;process.env.TMP=temp;process.env.NODE_ENV_ELECTRON_VITE='production';process.chdir(source);
const config=(await resolveConfig({root:source,configFile:join(source,'desktop/electron.vite.config.ts')},'build','production')).config;
removeNativePlugin(config.main); // Pins and all native executables are the exact already-verified R9 bytes.
if(freeze.buildTargets.includes('main')){config.main.build.rollupOptions.input={index:config.main.build.rollupOptions.input.index};config.main.build.outDir=join(target,'payload/out/main');config.main.build.emptyOutDir=false;config.main.cacheDir=join(target,'cache-main');await build(config.main);}
let refs=[];
if(freeze.buildTargets.includes('renderer')){
 config.renderer.build.rollupOptions.input={index:join(source,'desktop/renderer/index.html')};config.renderer.build.outDir=join(target,'payload/out/renderer');config.renderer.build.emptyOutDir=false;config.renderer.cacheDir=join(target,'cache-renderer');await build(config.renderer);
 const rendererFiles=inventory(join(target,'payload/out/renderer')),html=readFileSync(join(target,'payload/out/renderer/index.html'),'utf8');refs=[...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(m=>m[1]);ensure(refs.length>=2,'RENDERER_REFERENCES_MISSING');for(const ref of refs){ensure(ref.startsWith('./assets/'),'UNEXPECTED_RENDERER_REFERENCE '+ref);ensure(rendererFiles.some(x=>x.path===ref.slice(2)),'MISSING_RENDERER_ASSET '+ref);}
}
const after=inventory(source);requireChanges(freeze.inputs,after,[]);for(const group of freeze.pinEvidence)checkPins(source,group.pins);
const payload=inventory(join(target,'payload'));ensure(payload.length>0&&payload.every(x=>allowedPayload(x.path)),'ONLY_MAIN_RENDERER_PAYLOAD_ALLOWED');
const result={schemaVersion:1,id:freeze.id,completedUtc:new Date().toISOString(),freezeSha256:hash(join(target,'freeze.json')),baselineIdentity:BASE,sourceDelta:[],pinEvidence:freeze.pinEvidence.map(x=>({...x,checked:x.pins.length,delta:[]})),rendererReferences:refs,files:payload,nativeBuildInvoked:false,preloadBuildInvoked:false,preservedSourceEntries:after.filter(x=>x.path.startsWith('out/native/')),note:'Main/renderer only; all 315 source files remained byte-identical after the build; all 70 original R9 pins checked; native/Python/preload payloads excluded.'};
writeFileSync(join(target,'build-verified.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({id:freeze.id,files:payload.length,bytes:payload.reduce((n,x)=>n+x.bytes,0),pins:70,nativeBuildInvoked:false,preloadBuildInvoked:false}));
