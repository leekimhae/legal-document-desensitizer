import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {runWithIsolatedTemp} from '../../../tools/regression/run-isolated-wb05-final.mjs';
import {testEnvironment} from '../../../tools/regression/test-process.mjs';
const receipt=await runWithIsolatedTemp({command:join(process.cwd(),'.runtime/python/python.exe'),
 args:['-m','unittest','discover','-s','python-core/tests','-p','test_mineru_ocr.py'],cwd:process.cwd(),env:testEnvironment(),
 receiptPath:'artifacts/WB-05/repair-9a1d01ce-ca93-4185-8ba5-2aba8a5bc1ba/ocr-cache-retest.json'});
assert.equal(receipt.childExitCode,0);assert.equal(receipt.exitCode,0);
assert.equal(receipt.managedCacheRemoved,true);assert.equal(receipt.removed,true);
assert.equal(existsSync(receipt.tempRoot),false);assert.equal(existsSync(receipt.managedCacheRoot),false);
console.log(JSON.stringify(receipt));
