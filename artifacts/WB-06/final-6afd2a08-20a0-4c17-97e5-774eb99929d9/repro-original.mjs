import {runWithIsolatedTemp} from '../../../tools/regression/run-isolated-wb05-final.mjs';
import {testEnvironment} from '../../../tools/regression/test-process.mjs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const r=await runWithIsolatedTemp({command:process.execPath,args:['--test','--test-reporter=tap','tests/product/wb05-migration-ui.test.mjs'],
  cwd:repo,env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),receiptPath:join(here,'repro-original.isolated.json')});
console.log(JSON.stringify(r));process.exitCode=r.exitCode;
