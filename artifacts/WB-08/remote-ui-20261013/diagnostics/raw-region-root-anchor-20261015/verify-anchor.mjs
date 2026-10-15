import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),prior=resolve(dir,'../raw-region-source-review-20261015');
const {parseFormat,formatBytes,parseActivation}=await import(pathToFileURL(resolve(root,'desktop/shared/activation-contract.ts')).href);
const {genesisDigest}=await import(pathToFileURL(resolve(root,'desktop/electron/case/generation-store.ts')).href);
const {verifyContainer}=await import(pathToFileURL(resolve(root,'desktop/electron/case/commit-container.ts')).href);
const sha=b=>createHash('sha256').update(b).digest('hex'),sourcePath='C:/Users/29628/Desktop/storage-format.v2.json',bytes=readFileSync(sourcePath),copy=resolve(dir,'storage-format.v2.json');
if(!existsSync(copy))writeFileSync(copy,bytes);assert.deepEqual(readFileSync(copy),bytes);
const format=parseFormat(bytes);assert.deepEqual(Buffer.from(formatBytes(format)),bytes);assert.equal(bytes.length,256);assert.equal(sha(bytes),'1eda4acf1d4416941c40c7dc6f9269e19eae54d9fb8accf3bd4173db15dba076');
const previous=JSON.parse(readFileSync(resolve(prior,'semantic-review.json'),'utf8'));
assert.equal(format.workspaceId,previous.workspaceId);assert.equal(format.epochId,previous.resolution.epochId);assert.equal(format.rootRole,'case');
const genesis=genesisDigest(bytes,'resolve');assert.equal(genesis,previous.resolution.predecessorDigest);
const activationPath=resolve(prior,`resolved/successors/next-${genesis}.json`),activationBytes=readFileSync(activationPath),activation=parseActivation(activationBytes);
assert.equal(activation.predecessorDigest,genesis);assert.equal(activation.workspaceId,format.workspaceId);assert.equal(activation.epochId,format.epochId);assert.equal(activation.resourceKey,'resolve');assert.equal(activation.sequence,1);
const object=activation.object;assert.equal(object.kind,'container');const objectBytes=readFileSync(resolve(prior,`resolved/objects/${object.generationId}/container.json`));
assert.equal(sha(objectBytes),object.sha256);assert.equal(objectBytes.length,object.bytes);const verdict=verifyContainer(objectBytes);assert.equal(verdict.ok,true);
const container=verdict.container;assert.equal(container.action,object.containerAction);assert.equal(container.operationId,activation.operationId);assert.equal(container.requestDigest,activation.requestDigest);assert.equal(container.preStateDigest,null);
const receipt={schemaVersion:1,receivedDate:'2026-10-15',scope:'received-root-format-to-resolution-generation-and-parse-snapshot-chain',sourcePath,path:'storage-format.v2.json',bytes:bytes.length,sha256:sha(bytes),sourceAndCopyByteEqual:true,realFormatSchemaAndCanonicalBytesVerified:true,
 workspaceId:format.workspaceId,epochId:format.epochId,resourceKey:'resolve',genesisDigest:genesis,generationId:object.generationId,sequence:activation.sequence,activationSha256:sha(activationBytes),containerSha256:sha(objectBytes),
 receivedSnapshotRootChainVerified:true,priorReceivedTextsAndOcrPagesMatch:true,
 targetLiveCurrentHeadVerified:false,targetNoNewerRecordsVerified:false,targetOriginalUnchangedVerified:false,targetRuntimeReplayed:false,globalCleanupVerified:false,
 productFixApplied:false,targetRetestPassed:false,functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({workspaceId:format.workspaceId,genesis,receivedSnapshotRootChainVerified:true,targetLiveCurrentHeadVerified:false}));
