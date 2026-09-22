// Acceptance retains its existing --disable-gpu launch condition.
// A GPU FATAL signature does not establish its cause or app readiness. Some historical
// tool launches failed while approved host launches completed; keep per-run evidence.
// Never confuse the launching tool's process restrictions with Electron's own sandbox,
// which remains enabled. No automatic security or rendering fallback is applied here.
const { app } = await import('electron');
if (!app.commandLine.hasSwitch('disable-gpu'))
  throw new Error('case-index.js must be started with --disable-gpu; use `node tools/acceptance/run-case-window.mjs`');

// Experimental, and off unless it is asked for by name.  The one candidate the official
// documentation supports: `app.disableHardwareAcceleration()` - "This method can only be called
// before app is ready"
// (https://www.electronjs.org/docs/latest/api/app#appdisablehardwareacceleration).  The timing
// requirement is *checked* rather than assumed: the call is refused if the app is already ready, so
// a run that used it can say when it happened.  Nothing here touches the sandbox, context
// isolation or any other security setting, and the default path is unchanged.
if (process.env.WB02_DISABLE_HW_ACCEL === '1') {
  const readyAtCall = app.isReady();
  if (readyAtCall) throw new Error('app.disableHardwareAcceleration() was called after the app was ready');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dir = join(process.cwd(), 'artifacts', 'WB-02', 'WB-03');
  mkdirSync(dir, { recursive: true });
  const record = { tag: process.env.WB02_RUN_TAG ?? null, readyAtCall,
    argv: process.argv.slice(1), at: new Date().toISOString(),
    docs: 'https://www.electronjs.org/docs/latest/api/app#appdisablehardwareacceleration' };
  app.disableHardwareAcceleration();
  record.disabledAt = new Date().toISOString();
  record.isReadyAfter = app.isReady();
  writeFileSync(join(dir, 'hw-accel-' + (process.env.WB02_RUN_TAG ?? 'untagged') + '.json'),
    JSON.stringify(record, null, 2) + '\n');
  console.log('[hw-accel] ' + JSON.stringify(record));
}

await import('../../out/main/case-acceptance.js');
