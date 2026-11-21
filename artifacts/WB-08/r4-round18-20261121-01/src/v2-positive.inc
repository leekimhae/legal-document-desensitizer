const fresh = await grant(t, 300000);
try {
  if (fresh.releaseId !== after.releaseId || fresh.manifestSha256 !== after.manifestSha256 ||
      fresh.grantId === g.grantId || after.manifestSha256 === g.manifestSha256) fail('V2_BINDING');
  await readPositive(fresh);
} finally {
  requireOk(await ask('access.revoke', fresh.workspaceId, {grantId:fresh.grantId,clientToken:d.uuid()}));
  grants.delete(fresh.grantId);
}
return {verdict:'PASS',code,releaseId:after.releaseId,previousReleaseId:g.releaseId};

