import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export function mirrorArchivedBuild(t, packageRoot, run, dependencies, recorderMembers) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'wb08-p2-archived-build-'));
  t.after(() => {
    const resolved = fs.realpathSync(temporary);
    assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('wb08-p2-archived-build-'));
    fs.rmSync(resolved, {recursive: true, force: true});
  });
  const artifactRoot = path.join(temporary, 'artifacts', 'WB-08');
  const mirror = path.join(artifactRoot, path.basename(packageRoot));
  fs.mkdirSync(mirror, {recursive: true});
  fs.copyFileSync(path.join(packageRoot, 'build.mjs'), path.join(mirror, 'build.mjs'));
  fs.cpSync(path.join(packageRoot, 'local-tools'), path.join(mirror, 'local-tools'), {recursive: true});
  for (const dependency of dependencies) {
    fs.cpSync(dependency, path.join(artifactRoot, path.basename(dependency)), {recursive: true});
  }
  // The original builder resolves these sources from the checkout. Replay it with its own deployed bytes.
  const recorderTools = path.join(temporary, 'tools', 'wb08', 'p2-recorder');
  fs.mkdirSync(recorderTools, {recursive: true});
  for (const name of recorderMembers) {
    fs.copyFileSync(path.join(packageRoot, run, 'tools', name), path.join(recorderTools, name));
  }
  const script = path.join(mirror, 'build.mjs');
  return {mirror, artifactRoot, recorderTools, script, load: () => import(pathToFileURL(script))};
}
