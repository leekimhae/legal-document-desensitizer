import assert from 'node:assert/strict';
import test from 'node:test';
import { runPublicationInLock, runPublicationWithOutcome }
  from '../../desktop/electron/release/publication-lock.ts';

const DIGEST = 'a'.repeat(64);

test('the adoption baseline runs once under the lock before any readiness witness', async () => {
  const f = fixture({ beforeReadinessInLock: async () => {
    assert.equal(f.isLocked(), true); f.steps.push('baseline');
  } });
  assert.equal(await runPublicationInLock(f.deps, async () => 'complete'), 'complete');
  assert.deepEqual(f.steps.slice(0, 4), ['lock', 'baseline', 'witness', 'readiness']);
  assert.equal(f.steps.filter((step) => step === 'baseline').length, 1);
});

test('a refused adoption baseline unlocks before preparation or publication', async () => {
  const f = fixture({ beforeReadinessInLock: async () => {
    throw Object.assign(Error('drift'), { code: 'SENSITIVE_PUBLISH_POINTER_DRIFT' });
  } });
  await assert.rejects(runPublicationInLock(f.deps, async () => { throw Error('must not publish'); }),
    (error) => error.code === 'SENSITIVE_PUBLISH_POINTER_DRIFT');
  assert.deepEqual(f.steps, ['lock', 'unlock']);
});

function fixture(override = {}) {
  const steps = [];
  let locked = false;
  const deps = {
    withLock: async (inside) => {
      assert.equal(locked, false);
      locked = true;
      steps.push('lock');
      try { return await inside({ marker: 'same-broker' }); }
      finally { locked = false; steps.push('unlock'); }
    },
    verifyPreviewWitnessInLock: async (broker) => {
      assert.equal(locked, true);
      assert.equal(broker.marker, 'same-broker');
      steps.push('witness');
      return { expectedPreviewDigest: DIGEST };
    },
    readinessInLock: async (_broker, witnessDigest) => {
      assert.equal(locked, true);
      assert.equal(witnessDigest, DIGEST);
      steps.push('readiness');
      return { ready: true, blockers: [], contextDigest: DIGEST,
        previewDigest: DIGEST, renderDigest: DIGEST };
    },
    prepareInLock: async () => {
      assert.equal(locked, true);
      steps.push('prepare');
      return { safeText: { files: [{ name: 'safety-report.json' }] },
        manifest: { renderDigest: DIGEST, pages: [] } };
    },
    bindPagesInLock: async () => {
      assert.equal(locked, true);
      steps.push('pages');
      return [{ sha256: DIGEST, bytes: 1, identity: '12345678:1234567890abcdef' }];
    },
    beforePublishInLock: async () => {
      assert.equal(locked, true);
      steps.push('session-check');
    },
    ...override,
  };
  return { deps, steps, isLocked: () => locked };
}

test('one lock spans witness, readiness, text, PNG binding and awaited publisher callback', async () => {
  const f = fixture();
  const result = await runPublicationInLock(f.deps, async (snapshot) => {
    assert.equal(f.isLocked(), true);
    f.steps.push('publish-start');
    await Promise.resolve();
    assert.equal(f.isLocked(), true);
    assert.equal(snapshot.safePages[0].sha256, DIGEST);
    assert.equal(snapshot.safeText.files[0].name, 'safety-report.json');
    assert.equal(snapshot.readiness.ready, true);
    f.steps.push('publish-end');
    return 'committed';
  });
  assert.equal(result, 'committed');
  assert.deepEqual(f.steps, ['lock', 'witness', 'readiness', 'prepare', 'pages',
    'witness', 'session-check',
    'publish-start', 'publish-end', 'unlock']);
});

