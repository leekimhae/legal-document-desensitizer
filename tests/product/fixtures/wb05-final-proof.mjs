import {randomUUID} from 'node:crypto';
import {MEMBERSHIP,CATEGORY_NAMES,CLOSING_CHECK} from '../../../tools/regression/categories.mjs';
import {REQUIRED_SOURCE_KEYS} from '../../../tools/wb05/final-acceptance.mjs';
import {HISTORICAL_V1_PINS} from '../../../tools/wb05/historical-v1-evidence.mjs';
const hash='a'.repeat(64),bindings=count=>Object.fromEntries(Array.from({length:count},(_,n)=>[`synthetic-${n}`,hash]));
export function regressionProof(){return {task:'T09.1',mode:'full',status:'passed',productionReady:false,carriedFromPrevious:[],environment:{stoppedEarly:false},
 plan:{unclaimed:[],missing:[]},checks:Array.from({length:12},()=>({ok:true})),measurements:{filesPending:0,casesFailed:0,crashes:0,casesPassed:1000,
   byCategory:CATEGORY_NAMES.map(name=>({name,verdict:'passed',targets:MEMBERSHIP[name].filter(file=>file!==CLOSING_CHECK).map(file=>({file,status:0,timedOut:false,
     crash:false,tests:1,pass:1,fail:0,cancelled:0,skipped:0,measuredAt:'2026-10-07T00:00:00Z',channel:'synthetic'}))}))}};}
export function packagedProof(){const workspaceId=randomUUID(),materialId=randomUUID(),fixture={source:'tests/fixtures/WB-04/synthetic-small-scan.pdf',sha256:hash,bytes:100,pages:2},
 document={materialId,sha256:hash,bytes:100},attempt={engine:'mineru',status:'succeeded',jobId:randomUUID(),errorCode:null},
 route={workspaceId,materialId,status:'succeeded',finalEngine:'mineru',errorCode:null,attempts:[attempt],quality:{pageCount:2,pages:[{page:1},{page:2}]}};
 const phases=['extract','first','publish','restart'].map(name=>({name,pid:1,exitCode:0,signal:null,timedOut:false,abandoned:false,launchError:null}));
 phases[1].transcript={identityMatchesPackage:true,phase:'completed',workspaceId,imported:[document],routes:[{...route,quality:{pageCount:2,pagesScored:2}}],
   steps:[{step:'import-files',ok:true,response:{ok:true,imports:{documents:[document]}}},{step:'route-material',ok:true,response:{ok:true,route}}]};
 const observed=pairs=>({ipcObservation:{mode:'transparent-main-handler',forwardedUnchanged:true,recordedRealResponses:true},
   controls:pairs.map(([id])=>({id,kind:'click'})),steps:pairs.map(([id,action])=>({origin:{id},action,response:{ok:true}}))});
 const current={releaseId:randomUUID(),manifestSha256:hash};
 phases[2].transcript={...observed([['final-region-plan','region.final-plan'],['safe-render','region.render'],['confirm-preview','review.confirm-preview'],
   ['check-readiness','review.readiness'],['inspect-plan','release.plan'],['publish','release.publish'],['sign-current','release.sign']]),
   checks:{signedThroughUi:true,ready:true,safePagesDisplayed:true,publishedThroughIpc:true},safePageCount:2,safePagesDisplayed:[1,2],signature:current,publicationCurrent:current};
 phases[3].transcript={...observed([['grant-access','access.grant'],['read-access','access.read'],['revoke-access','access.revoke']]),publicationCurrent:current,
   checks:{persistedPublication:true,isolatedMaterialRead:true,revokedLeaseRefused:true,currentVersionDisplayed:true}};
 return {scope:'wb05-packaged-real-ipc-ui',status:'passed',productionReady:false,fixture,phases,storageFormat:'activation-v2',archive:{before:hash,after:hash},
   packageBindings:Object.fromEntries(Object.keys(bindings(21)).map(key=>[key,{current:hash,packaged:hash}])),sourceBindingsBefore:bindings(101),sourceBindingsAfter:bindings(101),
   cleanup:{absent:true,nativeJournalCount:0,caseLeaseCount:0}};}
export function finalProof(){const sources={...bindings(201),...Object.fromEntries(REQUIRED_SOURCE_KEYS.map(key=>[key,hash]))},runId=randomUUID(),fullRegression=regressionProof();
 fullRegression.environment.channel=`wb05-final-${runId}`;
 for(const category of fullRegression.measurements.byCategory)for(const target of category.targets)target.channel=`wb05-final-${runId}`;
 return {
 scope:'wb05-local-windows-synthetic-final',runId,base:'a'.repeat(40),productionReady:false,powerLossTested:false,
 startedAt:'2026-10-07T00:00:00Z',endedAt:'2026-10-07T01:00:00Z',sourcesBefore:sources,sourcesAfter:structuredClone(sources),
 legacyEvidence:Object.entries(HISTORICAL_V1_PINS.receipts).map(([path,sha256])=>({path,sha256,scope:HISTORICAL_V1_PINS.scope,commit:HISTORICAL_V1_PINS.commit,currentSource:false})),
 cleanup:{nativeBefore:[],nativeAfter:[],newOwnedRoots:[],newUnattributedTempEntries:[],newWorkspaceDirectories:[]},packageCurrent:true,packaged:packagedProof(),fullRegression,
 steps:['full-regression','typecheck','lint','schema:check'].map(name=>({name,exitCode:0,signal:null,timedOut:false,logSha256:hash})),artifactBindings:bindings(6),
 findings:['WB05-11','WB05-12'].map(id=>({id,status:'passed-current-source',normalControl:true,mutationRefused:true}))};}
