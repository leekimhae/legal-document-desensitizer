import {runWithIsolatedTemp} from '../../../tools/regression/run-isolated-wb05-final.mjs';
import {testEnvironment} from '../../../tools/regression/test-process.mjs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const files=['ipc-acceptance-contract','journey-acceptance-contract','packaged-release-ipc-acceptance-contract',
  'packaged-release-ui-acceptance-contract','recovery-acceptance-contract','release-discard-window-acceptance-contract',
  'release-matrices-acceptance-contract','release-sign-recovery-acceptance-contract','security-acceptance-contract','shell-acceptance-contract']
  .map(name=>`tests/product/${name}.test.mjs`);
const receipt=await runWithIsolatedTemp({command:process.execPath,args:['--test','--test-reporter=tap','--test-concurrency=1',...files],
  cwd:repo,env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),receiptPath:join(here,'targeted.isolated.json')});
console.log(JSON.stringify(receipt));process.exitCode=receipt.exitCode;
