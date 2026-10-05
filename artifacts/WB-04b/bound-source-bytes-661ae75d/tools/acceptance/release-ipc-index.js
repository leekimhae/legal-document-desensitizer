// WB-04a real-window entry; the Chromium sandbox remains enabled.
const { app } = await import('electron');
if (!app.commandLine.hasSwitch('disable-gpu'))
  throw new Error('release-ipc-index.js requires --disable-gpu');
await import('../../out/main/release-ipc-acceptance.js');
