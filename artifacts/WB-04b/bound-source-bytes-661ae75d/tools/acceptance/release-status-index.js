// Dedicated WB-04a real-window entry. The Chromium sandbox stays enabled.
const { app } = await import('electron');
if (!app.commandLine.hasSwitch('disable-gpu'))
  throw new Error('release-status-index.js requires --disable-gpu');
await import('../../out/main/release-status-acceptance.js');
