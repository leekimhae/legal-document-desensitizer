import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const stop=name=>(...args)=>{process.stderr.write('FORBIDDEN_BOUNDARY '+name);throw Error('FORBIDDEN_BOUNDARY '+name)};
for(const name of ['writeFileSync','mkdirSync','copyFileSync','renameSync','unlinkSync','rmSync','appendFileSync'])fs[name]=stop(name);
const open=fs.openSync;fs.openSync=(file,flags,...args)=>{if(flags!=='r'&&flags!==0)return stop('open-write')();return open(file,flags,...args)};
for(const name of ['spawnSync','spawn','execSync','exec','execFile','execFileSync','fork'])cp[name]=stop(name);
const read=fs.readFileSync;fs.readFileSync=(file,...args)=>{if(String(file).includes('VMs')||String(file).includes('guest-connection'))return stop('credential-read')();return read(file,...args)};syncBuiltinESMExports();