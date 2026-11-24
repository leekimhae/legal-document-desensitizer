import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compose as compose36,derivedHost as derivedHost36,guestProtection as protection36,protectedAbsentRoots,
  candidate,installPins,releaseProtection,sha,json,read,pin} from '../r4-round18-20261124-36/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,candidate,installPins,releaseProtection,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun36=path.resolve(root,'../r4-round18-20261124-36');
const previous=read(path.join(priorRun36,'manifest.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json','startup-workspace-recovery.json',
    'administrative-readback.json','final-readback.json','publication-v1-verified-pins.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun36,'state',branch,name))));
export const guestProtection={
  ...protection36,
  additionalRoots:[...protection36.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection36.files,...priorRunPins],
};
const rebind=source=>Buffer.from(source.toString('utf8').replaceAll('20261124-36','20261124-37'));

export function compose(scan) {
  const files=compose36(scan);
  const priorConfig=JSON.parse(files.get('runner-config.json'));
  files.delete('runner-config.json');
  for(const [name,data] of files){
    if(name.endsWith('.ps1')||name==='run-config.json'||name==='版本与素材清单.json'){
      files.set(name,rebind(data));
    }
  }
  for(const name of ['later-ui.ps1','fault.ps1']){
    files.set(name,fs.readFileSync(path.join(root,'payload/runner',name)));
  }
  files.set('runner-config.json',json({...priorConfig,run:p.run,guestRoot:p.guestRoot,outputRoot:p.outputRoot,
    steps:p.steps,timing:p.timing,protection:guestProtection,files:[...files].map(([name,data])=>({name,...pin(data)}))}));
  return files;
}

export function derivedHost() {
  return new Map([...derivedHost36()].map(([name,data])=>[name,rebind(data)]));
}
