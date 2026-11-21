const waitingSince = d.clock.mono();
let after = await current(t);
while (after.releaseId === g.releaseId && after.manifestSha256 === g.manifestSha256) {
  if (d.clock.mono() - waitingSince + 2000 >= 300000) fail('V2_PUBLICATION_TIMEOUT');
  if (d.scope() !== g.scope || d.clock.mono() - g.receivedMono + 2000 >= g.ttlMs) fail('SWITCH_SCOPE_CHANGED');
  await d.sleep(2000);
  after = await current(t);
}
if (d.scope() !== g.scope || d.clock.mono() - g.receivedMono >= g.ttlMs) fail('SWITCH_SCOPE_CHANGED');
