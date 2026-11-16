// Host-only preparation from the four real fetched prerequisite byte streams.
// This does not connect to a guest, start a product or send a business action.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {validateSpecialRuntimeFacts} from './audit.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/u,''));
export function buildSpecialRuntimeSeal({configBytes,productBoundBytes,launchIntentBytes,proofBytes,parseBytes}){
 const config=json(configBytes),product=json(productBoundBytes),launch=json(launchIntentBytes),proof=json(proofBytes),parse=json(parseBytes);
 const refs={};for(const [key,name,bytes]of [['productBound','product-bound.json',productBoundBytes],['launchIntent','product-launch.intent.json',launchIntentBytes],['step01','step01-materials.json',proofBytes],['parse','parse-proof.json',parseBytes]]){
  if(!Buffer.isBuffer(bytes))throw Error('SPECIAL_REAL_RAW_BUFFER_REQUIRED');refs[key]={name,bytes:bytes.length,sha256:sha(bytes)};
 }
 const seal={schemaVersion:1,kind:'STEP03_CHAIN_RUNTIME_FACTS',run:config.run,expectedMaterialCount:1,workspaceId:proof.workspace?.workspaceId,product,refs};
 validateSpecialRuntimeFacts({config,seal,proof,parse,product,launch,proofBytes,parseBytes,productBoundBytes,launchIntentBytes});
 const bytes=Buffer.from(JSON.stringify(seal,null,2)+'\n');return {seal,bytes,sha256:sha(bytes)};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const [config,productBound,launchIntent,proof,parse,output]=process.argv.slice(2);
 if(!config||!productBound||!launchIntent||!proof||!parse||!output||process.argv.length!==8)throw Error('USAGE: node seal-runtime.mjs config product-bound launch-intent step01 parse-proof output');
 const result=buildSpecialRuntimeSeal({configBytes:fs.readFileSync(config),productBoundBytes:fs.readFileSync(productBound),launchIntentBytes:fs.readFileSync(launchIntent),proofBytes:fs.readFileSync(proof),parseBytes:fs.readFileSync(parse)});
 fs.writeFileSync(output,result.bytes,{flag:'wx'});
 console.log(JSON.stringify({status:'SPECIAL_REAL_RUNTIME_FACTS_SEALED',path:path.resolve(output),bytes:result.bytes.length,sha256:result.sha256,workspaceId:result.seal.workspaceId,product:result.seal.product,businessAction:false,fullR4Allowed:false}));
}
