import assert from 'node:assert/strict';
export function validateReport(report,contract,contractSha256){
 assert.equal(report.schemaVersion,1);
 assert.equal(report.purpose,contract.purpose);
 assert.equal(report.verificationScope,contract.verificationScope);
 assert.equal(report.runId,'707c4fc76e0948fabd32d34b04486555');
 assert.equal(report.localSynthetic,false);assert.equal(report.accountScopeVerified,true);
 assert.equal(report.stage,'DONE');assert.equal(report.code,'APPLIED');assert.equal(report.applied,true);
 assert.equal(report.contractSha256,contractSha256);
 assert.equal(report.productSourceCommit,contract.productSourceCommit);
 assert.equal(report.baseZipSha256,contract.baseZipSha256);
 assert.deepEqual(report.counts,{prerequisitesVerified:5,backedUp:5,staged:5,written:5,verified:5,rolledBack:0});
 assert.equal(report.rollbackAttempted,false);assert.equal(report.rollbackComplete,null);assert.equal(report.rollbackCode,null);
 assert.equal(report.backupRetained,true);
 assert.equal(report.hashes.length,5);
 const pins=new Map();for(const row of report.hashes){assert.equal(typeof row.path,'string');assert.equal(typeof row.sha256,'string');assert.ok(!pins.has(row.path));pins.set(row.path,row.sha256);}
 for(const row of contract.entries)assert.equal(pins.get(row.path),row.next.sha256,row.path);
 for(const flag of ['functionalAcceptance','distributionAllowed','productionReady'])assert.equal(report[flag],false);
 return {contractAndSourceMatched:true,fiveTargetHashesMatched:true,reportedPrerequisitesVerified:5,
  reportedApplied:true,reportedBackupRetained:true,wholeInstallIntegrityVerified:false,
  patchedNormalEntryFunctionalRetestPassed:false,globalCleanupVerified:false};
}
