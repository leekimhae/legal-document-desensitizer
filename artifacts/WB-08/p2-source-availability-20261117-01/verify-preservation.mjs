import fs from 'node:fs';
import {createHash} from 'node:crypto';
const directory='artifacts/WB-08/p2-source-availability-20261117-01',hash=b=>createHash('sha256').update(b).digest('hex'),read=n=>JSON.parse(fs.readFileSync(directory+'/'+n,'utf8'));
const rows=read('protected-before.json').rows,canonical=read('canonical-before.json');
for(const r of [...rows,...canonical]){const b=fs.readFileSync(r.path);if(b.length!==r.bytes||hash(b)!==r.sha256)throw Error('PROTECTED_CHANGED '+r.path);}
for(const name of ['probe.ps1','transport.mjs'])if(hash(fs.readFileSync('tools/wb08/p2-source-availability/'+name))!==hash(fs.readFileSync(directory+'/tool/'+name)))throw Error('CANONICAL_PROBE_CHANGED');
const data={status:'PASS',checkedUtc:new Date().toISOString(),protectedFiles:rows.length,canonicalFiles:canonical.length,p1Sha256:canonical.find(r=>r.path.endsWith('initial-readiness.ps1')).sha256,guestOldDirectoriesResampled:false,productStarts:0,uiaSamples:0};
fs.writeFileSync(directory+'/protected-after.json',JSON.stringify(data,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(data));
