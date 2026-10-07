import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isAbsolute,relative,resolve} from 'node:path';
import pins from './historical-v1-pins.json' with {type:'json'};
export const HISTORICAL_V1_PINS=pins;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digestSets=new Map();
function frozenDigests(repo){
 const key=resolve(repo);if(!digestSets.has(key)){
  const digests=new Set(Object.values(pins.receipts));
  const visit=value=>{if(typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value))digests.add(value);
   else if(value&&typeof value==='object')for(const child of Object.values(value))visit(child);};
  for(const path of Object.keys(pins.receipts))visit(readFrozenV1Receipt(path,repo).value);
  digestSets.set(key,digests);
 }return digestSets.get(key);
}
export function verifyPinnedV1ArtifactBytes(bytes,expected,repo=process.cwd()){
 if(!frozenDigests(repo).has(expected))throw Error('historical child digest is not bound by a frozen receipt');
 if(sha(bytes)!==expected)throw Error('historical child digest mismatch');return bytes;
}
function admitReceipt(path){if(!Object.hasOwn(pins.receipts,path))throw Error('unregistered historical receipt: '+path);}
export function parsePinnedV1Receipt(path,bytes){
 admitReceipt(path);
 if(sha(bytes)!==pins.receipts[path])throw Error('frozen receipt digest mismatch: '+path);
 return {value:JSON.parse(bytes.toString('utf8')),record:{scope:pins.scope,commit:pins.commit,path,currentSource:false,sha256:pins.receipts[path]}};
}
export function readFrozenV1Receipt(path,repo=process.cwd()){
 admitReceipt(path);return parsePinnedV1Receipt(path,readFrozenV1File(path,repo));
}
// A frozen receipt can reference raw child evidence or the source it measured.
// Resolve only within this checkout and always read the pinned Git object.
export function readFrozenV1File(path,repo=process.cwd()){
 const name=(isAbsolute(path)?relative(resolve(repo),resolve(path)):path).replaceAll('\\','/');
 if(!name||name.split('/').some(part=>!part||part==='.'||part==='..')||name.includes(':')||name.startsWith('-'))throw Error('unsafe frozen path');
 return execFileSync('git',['show',`${pins.commit}:${name}`],{cwd:repo,maxBuffer:32_000_000,windowsHide:true,stdio:['ignore','pipe','pipe']});
}
// Some original child logs were retained outside Git. Admit their exact bytes
// only through a digest in an already pinned receipt; never accept a new hash.
export function readPinnedV1Artifact(path,expected,repo=process.cwd()){
 if(!/^[a-f0-9]{64}$/u.test(expected))throw Error('historical child digest required');
 const full=resolve(repo,path),name=relative(resolve(repo),full).replaceAll('\\','/');
 if(!name||name.split('/').some(part=>!part||part==='.'||part==='..')||!name.startsWith('artifacts/'))throw Error('unsafe historical child path');
 let bytes;try{bytes=readFrozenV1File(name,repo);}catch(error){
  if(error.status!==128||!/exists on disk, but not in|does not exist in/u.test(String(error.stderr)))throw error;
  bytes=readFileSync(full);
 }
 return verifyPinnedV1ArtifactBytes(bytes,expected,repo);
}
export function historicalV1Records(repo=process.cwd()){
 return Object.keys(pins.receipts).map(path=>readFrozenV1Receipt(path,repo).record);
}
export function validHistoricalV1Records(records){
 return Array.isArray(records)&&records.length===Object.keys(pins.receipts).length&&
  Object.keys(pins.receipts).every(path=>records.filter(row=>row.path===path&&row.scope===pins.scope&&row.commit===pins.commit&&
   row.currentSource===false&&row.sha256===pins.receipts[path]).length===1);
}
