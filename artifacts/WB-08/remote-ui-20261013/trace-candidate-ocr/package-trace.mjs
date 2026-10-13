import {readFileSync, writeFileSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {measureFile, writeArchive} from '../../../../tools/portable/zip-write.mjs';
const directory = dirname(fileURLToPath(import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const candidateContractBytes = readFileSync(join(directory, 'candidate-contract.json'));
const contract = JSON.parse(candidateContractBytes.toString('utf8'));
const old = JSON.parse(readFileSync(resolve(directory, '../trace-launcher/target.json'), 'utf8'));
const config = {...old, productSourceCommit: contract.productSourceCommit, candidateContractSha256: hash(candidateContractBytes)};
writeFileSync(join(directory, 'target.json'), JSON.stringify(config, null, 2) + '\n');
const names = ['package.json', 'main.mjs', 'bootstrap.mjs', 'observe-host.mjs', 'target.json', 'candidate-contract.json', 'start-trace.ps1', 'start-trace.cmd', 'show-existing.ps1', 'show-existing.cmd', 'README.txt'];
const archive = resolve(directory, '../WB08-ocr-trace-e51b9c7b.zip');
const entries = names.map(name => ({name, ...measureFile(join(directory, name), 'deflate')}));
await writeArchive(archive, entries);
const oldArchives = ['WB08-trace-launcher.zip', 'WB08-trace-launcher-v2.zip'].map(path => ({path, bytes: statSync(resolve(directory, '..', path)).size, sha256: hash(readFileSync(resolve(directory, '..', path)))}));
const receipt = {
  schemaVersion: 1, task: 'WB-08', preparedDate: '2026-10-13', purpose: 'Single scanned-PDF OCR metadata diagnosis of repaired candidate',
  archive: {path: 'WB08-ocr-trace-e51b9c7b.zip', bytes: statSync(archive).size, sha256: hash(readFileSync(archive)), files: names.length},
  target: {...config, candidateFiles: contract.entries.map(row => ({path: row.path, ...row.next})), baseZipSha256: contract.baseZipSha256},
  runtimeAssets: entries.map(row => ({path: row.name, bytes: row.bytes, sha256: row.sha256})),
  observedPrograms: ['SidecarHost', 'MineruHost', 'PathBroker'],
  historicalArchives: oldArchives, historicalArchivesPreserved: true,
  targetTraceRun: false, localNativeRun: false, localModelRun: false, localGuiRun: false,
  productCodeChanged: false, productArgumentsChanged: false, originalPackageFilesReplaced: false, normalLauncherAcceptance: false,
  functionalAcceptance: false, distributionAllowed: false, productionReady: false,
  validationScope: 'Fake host frames and process objects, synthetic six-file identities, mocked PowerShell visible launch, packaged-source byte equality and ZIP CRC. No target-machine OCR result from this diagnostic yet.',
  tests: {red: 'trace-candidate-ocr/red.log', green: 'trace-candidate-ocr/green.log', delivery: 'trace-candidate-ocr/delivery-green.log'},
};
writeFileSync(resolve(directory, '../ocr-trace-handoff.json'), JSON.stringify(receipt, null, 2) + '\n');
process.stdout.write(JSON.stringify({archive: receipt.archive, candidateSource: config.productSourceCommit}) + '\n');
