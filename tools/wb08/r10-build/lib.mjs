import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,lstatSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
export const REPO=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
export const WORK=join(REPO,'.task-work/r10-build');
export const R9=join(REPO,'.task-work/r9-build/r9-20261114-01');
export const BASE={manifest:'93fe50d480b0d62ba7fc3592b21d32032e513182b6c4bf41c45365e4a7493ffa',main:'13706172f2e3db60c0304d787a32a44a0cbacfc6352818a66275a30f162cad33',MineruHost:'33cd86b4c3ab71c74d2486374ef6118bc9a7fa6ca456b45ba0ded3022bd7815b',SidecarHost:'d2a9f14ab97f4ff56c24023d13f5f92d619bf085cf9c9c479a1c8f6382a670df',preload:'55c822e7da9a0f357ba3e120b0cadaae7118036f3ab16f582c33ff86cf6b9161',html:'70803e2178eeb68f3f8c30fdaca95dc89c000872e18f142f9560940f123762c2'};
export function ensure(value,message){if(!value)throw Error(message);}
export const sha=data=>createHash('sha256').update(data).digest('hex');
export const hash=path=>sha(readFileSync(path));
export const json=path=>JSON.parse(readFileSync(path,'utf8'));
export function relPath(path){ensure(typeof path==='string'&&path!==''&&!path.startsWith('/')&&!path.includes('\\')&&!path.includes(':')&&!path.split('/').some(s=>s==='..'||s==='.'||!s),'UNSAFE_PATH '+path);return path;}
export function inventory(root,relative=''){
 const records=[];
 for(const entry of readdirSync(join(root,relative),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const path=relative?relative+'/'+entry.name:entry.name;relPath(path);const info=lstatSync(join(root,path));ensure(!info.isSymbolicLink(),'SYMLINK '+path);
  if(entry.isDirectory()){ensure(!['node_modules','.runtime','torch-cache','.git','__pycache__'].includes(entry.name),'UNEXPECTED_DIRECTORY '+path);records.push(...inventory(root,path));}
  else{ensure(info.isFile()&&info.size<30_000_000,'UNEXPECTED_SOURCE_FILE '+path);records.push({path,bytes:info.size,sha256:hash(join(root,path))});}
 }
 return records.sort((a,b)=>a.path.localeCompare(b.path));
}
export function changes(before,after){const a=new Map(before.map(x=>[x.path,x])),b=new Map(after.map(x=>[x.path,x]));return [...new Set([...a.keys(),...b.keys()])].sort().filter(p=>JSON.stringify(a.get(p))!==JSON.stringify(b.get(p))).map(path=>({path,before:a.get(path)??null,after:b.get(path)??null}));}
export function requireChanges(before,after,allowed,required=[]){const diff=changes(before,after);for(const x of diff)ensure(allowed.includes(x.path),'UNAUTHORIZED_CHANGE '+x.path);for(const path of required)ensure(diff.some(x=>x.path===path),'EXPECTED_CHANGE_MISSING '+path);return diff;}
export function normalizeDelta(delta){
 ensure(Array.isArray(delta)&&delta.length>0,'REVIEWED_DELTA_REQUIRED');const seen=new Set();
 return delta.map(entry=>{const path=relPath(entry.path);ensure(/^desktop\/(shared|electron|renderer)\/.+\.(ts|tsx|css)$/.test(path),'DESKTOP_SOURCE_ONLY '+path);ensure(!seen.has(path),'DUPLICATE_DELTA '+path);seen.add(path);ensure(/^[a-f0-9]{64}$/.test(entry.before??'')&&/^[a-f0-9]{64}$/.test(entry.after??'')&&entry.before!==entry.after,'EXACT_DELTA_HASH_REQUIRED '+path);return {path,before:entry.before,after:entry.after};});
}
export function applyInventoryDelta(before,delta){const map=new Map(before.map(x=>[x.path,x]));for(const item of delta){ensure(JSON.stringify(map.get(item.path)??null)===JSON.stringify(item.before),'ATTESTED_BASE_INVENTORY_MISMATCH '+item.path);if(item.after)map.set(item.path,item.after);else map.delete(item.path);}return [...map.values()].sort((a,b)=>a.path.localeCompare(b.path));}
export function removeNativePlugin(config){const plugins=config.plugins??[];ensure(plugins.filter(p=>p?.name==='build-native-path-broker').length===1,'EXPECTED_SINGLE_NATIVE_PLUGIN');config.plugins=plugins.filter(p=>p?.name!=='build-native-path-broker');return config;}
export function allowedPayload(path){try{relPath(path);}catch{return false;}return path==='out/main/index.js'||path==='out/renderer/index.html'||/^out\/renderer\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(path);}
export function parsePins(code){const pins=[...code.matchAll(/\{"([^"]+)","([a-f0-9]{64})"\}/g)].map(m=>({path:relPath(m[1]),sha256:m[2]}));ensure(pins.length>0,'NO_COMPILED_PINS');ensure(new Set(pins.map(x=>x.path)).size===pins.length,'DUPLICATE_PINS');return pins;}
export function checkPins(root,pins){for(const pin of pins)ensure(hash(join(root,pin.path))===pin.sha256,'SOURCE_PIN_MISMATCH '+pin.path);}
export function updatePortable(base,files){
 const result=structuredClone(base);ensure(Array.isArray(result.entries),'NO_PORTABLE_ENTRIES');const entries=new Map();for(const entry of result.entries){relPath(entry.path);ensure(!entries.has(entry.path),'DUPLICATE_PORTABLE_ENTRY '+entry.path);entries.set(entry.path,entry);}
 for(const file of files){relPath(file.path);ensure(Number.isSafeInteger(file.bytes)&&file.bytes>=0&&/^[a-f0-9]{64}$/.test(file.sha256),'INVALID_PAYLOAD_METADATA');const previous=entries.get(file.path),role=previous?.role??([...entries.values()].find(e=>e.path.startsWith('out/renderer/assets/')&&e.path.endsWith(file.path.endsWith('.css')?'.css':'.js'))?.role);ensure(role,'NEW_ENTRY_ROLE_UNKNOWN '+file.path);entries.set(file.path,{...(previous??{path:file.path,role}),bytes:file.bytes,sha256:file.sha256});}
 result.entries=[...entries.values()].sort((a,b)=>a.path.localeCompare(b.path));result.declaredEntries=result.entries.length+1;const sum=result.entries.reduce((s,e)=>s+e.bytes,0);let text='';
 for(let i=0;i<15;i++){text=JSON.stringify(result,null,2)+'\n';const size=sum+Buffer.byteLength(text);if(size===result.declaredBytes)return {manifest:result,text};result.declaredBytes=size;}throw Error('PORTABLE_FIXED_POINT_FAILED');
}
export function cli(argv=process.argv.slice(2)){const out={};for(let i=0;i<argv.length;i+=2){ensure(argv[i]?.startsWith('--')&&argv[i+1]&&!argv[i+1].startsWith('--'),'KEY_VALUE_ARGUMENTS_REQUIRED');out[argv[i].slice(2)]=argv[i+1];}return out;}
export function safeId(id){ensure(/^[A-Za-z0-9][A-Za-z0-9_-]{4,100}$/.test(id??''),'INVALID_UNIQUE_ID');return id;}
