import config from '../../desktop/electron.vite.config.ts';
import { resolve } from 'node:path';
export default { renderer: {...config.renderer,build:{...config.renderer.build,outDir:resolve('.task-work/WB08-UI-INTEGRATION-20261023/build/renderer')}}};
