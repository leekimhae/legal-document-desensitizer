import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compose as compose17,derivedHost as derivedHost17,guestProtection as protection17,protectedAbsentRoots,
  candidate,installPins,releaseProtection,sha,json,read,pin} from '../r4-round18-20261122-17/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,candidate,installPins,releaseProtection,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun17=path.resolve(root,'../r4-round18-20261122-17');
const previous=read(path.join(priorRun17,'manifest.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun17,'state',branch,name))));
export const guestProtection={
  ...protection17,
  additionalRoots:[...protection17.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection17.files,...priorRunPins],
};
const rebind=source=>source.replaceAll('20261122-17','20261122-18');

export function compose(scan) {
  const files=compose17(scan);
  const priorConfig=JSON.parse(files.get('runner-config.json'));
  files.delete('runner-config.json');
  for(const [name,data] of files){
    if(name.endsWith('.ps1')||name==='run-config.json'||name==='版本与素材清单.json'){
      files.set(name,Buffer.from(rebind(data.toString('utf8'))));
    }
  }
  files.set('runner.ps1',fs.readFileSync(path.join(root,'src/runner.ps1')));
  files.set('runner-config.json',json({...priorConfig,run:p.run,guestRoot:p.guestRoot,outputRoot:p.outputRoot,
    protection:guestProtection,files:[...files].map(([name,data])=>({name,...pin(data)}))}));
  return files;
}

export function derivedHost() {
  const files=new Map([...derivedHost17()].map(([name,data])=>[name,Buffer.from(rebind(data.toString('utf8')))]));
  const auditor='auditors/audit-current-step03.mjs';
  files.set(auditor,fs.readFileSync(path.join(root,auditor)));
  return files;
}
