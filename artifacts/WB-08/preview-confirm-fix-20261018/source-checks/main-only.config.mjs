import { resolve } from 'node:path';
import config from '../../desktop/electron.vite.config.ts';
const original = config.main;
export default { main: { ...original, plugins: [], build: { ...original.build,
  outDir: resolve('.task-work/WB08-PREVIEW-CONFIRM-01/build/main') } } };
