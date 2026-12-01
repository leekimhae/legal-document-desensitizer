import { posix, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

export type SupportedPlatform = 'win32' | 'darwin';
type NativeBinaryName = 'PathBroker' | 'SidecarHost' | 'MineruHost' | 'SecretPrompt';

export function isMacOS(platform = process.platform): boolean {
  return platform === 'darwin';
}

export function isWindows(platform = process.platform): boolean {
  return platform === 'win32';
}

export function isSupportedPlatform(platform = process.platform): platform is SupportedPlatform {
  return isWindows(platform) || isMacOS(platform);
}

function pathsFor(platform: NodeJS.Platform) {
  if (isWindows(platform)) return win32;
  if (isMacOS(platform)) return posix;
  throw new Error(`Unsupported platform: ${platform}`);
}

export function resolveWorkspaceStoreRoot({
  platform = process.platform, env = process.env, appDataDir,
}: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; appDataDir?: string } = {}): string {
  const paths = pathsFor(platform);
  if (isWindows(platform)) return paths.join(env.LOCALAPPDATA ?? '.', 'CaseRedactor', 'workspaces');
  const base = appDataDir ?? paths.join(env.HOME ?? '.', 'Library', 'Application Support');
  return paths.join(base, 'CaseRedactor', 'workspaces');
}

function nativeBinaryRelativePath(name: NativeBinaryName, platform: NodeJS.Platform): string {
  return isMacOS(platform) ? `native/macos/${name}` : `native/${name}.exe`;
}

export function resolveNativeBinary(installRoot: string, name: NativeBinaryName, platform = process.platform): string {
  return pathsFor(platform).join(installRoot, 'out', nativeBinaryRelativePath(name, platform));
}

export function resolveNativeBinaryFromModule(
  moduleUrl: string, sourceSubdir: string, name: 'PathBroker' | 'SecretPrompt', platform = process.platform,
): string {
  const paths = pathsFor(platform);
  const here = paths.dirname(fileURLToPath(moduleUrl, { windows: isWindows(platform) }));
  // Source modules live under desktop/electron; bundled entries and chunks live under out/main.
  const outputDir = here.endsWith(sourceSubdir)
    ? paths.resolve(here, '../../..', 'out')
    : paths.resolve(here, here.endsWith('chunks') ? '../..' : '..');
  return paths.join(outputDir, nativeBinaryRelativePath(name, platform));
}

export function resolvePythonBinary(installRoot: string, platform = process.platform): string {
  return pathsFor(platform).join(installRoot, isMacOS(platform) ? '.runtime/python/bin/python3' : '.runtime/python/python.exe');
}

export function resolveMinimalChildEnv(platform = process.platform, env = process.env): NodeJS.ProcessEnv {
  if (isWindows(platform)) {
    return { SystemRoot: env.SystemRoot ?? '', WINDIR: env.WINDIR ?? '', SystemDrive: env.SystemDrive ?? '' };
  }
  if (isMacOS(platform)) {
    return { HOME: env.HOME ?? '', PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', PYTHONNOUSERSITE: '1' };
  }
  throw new Error(`Unsupported platform: ${platform}`);
}

export function sandboxIdentityPattern(platform = process.platform): RegExp {
  return isMacOS(platform) ? /^darwin-sandbox-[a-f0-9]{16,64}$/u : /^S-1-15-2(?:-\d+){7}$/u;
}

export const SANDBOX_IDENTITY_PATTERN = sandboxIdentityPattern();
