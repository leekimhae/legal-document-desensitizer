import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePreparedBundle } from '../../../tools/wb08/build-final-retest-bundle.mjs';

const repo = realpathSync(fileURLToPath(new URL('../../..', import.meta.url)));
const evidenceRoot = join(repo, 'artifacts/WB-08/final-closeout-20261112');
const read = name => JSON.parse(readFileSync(join(evidenceRoot, name)));
const preparation = read('candidate-tree-receipt.json');
assert.equal(preparation.sourceCommit, '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485');
const software = JSON.parse(readFileSync(join(repo, 'releases/终测软件/prepared-software-records.json')));
const pins = read('auxiliary-kit-pins.json');
const receipt = await writePreparedBundle({ preparation, software,
  output: join(repo, 'releases/portable/WB08-完整复测-20261112.zip'),
  networkRoot: join(evidenceRoot, 'network-kit/files'), evidenceRoot,
  auxiliaryKits: pins.kits.map(kit => ({ root: join(evidenceRoot, kit.source), directory: kit.directory, pins: kit.members })),
});
console.log(JSON.stringify(receipt, null, 2));
