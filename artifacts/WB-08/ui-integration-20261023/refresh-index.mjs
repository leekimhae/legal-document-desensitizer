import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Run explicitly after adding completed evidence. Never reads the original package or Git HEAD.
const root=dirname(fileURLToPath(import.meta.url)),files=[];
function walk(folder,prefix='') {
  for(const entry of readdirSync(folder,{withFileTypes:true})){
    const name=prefix+entry.name,path=join(folder,entry.name);assert.equal(entry.isSymbolicLink(),false,'linked evidence refused');
    if(entry.isDirectory())walk(path,name+'/');
    else if(name!=='artifact-index.json'){
      assert.ok(lstatSync(path).isFile(),'regular evidence file required');const raw=readFileSync(path);
      files.push({path:name,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex')});
    }
  }
}
walk(root);files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const index={schemaVersion:1,task:'WB08-UI-INTEGRATION-20261023',excludedFromIndex:['artifact-index.json'],
  scopeNotes:'The preserved run-VhmmgG report failures=[] records DOM assertions only; its old-frame screenshots do not count as visual acceptance. Snapshot tests validate fixed evidence consistency, not functional, clean-machine or visual acceptance.',
  totalFiles:files.length,totalBytes:files.reduce((sum,row)=>sum+row.bytes,0),files};
writeFileSync(join(root,'artifact-index.json'),JSON.stringify(index,null,2)+'\n');
console.log(JSON.stringify({indexedFiles:index.totalFiles,indexedBytes:index.totalBytes,indexSelfExcluded:true}));
