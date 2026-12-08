import { execFile } from 'node:child_process';
import { artifactFileLimit, artifactTextLimit, artifactWordWireLimit } from '../../shared/artifact-restore-contract.ts';
import { extname, join } from 'node:path';
import { resolveMinimalChildEnv, resolvePythonBinary } from '../platform.ts';
import { ArtifactRestoreError, decodeArtifact, readArtifactBytes, restoreArtifactText, saveRestoredBytes,
  type MappingPair, type RestorePublishRoots } from './artifact.ts';

interface WordModel { xml: string; numbering: string; styles: string[]; text: string }
function wordProcess(request: unknown, installRoot: string, signal?: AbortSignal): Promise<Buffer> {
  if (signal?.aborted) return Promise.reject(new ArtifactRestoreError('CASE_CHANGED'));
  const body = JSON.stringify(request);
  if (Buffer.byteLength(body) > artifactWordWireLimit)
    return Promise.reject(new ArtifactRestoreError('FILE_LIMIT'));
  return new Promise((resolve, reject) => {
    const child = execFile(resolvePythonBinary(installRoot),
      ['-I', '-B', join(installRoot, 'python-core/desensitizer_core/artifact_word.py')], {
        cwd: installRoot, env: resolveMinimalChildEnv(),
        signal, windowsHide: true, encoding: 'buffer', maxBuffer: artifactWordWireLimit, timeout: 120_000,
      }, (error, stdout) => {
        if (!error) return resolve(stdout);
        reject(new ArtifactRestoreError(signal?.aborted ? 'CASE_CHANGED'
          : error.code === 2 || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'FILE_LIMIT' : 'INPUT_FORMAT'));
      });
    child.stdin?.on('error', error => { if ((error as NodeJS.ErrnoException).code !== 'EPIPE') reject(new ArtifactRestoreError('INPUT_READ')); });
    child.stdin?.end(body);
  });
}
async function prepare(source: string, kind: string, installRoot: string, signal?: AbortSignal): Promise<WordModel> {
  if (kind !== 'docx' && Buffer.byteLength(source) > artifactTextLimit)
    throw new ArtifactRestoreError('FILE_LIMIT');
  const bytes = await wordProcess({ action: 'prepare', kind, source }, installRoot, signal);
  try {
    const model = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as WordModel;
    if (typeof model.text !== 'string' || !model.text.trim() || typeof model.xml !== 'string' || !Array.isArray(model.styles)) throw new Error();
    return model;
  } catch { throw new ArtifactRestoreError('INPUT_FORMAT'); }
}
export function prepareWordText(source: string, kind: 'md' | 'txt', installRoot: string, signal?: AbortSignal) {
  return prepare(source, kind, installRoot, signal);
}
export async function prepareWordFile(file: string, installRoot: string, signal?: AbortSignal) {
  const { bytes, extension } = await readArtifactBytes(file, signal);
  return prepare(extension === '.docx' ? bytes.toString('base64') : decodeArtifact(bytes), extension.slice(1), installRoot, signal);
}
export async function renderWord(model: WordModel, pairs: readonly MappingPair[], expected: string, installRoot: string, signal?: AbortSignal) {
  restoreArtifactText('', pairs); // Validate mapping with the same trusted grammar.
  const originals = new Map<string, string | null>();
  for (const [token, original] of pairs) {
    if (!originals.has(token)) originals.set(token, original);
    else if (originals.get(token) !== original) originals.set(token, null);
  }
  const replacements = Object.fromEntries([...originals].filter((entry): entry is [string, string] => entry[1] !== null));
  // The isolated writer checks the final supported visible text against Main's
  // preflight, so split runs cannot silently change counts/ambiguity semantics.
  const bytes = await wordProcess({ action: 'render', model, replacements, expected }, installRoot, signal);
  if (bytes.length > artifactFileLimit) throw new ArtifactRestoreError('FILE_LIMIT');
  return bytes;
}
export async function saveWord(roots: RestorePublishRoots, destination: string, bytes: Buffer, check: () => void, identity?: string) {
  if (extname(destination).toLowerCase() !== '.docx') throw new ArtifactRestoreError('OUTPUT_WRITE');
  return saveRestoredBytes(roots, destination, bytes, check, identity);
}
