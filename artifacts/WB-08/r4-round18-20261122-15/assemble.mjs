import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compose as compose14,derivedHost as derivedHost14,guestProtection as protection14,
  protectedAbsentRoots,releaseProtection as releases14,sha,json,read,pin}
  from '../r4-round18-20261122-14/assemble.mjs';
import * as p from './plan.mjs';

export {protectedAbsentRoots,sha,json,read,pin};
export const root=fileURLToPath(new URL('./',import.meta.url));
export const repo=path.resolve(root,'../../..');
export const priorRun14=path.resolve(root,'../r4-round18-20261122-14');
export const candidateRoot=path.resolve(root,'../paddle-20261122-09');
export const candidate=read(path.join(candidateRoot,'candidate.json'));
export const receiptPath=path.join(candidateRoot,'guest-deployment/verified.json');
export const guestDeploymentRoot='C:\\Users\\Public\\Documents\\WB08-Acceptance\\paddle-20261122-09-deployment';
const previous=read(path.join(priorRun14,'manifest.json'));
const previousRunner=read(path.join(priorRun14,'payload/runner/runner-config.json'));
const guestPin=(guestRoot,name,local)=>({path:path.win32.join(guestRoot,name),...pin(fs.readFileSync(local))});
export const installPins=candidate.pins.map(row=>({...row,path:path.win32.join(p.install,row.path)}));
const priorRunPins=[
  [previous.guestRoot,'main',['result.json','task.xml','cleanup.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']],
].flatMap(([guestRoot,branch,names])=>names.map(name=>
  guestPin(guestRoot,name,path.join(priorRun14,'state',branch,name))));
const deploymentPins=['preflight-verified.json','verified.json'].map(name=>
  guestPin(guestDeploymentRoot,name,path.join(candidateRoot,'guest-deployment',name)));

export const guestProtection={
  ...protection14,
  additionalRoots:[...protection14.additionalRoots,previous.guestRoot,previous.outputRoot,p.networkRoot],
  files:[...protection14.files,...previousRunner.installPins,...priorRunPins,...deploymentPins],
};
const portable=read(path.join(candidateRoot,'candidate-self-check.json')).portableManifest;
export const releaseProtection={
  algorithm:releases14.algorithm,
  manifestPins:[...releases14.manifestPins,{...portable,path:path.win32.join(p.install,portable.path)}],
};

function rebind(source) {
  return source.replaceAll('20261122-14','20261122-15')
    .replaceAll('PaddleCandidate-08','PaddleCandidate-09');
}

export function compose() {
  const prior=compose14();
  const previousConfig=JSON.parse(prior.get('runner-config.json'));
  const config=JSON.parse(rebind(prior.get('run-config.json').toString('utf8')));
  assert.equal(config.install,p.install);
  config.status='PINNED_CANDIDATE_09';
  config.packageIdentitySha256=candidate.pins.find(row=>row.path==='package.json').sha256;
  for(const key of Object.keys(config.digests)) config.digests[key]=candidate.pins.find(row=>row.path===key).sha256;
  prior.delete('runner-config.json');
  prior.set('run-config.json',json(config));
  prior.set('版本与素材清单.json',Buffer.from(rebind(prior.get('版本与素材清单.json').toString('utf8'))));

  for(const [name,data] of prior) {
    if(name.endsWith('.ps1')) prior.set(name,Buffer.from(rebind(data.toString('utf8'))));
  }
  prior.set('runner.ps1',fs.readFileSync(path.join(root,'src/runner.ps1')));
  const files=[...prior].map(([name,data])=>({name,...pin(data)}));
  prior.set('runner-config.json',json({...previousConfig,run:p.run,install:p.install,guestRoot:p.guestRoot,
    outputRoot:p.outputRoot,protection:guestProtection,installPins,releaseProtection,files}));
  return prior;
}

export function derivedHost() {
  return new Map([...derivedHost14()].map(([name,data])=>[name,Buffer.from(rebind(data.toString('utf8')))]));
}
