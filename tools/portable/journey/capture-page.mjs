import { setTimeout as delay } from 'node:timers/promises';

export async function capturePagePng(webContents, { attempts = 3, wait = delay } = {}) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return (await webContents.capturePage()).toPNG();
    } catch (cause) {
      last = cause;
      if (attempt + 1 < attempts) await wait(300 * (attempt + 1));
    }
  }
  throw last instanceof Error ? last : new Error('capturePage did not return an image');
}
