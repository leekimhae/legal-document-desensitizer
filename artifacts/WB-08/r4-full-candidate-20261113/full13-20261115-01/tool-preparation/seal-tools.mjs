import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
const [version='']=process.argv.slice(2);if(!/^(?:|-0[2-9])$/u.test(version))throw Error('SNAPSHOT_VERSION');
const a=path.dirname(fileURLToPath(import.meta.url)),snapshot=path.join(a,'prepared-tools-snapshot'+version),sha=b=>createHash('sha256').update(b).digest('hex');fs.mkdirSync(snapshot);
const roots=['r4-full13','r4-full13-review','r4-full13-preview','r4-full13-handoff','r13-control'],rows=[];
for(const name of roots){const sourceRoot=path.resolve('.task-work',name),destination=path.join(snapshot,name);fs.mkdirSync(destination);for(const f of fs.readdirSync(sourceRoot,{withFileTypes:true})){
 if(!f.isFile()||! /\.(?:ps1|mjs|json|py)$/u.test(f.name))continue;const source=path.join(sourceRoot,f.name),bytes=fs.readFileSync(source);fs.writeFileSync(path.join(destination,f.name),bytes,{flag:'wx'});rows.push({source,snapshot:path.join(destination,f.name),bytes:bytes.length,sha256:sha(bytes)});
}}
for(const row of rows)if(sha(fs.readFileSync(row.source))!==row.sha256)throw Error('SOURCE_CHANGED_DURING_SNAPSHOT '+row.source);
const report={run:'full13-20261115-01',status:'PREPARED_TOOL_SOURCE_SNAPSHOT',roots:5,files:rows.length,rows,rootOwnedExternalTools:'Root owns external-tools directory/ZIP and evidence; not part of this top-level tool-source snapshot.',businessActionsByThisAgent:0,vmActionsByThisAgent:0,productStartedByThisAgent:false,gitCommitCreated:false};
fs.writeFileSync(path.join(a,'prepared-tools-manifest'+version+'.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({roots:5,files:rows.length,sourceStable:true,businessActionsByThisAgent:0}));
