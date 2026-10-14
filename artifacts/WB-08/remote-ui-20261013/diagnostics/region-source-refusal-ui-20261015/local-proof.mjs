import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url)),repo=resolve(dir,'../../../../..');
const sha256=value=>createHash('sha256').update(value).digest('hex');
let brokerCloseCount=0;
globalThis.wb08RegionProbeBroker=class {async close(){brokerCloseCount++;}};
const hooks=registerHooks({load(url,context,next){
 if(url.endsWith('/desktop/electron/paths/native-broker.ts'))return {format:'module',shortCircuit:true,source:'export const NativePathBroker=globalThis.wb08RegionProbeBroker;export class PathError extends Error {}export async function withNativePaths(work){const broker=new NativePathBroker();try{return await work(broker);}finally{await broker.close();}}'};
 return next(url,context);
}});
const routePath=resolve(repo,'desktop/electron/sidecar/route-record-store.ts');
const {RouteRecordStore}=await import(pathToFileURL(routePath).href);
const controllerPath=resolve(repo,'desktop/electron/case/case-controller.ts'),source=readFileSync(controllerPath,'utf8');
const start=source.indexOf('  async function handleRegionPlan('),end=source.indexOf('\n  async function regionFinalInputInLock',start);
assert.ok(start>=0&&end>start);
const sourceFunction=source.slice(start,end),stripped=stripTypeScriptTypes(sourceFunction);
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const names=['input','caseRootOf','withCaseLock','readCommitted','sensitiveResolutionReceiptSchema','routes','SidecarError','CaseRefusal','sha256','canonical','runCaseJob','engineDeps','deps','sensitiveRegionPlanSchema'];
const invoke=new AsyncFunction(...names,stripped+'\nreturn await handleRegionPlan(input);');
class ProbeRefusal extends Error {constructor(code){super(code);this.code=code;}}
class ProbeSidecarError extends Error {}
const text='synthetic source',bound=id=>({documentId:id,textSha256:sha256(text)});
const cases=[['docx','.docx','markitdown'],['txt','.txt','markitdown'],['text-pdf','.pdf','markitdown'],['scan-pdf','.pdf','mineru']];
const selections=[];
for(const [id,extension,engine] of cases){
 const records=new RouteRecordStore({transaction:async(_id,work)=>work({caseRoot:'synthetic-case-root'})});
 records.inputs=async()=>[{materialId:id,path:'synthetic-source'+extension}];
 records.routesInContext=async()=>[{materialId:id,status:'succeeded',finalEngine:engine}];
 records.readOcrSourceAt=async()=>({material:{documentId:id,text,pages:[]},imageFiles:[]});
 const result=await records.ocrSource('synthetic-workspace',id);
 selections.push({id,extension,engine,sourceSelected:result!==null});
 assert.equal(result!==null,engine==='mineru');
}
let engineCalls=0;
const selected=new Map(selections.map(s=>[s.id,s.sourceSelected]));
async function evaluate(ids){
 const requested=[];
 const routes={ocrSource:async(_workspace,id)=>{requested.push(id);return selected.get(id)?{material:{documentId:id,text,pages:[]},imageFiles:[]}:null;}};
 try{
  await invoke({workspaceId:'synthetic-workspace'},async()=> 'synthetic-case-root',async(_root,work)=>work({}),
   async()=>({kind:'present',container:{payload:{documents:ids.map(bound)}}}),{parse:value=>value},routes,
   ProbeSidecarError,ProbeRefusal,sha256,JSON.stringify,async()=>{engineCalls++;return {receipt:{probe:true}};},()=>({}),{}, {parse:value=>value});
  return {documentOrder:ids,requested,refusalCode:null,engineReached:true};
 }catch(error){assert.ok(error instanceof ProbeRefusal);return {documentOrder:ids,requested,refusalCode:error.code,engineReached:false};}
}
const before=engineCalls,mixed=await evaluate(['scan-pdf','docx','text-pdf','txt']);
assert.equal(mixed.refusalCode,'SENSITIVE_REGION_SOURCE_UNAVAILABLE');assert.equal(engineCalls,before);assert.deepEqual(mixed.requested,['scan-pdf','docx']);
const ocrOnly=await evaluate(['scan-pdf']);assert.equal(ocrOnly.refusalCode,null);assert.equal(engineCalls,1);
const proof={schemaVersion:1,scope:'source-bound-function-and-real-ocrSource-branch-probe-with-explicit-dependency-stubs',
 sources:[{path:'desktop/electron/sidecar/route-record-store.ts',sha256:sha256(readFileSync(routePath))},{path:'desktop/electron/case/case-controller.ts',sha256:sha256(readFileSync(controllerPath))}],
 handlerFunctionSha256:sha256(sourceFunction),selections,mixed,ocrOnly,engineCalls,brokerCloseCount,
 substitutions:['NativeBroker lifecycle','imported input list','route snapshot','OCR artifact validator result','workspace lock and committed resolution read','schemas passthrough','engine job'],
 actualRouteOcrSourceMethodInvoked:true,sourceExtractedHandlerFunctionEvaluated:true,fullControllerDispatchVerified:false,
 nativeHostStarted:false,modelStarted:false,targetMachineExecuted:false,targetRawBranchVerified:false,
 formalAcceptance:false,functionalAcceptance:false,distributionAllowed:false,productionReady:false};
writeFileSync(resolve(dir,'local-proof.json'),JSON.stringify(proof,null,2)+'\n');hooks.deregister();
console.log(JSON.stringify({mixed,ocrOnly,selections,nativeHostStarted:false,targetRawBranchVerified:false}));
