import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {cleanupCommand, digest, run, taskCommand, verifyClosure} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(root, run, 'tools');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const verified = verifyClosure(tools);
const manifest = read(path.join(tools, 'manifest.json'));
const config = read(path.join(tools, 'config.json'));
const diagnose = manifest.files.find(row => row.name === 'diagnose.ps1');
const task = taskCommand(config, verified.manifestSha256, diagnose.sha256);
const scripts = manifest.files.filter(row => row.name.endsWith('.ps1')).map(row => ({
  name:row.name, text:fs.readFileSync(path.join(tools, row.name), 'utf8'),
}));
scripts.push({name:'bootstrap',text:task.bootstrap},{name:'dispatch',text:task.script},
  {name:'cleanup',text:cleanupCommand(config, task)});
const parse = `$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=[Console]::In.ReadToEnd()|ConvertFrom-Json;$parsed=@(foreach($item in $rows){$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($item.text,[ref]$t,[ref]$e);[ordered]@{name=$item.name;parseErrors=$e.Count}});[ordered]@{powershell=$PSVersionTable.PSVersion.ToString();scripts=$parsed}|ConvertTo-Json -Depth 5`;
const parsed = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',
  Buffer.from(parse,'utf16le').toString('base64')], {input:JSON.stringify(scripts),encoding:'utf8',windowsHide:true,timeout:15000});
assert.equal(parsed.status,0,'P2_ELEVENTH_PARSER');
const parser=JSON.parse(parsed.stdout.replace(/^\uFEFF/u,''));
assert.ok(parser.powershell.startsWith('5.1.'));
assert.deepEqual(parser.scripts.map(row=>row.name),scripts.map(row=>row.name));
assert.ok(parser.scripts.every(row=>row.parseErrors===0));

const freeze=(mode)=>{
  const result=spawnSync(process.execPath,[path.join(root,'freeze.mjs'),mode],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr||result.stdout);
  return JSON.parse(result.stdout);
};
const hostOld=freeze('verify');
assert.equal(hostOld.status,'HOST_OLD_PROTECTION_PASS');
const network=freeze('network-check');
assert.match(network.sha256,/^[a-f0-9]{64}$/u);
const proof={run,manifestSha256:verified.manifestSha256,task:task.taskName,
  taskArgumentSha256:digest(task.argument),hostOldFrozen:true,networkFrozen:true,hostOld,network,parser,utc:new Date().toISOString()};
fs.writeFileSync(path.join(root,'host-pre-dispatch.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(proof));
