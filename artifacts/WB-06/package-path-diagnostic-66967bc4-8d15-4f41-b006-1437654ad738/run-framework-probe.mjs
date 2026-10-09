import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const script=await readFile(join(here,'framework-probe.ps1'),'utf8');
assert.ok([...script].every(c=>c.charCodeAt(0)<128));
const command='[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); & {\n'+script+'\n} -InputPath $env:WB06_DIAG_INPUT -OutputPath $env:WB06_DIAG_OUTPUT';
const child=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-Command',command],{
  windowsHide:true,encoding:'utf8',maxBuffer:1024*1024,
  env:{...process.env,WB06_DIAG_INPUT:join(here,'probe-input.json'),WB06_DIAG_OUTPUT:join(here,'framework-primitives-valid.json')},
});
await writeFile(join(here,'framework-probe.log'),child.stdout+'\n'+child.stderr);
assert.equal(child.error,undefined);assert.equal(child.status,0,child.stderr);assert.equal(child.signal,null);
const receipt=JSON.parse(await readFile(join(here,'framework-primitives-valid.json'),'utf8'));
assert.match(receipt.powershellVersion,/^5\./);assert.match(receipt.environmentVersion,/^4\./);
console.log(JSON.stringify({readOnly:true,formalAcceptance:false,powershell:receipt.powershellVersion,framework:receipt.environmentVersion,
  probes:receipt.probe.map(row=>({length:row.length,attributes:row.attributes,attributesError:row.attributesError?.type,acl:row.acl,aclError:row.aclError?.type}))}));
