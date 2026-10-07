import {validPackagedWB05} from "./run-packaged-acceptance.mjs";
export function strictPackagedEvidence(v){try{
  if(!validPackagedWB05(v))return false;
  const publish=v.phases.find(row=>row.name==='publish').transcript,restart=v.phases.find(row=>row.name==='restart').transcript;
  const observed=(transcript,pairs)=>transcript.ipcObservation?.mode==='transparent-main-handler'&&transcript.ipcObservation.forwardedUnchanged===true&&
    transcript.ipcObservation.recordedRealResponses===true&&pairs.every(([id,action])=>transcript.controls.some(row=>row.id===id&&row.kind==='click')&&
      transcript.steps.some(row=>row.origin?.id===id&&row.action===action&&row.response?.ok===true));
  return ['ready','safePagesDisplayed','publishedThroughIpc','signedThroughUi'].every(key=>publish.checks[key]===true)&&
    publish.safePageCount===2&&JSON.stringify(publish.safePagesDisplayed)==='[1,2]'&&
    publish.signature.releaseId===publish.publicationCurrent.releaseId&&publish.signature.manifestSha256===publish.publicationCurrent.manifestSha256&&
    JSON.stringify(restart.publicationCurrent)===JSON.stringify(publish.publicationCurrent)&&
    observed(publish,[['final-region-plan','region.final-plan'],['safe-render','region.render'],['confirm-preview','review.confirm-preview'],
      ['check-readiness','review.readiness'],['inspect-plan','release.plan'],['publish','release.publish'],['sign-current','release.sign']])&&
    observed(restart,[['grant-access','access.grant'],['read-access','access.read'],['revoke-access','access.revoke']]);
 }catch{return false;}}
