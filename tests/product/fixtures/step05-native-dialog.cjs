const { execFile } = require('node:child_process');
const { join, isAbsolute, normalize } = require('node:path');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const script = join(__dirname, 'step05-native-dialog.ps1');

async function drive(open, options, selection) {
  if (!options.title) throw new Error('A titled native dialog is required');
  const request = JSON.stringify({ pid: process.pid, title: options.title, ...selection });
  const helper = exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script], {
    windowsHide: true, timeout: 30_000, env: { ...process.env, STEP05_NATIVE_REQUEST: Buffer.from(request).toString('base64') },
  }).catch(error => { throw new Error(error.stderr?.trim() || 'Native dialog automation timed out'); });
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Native dialog did not return a selection')), 35_000);
  });
  try {
    const [, result] = await Promise.race([Promise.all([helper, open()]), deadline]);
    return result;
  } finally { clearTimeout(timer); }
}

async function chooseNative(open, options, paths) {
  if (!paths.length || paths.some(path => !isAbsolute(path))) throw new Error('Expected absolute fixture paths');
  const folder = options.properties?.includes('openDirectory') === true;
  const defaultFolder = folder && options.defaultPath && normalize(options.defaultPath).toLowerCase() === normalize(paths[0]).toLowerCase();
  const result = await drive(open, options, { paths, folder, defaultFolder: !!defaultFolder });
  const normalized = items => items.map(item => normalize(item).toLowerCase()).sort();
  if (result.canceled || JSON.stringify(normalized(result.filePaths)) !== JSON.stringify(normalized(paths)))
    throw new Error(`Native selection differs from the requested fixtures (cancelled=${result.canceled}, count=${result.filePaths.length})`);
  return result;
}

async function chooseWarning(open, options) {
  const index = options.defaultId ?? 0;
  const button = options.buttons?.[index];
  if (!button || !/跳过|取消/u.test(button)) throw new Error('Warning must default to skipping the suspect file');
  if (!options.message?.trim()) throw new Error('Native warning message is missing');
  const result = await drive(open, options, { button, message: options.message });
  if (result.response !== index) throw new Error('Unexpected native warning choice');
  return result;
}

module.exports = { chooseNative, chooseWarning };
