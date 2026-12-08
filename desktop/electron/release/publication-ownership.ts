import {z} from 'zod';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_MAX_OWNERSHIP_BYTES } from '../../shared/publication-limits.ts';
import {join,relative,isAbsolute} from 'node:path';
import {strictJson} from '../ipc/strict-json.ts';
import {ActivationError} from '../../shared/activation-contract.ts';
const identity=z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/u),digest=z.string().regex(/^[0-9a-f]{64}$/u),path=z.string().min(1).max(1024);
const intent=z.strictObject({kind:z.literal('intent'),target:path,rootIdentity:identity,activationPath:path,activationSha256:digest,manifestSha256:digest});
const directory=z.strictObject({kind:z.literal('directory'),path,identity});
const file=z.strictObject({kind:z.literal('file'),path,identity,bytes:z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES),sha256:digest});
const activated=z.strictObject({kind:z.literal('activated'),path,sha256:digest,identity});
const entry=z.discriminatedUnion('kind',[intent,directory,file,activated]);
export interface PublicationOwnership{intent:z.infer<typeof intent>;directories:Array<z.infer<typeof directory>>;files:Array<z.infer<typeof file>>;activated:z.infer<typeof activated>|null}
export function parsePublicationOwnership(bytes:Buffer,root:string,rootIdentity:string):PublicationOwnership{
  try{
    if(bytes.length===0||bytes.length>PUBLISH_MAX_OWNERSHIP_BYTES||bytes.at(-1)!==10)throw Error();
    const rows=new TextDecoder('utf-8',{fatal:true}).decode(bytes).slice(0,-1).split('\n').map(line=>entry.parse(strictJson(line)));
    if(rows.length>PUBLISH_MAX_ENTRIES+8||rows[0].kind!=='intent'||rows.slice(1).some(row=>row.kind==='intent'))throw Error();
    const first=rows[0],name=relative(join(root,'versions'),first.target);
    if(first.rootIdentity!==rootIdentity||!name||isAbsolute(name)||name==='..'||/[\\/]/u.test(name)||
      !/^next-[a-f0-9]{64}\.json$/u.test(relative(join(root,'activation-v2/successors'),first.activationPath)))throw Error();
    const directories:PublicationOwnership['directories']=[],files:PublicationOwnership['files']=[],names=new Set<string>();let settled:PublicationOwnership['activated']=null;
    for(const row of rows.slice(1)){
      if(settled)throw Error();if(row.kind==='activated'){if(row.path!==first.activationPath||row.sha256!==first.activationSha256)throw Error();settled=row;continue;}
      if(row.kind==='intent')throw Error();const part=relative(first.target,row.path);
      if(isAbsolute(part)||part==='..'||part.startsWith('..\\')||part.startsWith('../')||names.has(row.path.toLowerCase()))throw Error();
      names.add(row.path.toLowerCase());if(row.kind==='directory')directories.push(row);else files.push(row);
    }
    if(directories.length&&directories[0].path!==first.target)throw Error();
    if(settled&&(!files.some(row=>row.path===join(first.target,'manifest.json')&&row.sha256===first.manifestSha256)))throw Error();
    return {intent:first,directories,files,activated:settled};
  }catch{throw new ActivationError('OUTCOME_UNCERTAIN');}
}
