import fs from 'node:fs';
import assert from 'node:assert/strict';
import {win32 as p} from 'node:path';
import {createHash} from 'node:crypto';
import {EXPECTED as e,validateSpec} from './qualification.mjs';
const pin=path=>{const raw=fs.readFileSync(path);return {path,bytes:raw.length,rawSha256:createHash('sha256').update(raw).digest('hex')};};
for(const row of [e.authorization,e.generationConfig,e.priorG03Marker,...Object.values(e.toolchain)])assert.deepEqual(pin(row.path),row);
const verifier=pin(p.join(e.recordRoot,'admission-readonly.mjs'));
const spec={schemaVersion:1,qualificationId:e.id,sourceRoot:e.sourceRoot,sourceCommit:e.sourceCommit,recordRoot:e.recordRoot,profile:e.profile,limits:{formalG:1,uiDiagnostic:0,init:1},commands:{init:['tools/acceptance/generation-lifecycle-cli.mjs','init','--root',e.sourceRoot],g:['tools/acceptance/run-sidecar-contention.mjs']},authorization:e.authorization,priorUiMarker:pin(e.priorUiMarkerPath),priorG03Marker:e.priorG03Marker,generationConfig:e.generationConfig,admissionFacts:pin(p.join(e.recordRoot,'admission-facts.json')),admissionVerifier:verifier,toolchain:e.toolchain,controlPins:[pin(p.join(e.recordRoot,'qualification.mjs')),verifier]};
validateSpec(spec);
const raw=Buffer.from(JSON.stringify(spec,null,2)+'\n'),fd=fs.openSync(e.specPath,'wx');
try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
assert(fs.readFileSync(e.specPath).equals(raw));
console.log(JSON.stringify({path:e.specPath,bytes:raw.length,rawSha256:createHash('sha256').update(raw).digest('hex'),validated:true,GCount:0}));