test('derived safe text is removed under the lock after publication and after a late refusal', async () => {
  for (const refuse of [false, true]) {
    const f = fixture({
      cleanupPreparedInLock: async (broker, prepared) => {
        assert.equal(f.isLocked(), true);
        assert.equal(broker.marker, 'same-broker');
        assert.equal(prepared.safeText.files[0].name, 'safety-report.json');
        f.steps.push('cleanup');
      },
      ...(refuse ? { beforePublishInLock: async () => {
        f.steps.push('refuse');
        throw Object.assign(Error('stale'), { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
      } } : {}),
    });
    if (refuse) await assert.rejects(runPublicationInLock(f.deps, async () => {
      throw Error('publisher must not run');
    }), (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
    else assert.equal(await runPublicationInLock(f.deps, async () => 'committed'), 'committed');
    assert.equal(f.steps.at(-2), 'cleanup');
    assert.equal(f.steps.at(-1), 'unlock');
  }
});

test('a preview witness changed during package preparation closes before publication', async () => {
  let witnessDigest = DIGEST;
  let calls = 0;
  const f = fixture({
    verifyPreviewWitnessInLock: async () => {
      calls += 1;
      return { expectedPreviewDigest: witnessDigest };
    },
    bindPagesInLock: async () => {
      witnessDigest = 'b'.repeat(64);
      return [];
    },
  });
  let published = false;
  await assert.rejects(runPublicationInLock(f.deps, async () => {
    published = true;
  }), (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE' &&
    error.blockers.includes('PREVIEW_STALE'));
  assert.equal(calls, 2);
  assert.equal(published, false);
});

test('session change before publish refuses, but a completed publish result is preserved', async () => {
  let changed = false;
  const f = fixture({
    bindPagesInLock: async () => { changed = true; return []; },
    beforePublishInLock: async () => {
      if (changed) throw Object.assign(Error('cancelled'), { code: 'CANCELLED' });
    },
  });
  let entered = false;
  await assert.rejects(runPublicationInLock(f.deps, async () => {
    entered = true;
    return 'committed';
  }), (error) => error.code === 'CANCELLED');
  assert.equal(entered, false);

  const afterCommit = fixture();
  const result = await runPublicationInLock(afterCommit.deps, async () => {
    changed = true;
    return 'committed';
  });
  assert.equal(result, 'committed');
});

test('a completed callback with changed session is indeterminate and retains its result', async () => {
  const f = fixture();
  let current = true;
  const outcome = await runPublicationWithOutcome(f.deps,
    { releaseId: '22222222-2222-4222-8222-222222222222',
      isSessionCurrent: () => current,
      observeCurrentPointerInLock: async () => ({ releaseId:
        '22222222-2222-4222-8222-222222222222', manifestSha256: DIGEST }) }, async () => {
      current = false;
      return { current: { releaseId: '22222222-2222-4222-8222-222222222222',
        manifestSha256: DIGEST } };
    });
  assert.equal(outcome.state, 'indeterminate');
  assert.equal(outcome.releaseId, '22222222-2222-4222-8222-222222222222');
  assert.equal(outcome.callback.kind, 'returned');
  assert.equal(outcome.callback.value.current.manifestSha256, DIGEST);
  assert.equal(f.isLocked(), false);
});

test('a callback error after entry is indeterminate; a gate failure still rejects before entry', async () => {
  const released = '22222222-2222-4222-8222-222222222222';
  const f = fixture();
  const outcome = await runPublicationWithOutcome(f.deps,
    { releaseId: released, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => null },
    async () => { throw Object.assign(Error('write uncertain'), { code: 'PATH_IO' }); });
  assert.equal(outcome.state, 'indeterminate');
  assert.equal(outcome.callback.kind, 'threw');
  assert.equal(outcome.callback.error.code, 'PATH_IO');

  const blocked = fixture({ beforePublishInLock: async () => {
    throw Object.assign(Error('cancelled'), { code: 'CANCELLED' });
  } });
  let called = false;
  await assert.rejects(runPublicationWithOutcome(blocked.deps,
    { releaseId: released, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => null },
    async () => { called = true; }), (error) => error.code === 'CANCELLED');
  assert.equal(called, false);
});

test('write-free plan credential preflight sees bound snapshot and rejects before publisher entry', async () => {
  const released = '22222222-2222-4222-8222-222222222222';
  let observed = false;
  let published = false;
  const f = fixture({ beforePublishInLock: async (_broker, snapshot) => {
    assert.equal(snapshot.readiness.previewDigest, DIGEST);
    assert.equal(snapshot.safePages[0].sha256, DIGEST);
    throw Object.assign(Error('stale plan'), { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  } });
  await assert.rejects(runPublicationWithOutcome(f.deps,
    { releaseId: released, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => { observed = true; return null; } },
    async () => { published = true; }),
  (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
  assert.equal(published, false);
  assert.equal(observed, false);
});

test('normal callback outcome is complete; a lock exit error keeps its pointer fact', async () => {
  const releaseId = '22222222-2222-4222-8222-222222222222';
  const f = fixture();
  const value = { current: { releaseId, manifestSha256: DIGEST } };
  const complete = await runPublicationWithOutcome(f.deps,
    { releaseId, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => value.current }, async () => value);
  assert.deepEqual(complete, { state: 'complete', releaseId, value,
    observedPointer: value.current });

  const brokenExit = fixture();
  const originalLock = brokenExit.deps.withLock;
  brokenExit.deps.withLock = async (inside) => {
    await originalLock(inside);
    throw Error('lock exit failed after callback');
  };
  const uncertain = await runPublicationWithOutcome(brokenExit.deps,
    { releaseId, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => value.current }, async () => value);
  assert.equal(uncertain.state, 'indeterminate');
  assert.equal(uncertain.callback.kind, 'returned');
  assert.deepEqual(uncertain.callback.value, value);
  assert.match(uncertain.lockError.message, /lock exit failed/u);
});

test('a returned receipt never completes without an independent matching pointer', async () => {
  const releaseId = '22222222-2222-4222-8222-222222222222';
  const receipt = { current: { releaseId, manifestSha256: DIGEST } };
  for (const observed of [null,
    { releaseId: '33333333-3333-4333-8333-333333333333', manifestSha256: DIGEST },
    { releaseId, manifestSha256: 'b'.repeat(64) }]) {
    const f = fixture();
    const outcome = await runPublicationWithOutcome(f.deps,
      { releaseId, isSessionCurrent: () => true,
        observeCurrentPointerInLock: async () => {
          assert.equal(f.isLocked(), true);
          return observed;
        } }, async () => receipt);
    assert.equal(outcome.state, 'indeterminate');
    assert.deepEqual(outcome.observedPointer, observed);
    assert.equal(outcome.callback.kind, 'returned');
  }
  const unreadable = fixture();
  const outcome = await runPublicationWithOutcome(unreadable.deps,
    { releaseId, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => { throw Error('pointer unreadable'); } },
    async () => receipt);
  assert.equal(outcome.state, 'indeterminate');
  assert.match(outcome.observationError.message, /pointer unreadable/u);
});

test('a malformed callback receipt remains indeterminate with the observed pointer retained', async () => {
  const releaseId = '22222222-2222-4222-8222-222222222222';
  const observed = { releaseId, manifestSha256: DIGEST };
  const outcome = await runPublicationWithOutcome(fixture().deps,
    { releaseId, isSessionCurrent: () => true,
      observeCurrentPointerInLock: async () => observed },
    async () => ({ current: null }));
  assert.equal(outcome.state, 'indeterminate');
  assert.deepEqual(outcome.observedPointer, observed);
  assert.equal(outcome.callback.kind, 'returned');
});

test('missing or malformed durable preview witness never reaches readiness or publication', async () => {
  for (const verifier of [undefined, async () => ({ expectedPreviewDigest: 'bad' })]) {
    const f = fixture({ verifyPreviewWitnessInLock: verifier });
    await assert.rejects(runPublicationInLock(f.deps, async () => {
      throw Error('publisher was reached');
    }), (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
    assert.equal(f.steps.includes('readiness'), false);
    assert.equal(f.steps.includes('publish-start'), false);
  }
});

test('readiness blockers or image binding drift close before the callback', async () => {
  for (const override of [
    { readinessInLock: async () => ({ ready: false, blockers: ['IMAGE_STALE'],
      contextDigest: DIGEST, previewDigest: DIGEST, renderDigest: DIGEST }) },
    { bindPagesInLock: async () => { throw Object.assign(Error('drift'),
      { code: 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT' }); } },
  ]) {
    const f = fixture(override);
    let published = false;
    await assert.rejects(runPublicationInLock(f.deps, async () => {
      published = true;
    }));
    assert.equal(published, false);
    assert.equal(f.isLocked(), false);
  }
});

test('a readiness implementation cannot certify a different preview digest', async () => {
  const f = fixture({ readinessInLock: async () => ({ ready: true, blockers: [],
    contextDigest: DIGEST, previewDigest: 'b'.repeat(64), renderDigest: DIGEST }) });
  let published = false;
  await assert.rejects(runPublicationInLock(f.deps, async () => { published = true; }),
    (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
  assert.equal(published, false);
});
