const {app, BrowserWindow} = require('electron');
const {existsSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');

const [directory, mode] = process.argv.slice(2);
const prompt = '确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。';
app.setName('法律文书脱敏助手');
app.setPath('userData', join(directory, 'profile'));

app.whenReady().then(async () => {
  const create = async title => {
    const win = new BrowserWindow({title, width:640, height:420, show:false,
      webPreferences:{contextIsolation:true, sandbox:true, nodeIntegration:false}});
    await win.loadURL('data:text/html;charset=utf-8,<!doctype html><meta charset=utf-8>WB08 local dialog fixture');
    win.showInactive();
    return win;
  };
  const main = await create('卷宗工作台');
  const owner = mode === 'wrong-owner' ? await create('WB08 secondary window') : main;
  const handle = window => Number(window.getNativeWindowHandle().readBigUInt64LE());
  const write = (leaf, value) => writeFileSync(join(directory, leaf), JSON.stringify(value), {flag:'wx'});
  write('owner.json', {pid:process.pid, mainHandle:handle(main), dialogOwner:handle(owner),
    electron:process.versions.electron, chromium:process.versions.chrome});
  let calls = 0;
  const timer = setInterval(async () => {
    if (existsSync(join(directory, 'done'))) {
      clearInterval(timer);
      app.exit(0);
    } else if (!calls && existsSync(join(directory, 'open'))) {
      calls++;
      owner.focus();
      const message = mode === 'wrong-prompt' ? prompt + '此条不是本次确认。' : prompt;
      try {
        const accepted = await owner.webContents.executeJavaScript(`window.confirm(${JSON.stringify(message)})`, true);
        write('result.json', {accepted, calls});
      } catch (error) {
        if (!existsSync(join(directory, 'done'))) {
          console.error(error.message);
          app.exit(2);
        }
      }
    }
  }, 50);
  setTimeout(() => app.exit(3), 45_000).unref();
}).catch(error => { console.error(error.message); app.exit(1); });
