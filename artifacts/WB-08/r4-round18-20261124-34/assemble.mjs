import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compose as compose33,derivedHost as derivedHost33,guestProtection as protection33,protectedAbsentRoots,
  candidate,installPins,releaseProtection,sha,json,read,pin} from '../r4-round18-20261124-33/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,candidate,installPins,releaseProtection,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun33=path.resolve(root,'../r4-round18-20261124-33');
const previous=read(path.join(priorRun33,'manifest.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json','cooperative-close.json','cooperative-dismiss.json',
    'cooperative-close-task.xml','cooperative-close-task-cleanup.json','cooperative-dismiss-task.xml',
    'cooperative-dismiss-task-cleanup.json','final-readback.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun33,'state',branch,name))));
export const guestProtection={
  ...protection33,
  additionalRoots:[...protection33.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection33.files,...priorRunPins],
};
const rebind=source=>Buffer.from(source.toString('utf8').replaceAll('20261124-33','20261124-34'));

export function compose(scan) {
  const files=compose33(scan);
  const priorConfig=JSON.parse(files.get('runner-config.json'));
  files.delete('runner-config.json');
  for(const [name,data] of files){
    if(name.endsWith('.ps1')||name==='run-config.json'||name==='版本与素材清单.json'){
      files.set(name,rebind(data));
    }
  }
  for(const name of ['preview-ui.ps1','fault.ps1']){
    files.set(name,fs.readFileSync(path.join(root,'payload/runner',name)));
  }
  for(const name of ['native-dialog.cs','create-dialog.ps1','runner.ps1']){
    files.set(name,fs.readFileSync(path.join(root,'src',name)));
  }
  files.set('runner-config.json',json({...priorConfig,run:p.run,guestRoot:p.guestRoot,outputRoot:p.outputRoot,
    steps:p.steps,timing:p.timing,protection:guestProtection,files:[...files].map(([name,data])=>({name,...pin(data)}))}));
  return files;
}

export function derivedHost() {
  return new Map([...derivedHost33()].map(([name,data])=>[name,rebind(data)]));
}
