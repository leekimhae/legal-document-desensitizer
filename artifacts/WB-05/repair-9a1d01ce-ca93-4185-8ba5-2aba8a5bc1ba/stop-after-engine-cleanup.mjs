import assert from 'node:assert/strict';
import {copyFileSync,existsSync,readFileSync,watch,writeFileSync} from 'node:fs';
const dir='artifacts/WB-05/repair-9a1d01ce-ca93-4185-8ba5-2aba8a5bc1ba/';
const path='artifacts/WB-05/final-full-regression-9a1d01ce-ca93-4185-8ba5-2aba8a5bc1ba.log';
const current=JSON.parse(readFileSync('artifacts/WB-05/final-acceptance.json'));
assert.equal(current.runId,'9a1d01ce-ca93-4185-8ba5-2aba8a5bc1ba');assert.equal(current.status,'running');
const root='C:\\Users\\29628\\AppData\\Local\\Temp\\wb05-final-temp-uLOMJM';
assert.equal(JSON.parse(readFileSync('artifacts/WB-05/isolated-final-launch.json')).tempRoot,root);
let stopped=false,watcher;
function check(){
 if(stopped)return;
 const log=readFileSync(path,'utf8');
 const line=log.split(/\r?\n/u).find(row=>/^\s*集成\/case-engine-integration\.test\.mjs: \d+\/\d+ cases,/u.test(row));
 if(!line)return;
 stopped=true;
 for(const [from,to] of [['artifacts/WB-05/final-acceptance.json','formal-before-controlled-stop.json'],['artifacts/T09.1/full-regression-acceptance.json','full-before-controlled-stop.json']])copyFileSync(from,dir+to);
 copyFileSync(path,dir+'full-regression-before-controlled-stop.log');
 writeFileSync(dir+'controlled-stop.json',JSON.stringify({runId:current.runId,pid:26448,parentPid:5276,at:new Date().toISOString(),engineResult:line.trim(),reason:'A new empty torchinductor cache remains in the private temp root; retain this run as incomplete and fix explicit test-cache ownership before a fresh run.',sourceEdited:false,tempRoot:root,cachePresent:existsSync(root+'\\torchinductor_29628')},null,2)+'\n');
 process.kill(26448);watcher?.close();clearInterval(timer);console.log(line.trim());
}
const timer=setInterval(check,1000);watcher=watch(path,check);check();
