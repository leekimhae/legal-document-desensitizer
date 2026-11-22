import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compose as compose16,derivedHost as derivedHost16,guestProtection as protection16,protectedAbsentRoots,
  candidate,installPins,releaseProtection,sha,json,read,pin} from '../r4-round18-20261122-16/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,candidate,installPins,releaseProtection,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun16=path.resolve(root,'../r4-round18-20261122-16');
const previous=read(path.join(priorRun16,'manifest.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun16,'state',branch,name))));
export const guestProtection={
  ...protection16,
  additionalRoots:[...protection16.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection16.files,...priorRunPins],
};
const rebind=source=>source.replaceAll('20261122-16','20261122-17');

export function compose(scan) {
  const files=compose16();
  const priorConfig=JSON.parse(files.get('runner-config.json'));
  files.delete('runner-config.json');
  for(const [name,data] of files){
    if(name.endsWith('.ps1')||name==='run-config.json'||name==='版本与素材清单.json'){
      files.set(name,Buffer.from(rebind(data.toString('utf8'))));
    }
  }
  assert(files.has(scan.receipt.path),'R18_MATERIAL_06_MISSING');
  files.set(scan.receipt.path,scan.scanBytes);
  const index=JSON.parse(files.get('版本与素材清单.json'));
  const row=index.materials.find(material=>material.path===scan.receipt.path);
  assert.equal(row.role,'positive');
  Object.assign(row,pin(scan.scanBytes));
  files.set('版本与素材清单.json',json(index));
  files.set('runner.ps1',fs.readFileSync(path.join(root,'src/runner.ps1')));
  files.set('runner-config.json',json({...priorConfig,run:p.run,guestRoot:p.guestRoot,outputRoot:p.outputRoot,
    protection:guestProtection,files:[...files].map(([name,data])=>({name,...pin(data)}))}));
  return files;
}

export function derivedHost() {
  return new Map([...derivedHost16()].map(([name,data])=>[name,Buffer.from(rebind(data.toString('utf8')))]));
}
