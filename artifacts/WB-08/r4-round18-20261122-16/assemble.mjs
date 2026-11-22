import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compose as compose15,derivedHost as derivedHost15,guestProtection as protection15,protectedAbsentRoots,
  candidate,installPins,releaseProtection,sha,json,read,pin} from '../r4-round18-20261122-15/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,candidate,installPins,releaseProtection,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun15=path.resolve(root,'../r4-round18-20261122-15');
export const repairRoot=path.resolve(root,'../paddle-20261122-09-acl-repair');
export const repairFiles=['repair.json','recover.json','cleanup.json','task.xml'];
const repairGuest='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\candidate09-acl-repair-20261122-01';
const previous=read(path.join(priorRun15,'manifest.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun15,'state',branch,name))));
const repairPins=repairFiles.map(name=>guestPin(repairGuest,name,path.join(repairRoot,name)));
export const guestProtection={
  ...protection15,
  additionalRoots:[...protection15.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection15.files,...priorRunPins,...repairPins],
};
const rebind=source=>source.replaceAll('20261122-15','20261122-16');

export function compose() {
  const files=compose15();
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
  return new Map([...derivedHost15()].map(([name,data])=>[name,Buffer.from(rebind(data.toString('utf8')))]));
}
