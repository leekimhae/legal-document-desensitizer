import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve,relative,isAbsolute } from 'node:path';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function verifySensitiveBootstrap(path,digest){
  const raw=await readFile(path);assert.equal(sha(raw),digest);
  const manifest=JSON.parse(raw);assert.equal(manifest.version,1);
  const names=Object.keys(manifest.files);assert.ok(names.length>=20);
  for(const name of names){
    const [kind,...parts]=name.split(':'),path=parts.join(':');
    assert.ok(['package','qa','driver','firstDriver'].includes(kind)&&path&&!isAbsolute(path));
    const root=manifest.roots[kind],target=resolve(root,path),rel=relative(root,target);
    assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel));
    assert.equal(sha(await readFile(target)),manifest.files[name],`bootstrap drift: ${name}`);
  }
  return {verified:true,manifestSha256:sha(raw),fileCount:names.length};
}
