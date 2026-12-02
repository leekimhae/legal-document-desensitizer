import type { App } from 'electron';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import metadata from '../../package.json' with { type: 'json' };

/** Keep existing recovery records and Chromium preferences across the display-name change. */
export function useExistingProfile(app: App): void {
  if (app.commandLine.hasSwitch('user-data-dir')) return;
  const legacyName = process.platform === 'win32' && process.env.CASE_REDACTOR_PORTABLE === '1'
    ? metadata.config.legacyWindowsPortableProfileName : metadata.name;
  const legacy = join(app.getPath('appData'), legacyName);
  try {
    if (!lstatSync(legacy, { throwIfNoEntry: false })?.isDirectory()) return;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EACCES' || code === 'EPERM') return;
    throw error;
  }
  app.setPath('userData', legacy);
}
