import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {prepareDeployment} from './build.mjs';
import {action} from './driver.mjs';
import {networkAction} from './local-tools/network.mjs';
import {root,json} from './assemble.mjs';
let calls=0;
const forbidden=()=>{calls++;throw Error('LOCAL_PREFLIGHT_ATTEMPTED_TRANSPORT');};
const deps={broker:forbidden,factory:forbidden,transportFactory:forbidden};
const {manifest,manifestSha256,runnerEntry}=await prepareDeployment();
const network=await networkAction('preflight',deps),main=await action('preflight',deps);
assert.equal(main.manifestSha256,manifestSha256);assert.equal(network.manifestSha256,manifestSha256);
assert.equal(calls,0);assert.equal(main.vmActions+network.vmActions,0);
const receipt={kind:'LOCAL_PREPARATION_ONLY',run:manifest.run,manifestSha256,network,main,closeout:manifest.archive,runnerEntry,
  transportFactoryOrBrokerCalls:calls,vmActions:0,authorizationPresent:fs.existsSync(path.join(root,'authorization.json')),statePresent:fs.existsSync(path.join(root,'state'))};
assert(!receipt.authorizationPresent&&!receipt.statePresent);
if(process.argv[2]==='record'){
 const f=path.join(root,'local-preflight.json'),data=json(receipt);
 if(fs.existsSync(f))assert(fs.readFileSync(f).equals(data));else fs.writeFileSync(f,data,{flag:'wx'});
}
console.log(JSON.stringify(receipt));

