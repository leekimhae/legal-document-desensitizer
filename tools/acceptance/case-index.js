// The entry the window acceptance is started from.  Keep this file to the
// launcher's own two jobs: check the launch condition, then hand over to the
// built harness.  Nothing else belongs here - the harness is TypeScript under
// `desktop/electron/`, and anything that needs a type belongs there.
//
// `--disable-gpu` is required, and the requirement is a measurement rather than a
// preference.  Started without it on the acceptance machine, Chromium's GPU
// process exits 1 on every retry and the browser then aborts the whole app with
// `FATAL:...gpu_data_manager_impl_private.cc GPU process isn't usable. Goodbye.`
// - which happens before `app.whenReady()` resolves, so not one check runs and
// the failure looks like "the harness printed nothing".  `app.disableHardwareAcceleration()`
// inside the harness is too late to prevent it, and so is any switch appended
// after the app object exists.  With the switch on the command line the same
// harness runs to its own verdict.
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

await import('../../out/main/case-acceptance.js');
