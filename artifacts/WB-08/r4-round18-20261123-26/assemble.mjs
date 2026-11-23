import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compose as compose25,derivedHost as derivedHost25,guestProtection as protection25,protectedAbsentRoots,
  candidate,installPins,releaseProtection,sha,json,read,pin} from '../r4-round18-20261123-25/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,candidate,installPins,releaseProtection,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun25=path.resolve(root,'../r4-round18-20261123-25');
const previous=read(path.join(priorRun25,'manifest.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun25,'state',branch,name))));
export const guestProtection={
  ...protection25,
  additionalRoots:[...protection25.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection25.files,...priorRunPins],
};
const rebind=source=>source.replaceAll('20261123-25','20261123-26');

export function compose(scan) {
  const files=compose25(scan);
  const priorConfig=JSON.parse(files.get('runner-config.json'));
  files.delete('runner-config.json');
  for(const [name,data] of files){
    if(name.endsWith('.ps1')||name==='run-config.json'||name==='版本与素材清单.json'){
      files.set(name,Buffer.from(rebind(data.toString('utf8'))));
    }
  }
  const overlays=['review-ui.ps1','fault.ps1','step4-ui.ps1','step04-manual-plan.ps1',
    'step04-manual-apply.ps1','step04-manual-revoke.ps1'];
  for(const name of overlays){
    files.set(name,fs.readFileSync(path.join(root,'payload/runner',name)));
  }
  files.set('runner.ps1',fs.readFileSync(path.join(root,'src/runner.ps1')));
  files.set('runner-config.json',json({...priorConfig,run:p.run,guestRoot:p.guestRoot,outputRoot:p.outputRoot,
    steps:p.steps,protection:guestProtection,files:[...files].map(([name,data])=>({name,...pin(data)}))}));
  return files;
}

export function derivedHost() {
  return new Map([...derivedHost25()].map(([name,data])=>[name,Buffer.from(rebind(data.toString('utf8')))]));
}
