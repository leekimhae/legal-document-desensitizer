import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {snapshotTrees,digest} from '../../../tools/wb08/p2-fourth/prepare.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const old=JSON.parse(fs.readFileSync('artifacts/WB-08/p2-fourth-20261117/host-before-original-inputs.json','utf8'));
const roots=[...old.roots,'artifacts/WB-08/p2-fourth-20261117','tools/wb08/p2-fourth','tools/wb08/p2-recorder'].map(p=>path.resolve(p));
const flat=fs.readdirSync('artifacts/WB-08').filter(name=>/^p2-(?:protection-paths|protection-list-fix)-20261117-01-/u.test(name)).sort().map(name=>path.resolve('artifacts/WB-08',name));
const mode=process.argv[2];
const save=(name,value)=>fs.writeFileSync(path.join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
function snapshot(){
 const result=snapshotTrees(roots);result.flat=flat.map(file=>{const stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink());const bytes=fs.readFileSync(file);return {path:file,id:String(stat.ino),bytes:bytes.length,sha256:digest(bytes),mtimeMs:stat.mtimeMs,mode:stat.mode};});return result;
}
if(mode==='before'){
 const value=snapshot();save('host-before.json',value);console.log(JSON.stringify({directories:value.directories.length,files:value.files.length,flat:value.flat.length}));
}else if(mode==='after'){
 const before=JSON.parse(fs.readFileSync(path.join(root,'host-before.json'),'utf8')),after=snapshot();save('host-after.json',after);assert.deepEqual(after,before);save('host-protection-result.json',{status:'PASS',directories:after.directories.length,files:after.files.length,flat:after.flat.length,allOriginalRowsUnchanged:true,directoryWriteTimesIncluded:false});console.log('HOST_OLD_PROTECTION_PASS');
}else throw Error('FREEZE_MODE');
