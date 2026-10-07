import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {signatureV2Contract,signatureRecordV2Schema,signaturePublicationBindingSchema} from '../../desktop/shared/signature-v2-contract.ts';
const root=fileURLToPath(new URL('../..',import.meta.url));
const engine=spawnSync(join(root,'.runtime/python/python.exe'),['-X','utf8','-B','-c',
 "import sys,json;sys.path.insert(0,'python-core');from desensitizer_core.publish.signature_v2 import contract;print(json.dumps(contract()))"],
 {cwd:root,encoding:'utf8',windowsHide:true,timeout:30000});
if(engine.status!==0||!isDeepStrictEqual(JSON.parse(engine.stdout),signatureV2Contract))throw Error('V2 signature engine/TS contract mismatch');
const path=join(root,'contracts/sensitive/release-signature-v2.json');
const bytes=JSON.stringify({...signatureV2Contract,recordSchema:z.toJSONSchema(signatureRecordV2Schema),
 bindingSchema:z.toJSONSchema(signaturePublicationBindingSchema)},null,2)+'\n';
if(process.argv.includes('--check')){
 if((await readFile(path,'utf8')).replaceAll('\r\n','\n')!==bytes)throw Error('V2 signature pin is stale');
 console.log('V2 signature schema and engine binding match');
}else{await writeFile(path,bytes);console.log('V2 signature schema pin written');}
