import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';

const [, probe, mode, , run] = process.argv;
if (path.basename(probe ?? '') !== 'run.mjs' || mode !== '--run' || !path.isAbsolute(run ?? '')) {
  throw new Error('UI_INSPECTOR_LAUNCH_SCOPE');
}

const packageRoot = path.join(run, 'package', 'CaseRedactor-Paddle');
const main = path.join(packageRoot, 'runtime', 'electron', 'electron.exe');
const profile = `--user-data-dir=${path.join(run, 'profile')}`;
const spawn = childProcess.spawn;

// Expose only the single packaged Main window to the external click driver.
childProcess.spawn = function openInspector(file, args, ...options) {
  if (file === main && Array.isArray(args) && args.length === 3 && args[0] === packageRoot
    && args[1] === profile && args[2] === '--remote-debugging-pipe') {
    childProcess.spawn = spawn;
    syncBuiltinESMExports();
    return spawn(file, [args[0], '--inspect=127.0.0.1:19377', ...args.slice(1)], ...options);
  }
  return spawn(file, args, ...options);
};
syncBuiltinESMExports();
