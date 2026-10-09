// Execution evidence utility. Generated output names are enumerated from disk,
// never inherited from a prior candidate's hashed chunk names.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
export async function captureInventory(repo=root){
  const prior=join(repo,'artifacts/WB-06/candidate-81b5a959-f114-40f3-9ac5-188314433a02');
  const fixed=[...new Set([...Object.keys(await json(join(prior,'sources-before.json'))),
    ...Object.keys((await json(join(prior,'sources-supplement-before.json'))).entries),
    '.npmrc','python-core/requirements-markitdown.lock','python-core/requirements-mineru.lock'])].filter(path=>!path.startsWith('out/'));
  const modules=['desktop','python-core','tests','tools','contracts','templates','demo','references'];
  const git=args=>{const row=spawnSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});assert.equal(row.error,undefined);assert.equal(row.status,0,row.stderr);return row.stdout.split('\0').filter(Boolean);};
  const sources=[...git(['ls-files','-z','--',...modules]),...git(['ls-files','--others','--exclude-standard','-z','--',...modules])];
  const payload=[];
  async function walk(path){for(const entry of await readdir(join(repo,path),{withFileTypes:true})){
    const next=`${path}/${entry.name}`;
    if(entry.isDirectory())await walk(next);else{assert.equal(entry.isFile(),true,`unexpected generated entry ${next}`);payload.push(next);}
  }}
  for(const path of ['out/main','out/preload','out/renderer'])await walk(path);
  for(const entry of await readdir(join(repo,'out/native'),{withFileTypes:true}))if(entry.isFile()&&/\.exe$/i.test(entry.name))payload.push(`out/native/${entry.name}`);
  const paths=[...new Set([...fixed,...sources,...payload])].sort();
  return Object.fromEntries(await Promise.all(paths.map(async path=>[path,sha(await readFile(join(repo,path)))])));
}
if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)){
  const map=await captureInventory();console.log(JSON.stringify({mode:'read-only-current-inventory',sourceCount:Object.keys(map).length,inventorySha256:sha(JSON.stringify(map)),generatedPayloadCount:Object.keys(map).filter(p=>p.startsWith('out/')).length}));
}
