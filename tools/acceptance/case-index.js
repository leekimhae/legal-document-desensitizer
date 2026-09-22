// The entry the window acceptance is started from.  Keep this file to the
// launcher's own two jobs: check the launch condition, then hand over to the
// built harness.  Nothing else belongs here - the harness is TypeScript under
// `desktop/electron/`, and anything that needs a type belongs there.
//
// `--disable-gpu` is required.  Started without it on the acceptance machine, Chromium's GPU
// process exits 1 on every retry and the browser then aborts the whole app with
// `FATAL:...gpu_data_manager_impl_private.cc GPU process isn't usable. Goodbye.`
// - which happens before `app.whenReady()` resolves, so not one check runs and
// the failure looks like "the harness printed nothing".  `app.disableHardwareAcceleration()`
// inside the harness is too late to prevent it, and so is any switch appended
// after the app object exists.
//
// Corrected 2026-09-22, because the paragraph above was read as "this switch is what
// prevents that abort", and it is not.  Sixteen runs of this board on one build and one
// machine: the switch was on the command line in all sixteen, and eight of them died with
// exactly that FATAL.  The condition that decides it is how the run was started - the eight
// the channel reported as having no sandbox isolation ended `exit 0` with a verdict and zero
// GPU events, and the eight inside the process sandbox had the GPU child terminated six
// times and the abort above, `exit 3`, no verdict, no check.  It is not the board, the
// window or the switch: a twenty-line probe that only opens a blank window dies the same way
// there.  `case-window-report.mjs` now reports that shape by name; the runs, the commands
// and the counts are in `docs/verification/WB-03-阻塞交接.md`.
//
// Still unmeasured, and not claimed: whether the switch is needed at all in a run that is
// not sandboxed.
//
// Nothing the harness asserts is a compositing behaviour: the renderer process,
// the preload's `contextBridge`, `ipcRenderer.invoke`, the sender check, the
// navigation generation and Main all exist and behave the same under software
// rendering.  Refusing an unflagged launch is therefore not a weakening of the
// acceptance - it is the difference between a run that says why it could not
// measure and a run that looks like a crash.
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
