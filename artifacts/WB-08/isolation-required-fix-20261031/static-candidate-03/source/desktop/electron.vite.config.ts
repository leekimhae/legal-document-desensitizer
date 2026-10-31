import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const desktopRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  main: {
    plugins: [{ name: 'build-native-path-broker', buildStart() {
      for(const name of ['build-path-broker.mjs','build-sidecar-host.mjs','build-mineru-host.mjs']) {
        const result = spawnSync(process.execPath, [resolve(desktopRoot, '../tools/windows',name)], { windowsHide: true, encoding: 'utf8' });
        if (result.error || result.status !== 0) throw Error(`Native helper build failed: ${name}`);
      }
    } }],
    build: {
      rollupOptions: {
        input: {
          index: resolve(desktopRoot, 'electron/main.ts'),
          acceptance: resolve(desktopRoot, 'electron/acceptance.ts'),
          'security-acceptance': resolve(desktopRoot, 'electron/security-acceptance.ts'),
          'ipc-acceptance': resolve(desktopRoot, 'electron/ipc-acceptance.ts'),
          'shell-acceptance': resolve(desktopRoot, 'electron/shell-acceptance.ts'),
          'workspace-acceptance': resolve(desktopRoot, 'electron/workspace-acceptance.ts'),
          'import-acceptance': resolve(desktopRoot, 'electron/import-acceptance.ts'),
          'recovery-acceptance': resolve(desktopRoot, 'electron/recovery-acceptance.ts'),
          'case-acceptance': resolve(desktopRoot, 'electron/case-acceptance.ts'),
          'case-ipc-acceptance': resolve(desktopRoot, 'electron/case-ipc-acceptance.ts'),
          'release-status-acceptance': resolve(desktopRoot, 'electron/release-status-acceptance.ts'),
          'release-ipc-acceptance': resolve(desktopRoot, 'electron/release-ipc-acceptance.ts'),
          'release-sign-recovery-acceptance': resolve(desktopRoot, 'electron/release-sign-recovery-acceptance.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: { exclude: ['zod'] },
      rollupOptions: {
        input: {
          index: resolve(desktopRoot, 'electron/preload.ts'),
          'ipc-acceptance': resolve(desktopRoot, 'electron/ipc-acceptance-preload.ts'),
          'security-acceptance': resolve(
            desktopRoot,
            'electron/security-acceptance-preload.ts',
          ),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].js',
        },
      },
    },
  },
  renderer: {
    root: resolve(desktopRoot, 'renderer'),
    build: {
      rollupOptions: {
        input: {
          index: resolve(desktopRoot, 'renderer/index.html'),
          'error-boundary-acceptance': resolve(desktopRoot, 'renderer/error-boundary-acceptance.html'),
        },
      },
    },
    plugins: [react()],
  },
});
