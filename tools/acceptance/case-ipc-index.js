// Dedicated WB-03 real-window board; Electron's sandbox remains enabled.
const { app } = await import('electron');
if (!app.commandLine.hasSwitch('disable-gpu'))
  throw new Error('case-ipc-index.js requires --disable-gpu');
await import('../../out/main/case-ipc-acceptance.js');
