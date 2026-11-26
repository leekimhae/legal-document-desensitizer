export function closedDenial(response, requestId, allowed, messages, { exact, requireFact }) {
  requireFact(exact(response, ['protocolVersion', 'requestId', 'ok', 'error'])
    && response.protocolVersion === 1 && response.requestId === requestId && response.ok === false
    && exact(response.error, ['code', 'message']), 'OPEN_DENIAL_ENVELOPE');
  const { code, message } = response.error;
  requireFact(!['PATH_RECOVERY', 'ISOLATION_REQUIRED'].includes(code), code === 'PATH_RECOVERY' ? code : 'ISOLATION_REQUIRED');
  requireFact(allowed.includes(code) && message === messages[code], 'UNEXPECTED_DENIAL');
  return code;
}

// Serialized into the pinned packaged renderer. Only the projected rows cross the pipe.
export function createRendererProbe(fixture, settings, helpers) {
  const { documentPath, closedDenial, digest, exact, requireFact, uuid } = helpers;
  const { denialMessages, expiryMarginMs, ttlMs, g3TtlMs } = settings;
  const { original, safeV1, safeV2 } = fixture;
  const steps = {};
  const activeId = () => document.querySelector('.workspace-tools summary code')?.title;
  const byHash = new Set();
  let workspaceId, sourceId, g3, mode = 'idle', invalid, publishing, lastDenialCode, stopWatching;
  const stamp = () => ({ utc: new Date().toISOString(), monoMs: performance.now() });
  const sha = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
  const sameVersion = (a, b) => a.releaseId === b.releaseId && a.manifestSha256 === b.manifestSha256;
  const version = value => {
    requireFact(exact(value, ['releaseId', 'manifestSha256']) && uuid(value.releaseId)
      && digest(value.manifestSha256), 'VERSION_BINDING');
    return { releaseId: value.releaseId, manifestSha256: value.manifestSha256 };
  };
  const guard = () => {
    requireFact(!invalid && location.hash === '#publish'
      && activeId() === workspaceId && document.querySelector('[data-release-panel]'), 'SCOPE_CHANGED');
  };
  const elapsed = (start, end) => [end.monoMs - start.monoMs, Date.parse(end.utc) - Date.parse(start.utc)];
  const live = (grant, at) => requireFact(elapsed(grant.sent, at).every(ms => ms >= 0 && ms < grant.ttlMs), 'GRANT_NOT_LIVE');
  function correlated(response, requestId) {
    requireFact(response?.protocolVersion === 1 && response.requestId === requestId, 'RESPONSE_CORRELATION');
    if (['PATH_RECOVERY', 'ISOLATION_REQUIRED'].includes(response.error?.code)) {
      throw new Error(response.error.code);
    }
  }
  async function ask(key, action, fields, project) {
    guard();
    const requestId = crypto.randomUUID();
    const sent = stamp();
    const response = await window.caseRelease.request({ protocolVersion: 1, requestId, workspaceId, action, ...fields });
    const received = stamp();
    guard();
    correlated(response, requestId);
    const projection = await project(response, requestId);
    const row = { action, requestId, sent, received, ok: response.ok, ...projection };
    steps[key] = row;
    return row;
  }
  function success(response, fields) {
    requireFact(exact(response, ['protocolVersion', 'requestId', 'ok', 'result']) && response.ok === true
      && exact(response.result, fields), 'POSITIVE_RESPONSE');
    return response.result;
  }
  const status = key => ask(key, 'release.status', {}, response => {
    requireFact(response.ok === true, 'STATUS_RESPONSE');
    return version(response.result.current);
  });
  async function grant(key, expected, grantTtlMs = ttlMs) {
    let grantId;
    const row = await ask(key, 'access.grant', { ttlMs: grantTtlMs, clientToken: crypto.randomUUID() }, async response => {
      const result = success(response, ['grantId', 'ttlMs', 'releaseId', 'manifestSha256']);
      requireFact(uuid(result.grantId) && result.ttlMs === grantTtlMs && sameVersion(result, expected), 'GRANT_BINDING');
      grantId = result.grantId;
      const grantSha256 = await sha(grantId);
      requireFact(!byHash.has(grantSha256), 'INDEPENDENT_GRANTS');
      byHash.add(grantSha256);
      return { ...version(expected), ttlMs: grantTtlMs, grantSha256 };
    });
    return { ...row, grantId, path: await documentPath(row.releaseId, sourceId) };
  }
  async function positive(key, grant, marker) {
    const row = await ask(key, 'access.read', { grantId: grant.grantId, path: grant.path }, response => {
      const result = success(response, ['material', 'headingOrigin']);
      const { material } = result;
      const inner = grant.path.split('/').slice(2).join('/');
      requireFact(exact(material, ['documentId', 'path', 'heading', 'paragraphs', 'byteSize', 'digest'])
        && material.documentId === inner.slice('documents/'.length, -3) && material.path === inner
        && digest(material.digest) && Number.isSafeInteger(material.byteSize) && material.byteSize > 0
        && (material.heading === null || typeof material.heading === 'string')
        && Array.isArray(material.paragraphs) && material.paragraphs.every(line => typeof line === 'string'), 'MATERIAL_BINDING');
      const body = [material.heading, ...material.paragraphs].join('\n');
      const other = marker === safeV1 ? safeV2 : safeV1;
      requireFact(body.includes(marker) && !body.includes(original) && !body.includes(other), 'SYNTHETIC_BODY_CHECK');
      return { grantSha256: grant.grantSha256, path: grant.path, documentSha256: material.digest, bytes: material.byteSize };
    });
    live(grant, row.received);
  }
  const revoke = (key, grant) => ask(key, 'access.revoke', { grantId: grant.grantId, clientToken: crypto.randomUUID() }, response => {
    requireFact(success(response, ['revoked']).revoked === true, 'REVOKE_RESPONSE');
    return { grantSha256: grant.grantSha256 };
  });
  const deny = (key, grant, allowed) => ask(key, 'access.read', { grantId: grant.grantId, path: grant.path },
    (response, requestId) => {
      if (Object.hasOwn(denialMessages, response.error?.code)) lastDenialCode = response.error.code;
      return { grantSha256: grant.grantSha256, path: grant.path,
        code: closedDenial(response, requestId, allowed, denialMessages, helpers) };
    });
  const pointer = (key, grant) => ask(key, 'access.read', { grantId: grant.grantId, path: 'current.json' }, async response => {
    const result = success(response, ['path', 'text', 'sha256']);
    requireFact(result.path === 'current.json' && typeof result.text === 'string'
      && result.text.length < 512 && digest(result.sha256) && await sha(result.text) === result.sha256, 'POINTER_DIGEST');
    const parsed = JSON.parse(result.text);
    requireFact(exact(parsed, ['schemaVersion', 'releaseId', 'manifestSha256']) && parsed.schemaVersion === 1
      && sameVersion(parsed, grant), 'POINTER_BINDING');
    return { ...version({ releaseId: parsed.releaseId, manifestSha256: parsed.manifestSha256 }),
      grantSha256: grant.grantSha256, path: 'current.json', pointerSha256: result.sha256 };
  });
  function tapBefore(request) {
    if (mode === 'idle' || mode === 'between' || request.action === 'release.status' || request.action === 'release.plan') return;
    if (mode !== 'wait-publish' || request.action !== 'release.publish' || publishing
      || request.workspaceId !== workspaceId || !uuid(request.releaseId) || request.releaseId === g3.releaseId
      || !uuid(request.requestId) || !digest(request.planDigest) || !digest(request.expectedPreviewDigest)) {
      invalid = true;
      return;
    }
    const sent = stamp();
    try { guard(); live(g3, sent); }
    catch { invalid = true; return; }
    publishing = { sent, action: request.action, requestId: request.requestId, requestedReleaseId: request.releaseId,
      planDigest: request.planDigest, previewDigest: request.expectedPreviewDigest };
  }
  function tapAfter(request, answer) {
    if (mode === 'observing' && request.action === 'release.status' && request.workspaceId === workspaceId) {
      try {
        guard();
        if (answer.ok === false && answer.error.code === 'BUSY') return;
        requireFact(answer.ok === true && sameVersion(answer.result.current, steps.publish), 'PUBLICATION_BINDING');
        mode = 'published';
      } catch { invalid = true; }
      return;
    }
    if (!publishing || request.requestId !== publishing.requestId) return;
    try {
      guard();
      const received = stamp();
      live(g3, received);
      requireFact(answer.requestId === publishing.requestId && answer.ok === true
        && exact(answer.result, ['current', 'reached']), 'PUBLISH_RESPONSE');
      const current = version(answer.result.current);
      requireFact(current.releaseId === publishing.requestedReleaseId && current.manifestSha256 !== g3.manifestSha256,
        'PUBLICATION_BINDING');
      steps.publish = { ...publishing, ...current, received, ok: true };
      mode = 'observing';
    } catch { invalid = true; }
  }
  function watchScope() {
    guard();
    const workspaceCode = document.querySelector('.workspace-tools summary code');
    const invalidate = () => { invalid = true; };
    window.addEventListener('hashchange', invalidate);
    const observer = new MutationObserver(records => {
      if (activeId() !== workspaceId || records.some(record => record.target === workspaceCode
        || Array.from(record.removedNodes).some(node => node === workspaceCode || node.contains(workspaceCode)))) invalid = true;
    });
    observer.observe(document.querySelector('.workspace-tools'), { subtree: true, childList: true, attributes: true,
      attributeFilter: ['title'] });
    stopWatching = () => {
      observer.disconnect();
      window.removeEventListener('hashchange', invalidate);
    };
  }
  async function prepare(expectedId) {
    requireFact(mode === 'idle', 'PROBE_REENTRY');
    workspaceId = activeId();
    requireFact(uuid(workspaceId) && workspaceId === expectedId, 'WORKSPACE_BINDING');
    watchScope();
    mode = 'checks';
    const requestId = crypto.randomUUID();
    const listed = await window.caseWorkspace.request({ protocolVersion: 1, requestId, action: 'list-imports' });
    const documents = listed?.imports?.documents;
    requireFact(listed?.ok === true && listed.requestId === requestId && listed.workspace?.workspaceId === workspaceId
      && listed.workspace.storageFormat === 'activation-v2' && Array.isArray(documents)
      && [1, 2].includes(documents.length)
      && documents.every(doc => uuid(doc.materialId))
      && new Set(documents.map(doc => doc.materialId)).size === documents.length, 'SYNTHETIC_CASE_BINDING');
    // Legacy single-TXT cases remain usable; v6 requires exactly the frozen scan + TXT.
    const text = documents.filter(doc => doc.extension === '.txt' && doc.name === 'single.txt');
    const scans = documents.filter(doc => doc.extension === '.pdf' && doc.name === 'synthetic-small-scan.pdf'
      && doc.bytes === 46383 && doc.sha256 === '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828');
    requireFact(text.length === 1 && (documents.length === 1 || scans.length === 1), 'SYNTHETIC_CASE_BINDING');
    sourceId = text[0].materialId;
    await status('v1');
    const v1 = version({ releaseId: steps.v1.releaseId, manifestSha256: steps.v1.manifestSha256 });
    const g1 = await grant('g1', v1);
    await positive('p1', g1, safeV1);
    await revoke('revoke', g1);
    live(g1, (await deny('d1', g1, ['PATH_REVOKED'])).received);
    const g2 = await grant('g2', v1);
    await positive('p2', g2, safeV1);
    const threshold = g2.received.monoMs + ttlMs + expiryMarginMs;
    while (performance.now() < threshold) {
      await new Promise(resolve => setTimeout(resolve, Math.ceil(threshold - performance.now())));
    }
    guard();
    requireFact(elapsed(g2.received, stamp()).every(ms => ms >= ttlMs + expiryMarginMs), 'A2_EXPIRY_PROOF');
    await deny('d2', g2, ['PATH_REVOKED', 'PATH_EXPIRED']);
    stopWatching();
    mode = 'between';
    return true;
  }
  async function arm() {
    requireFact(mode === 'between', 'PROBE_REENTRY');
    watchScope();
    mode = 'checks';
    g3 = await grant('g3', { releaseId: steps.v1.releaseId, manifestSha256: steps.v1.manifestSha256 }, g3TtlMs);
    await positive('p3', g3, safeV1);
    live(g3, (await pointer('before', g3)).received);
    mode = 'wait-publish';
    return true;
  }
  async function finish() {
    while (mode === 'wait-publish' || mode === 'observing') {
      guard();
      live(g3, stamp());
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    requireFact(mode === 'published', 'UI_PUBLICATION_UNOBSERVED');
    live(g3, stamp());
    const current = await status('v2');
    requireFact(sameVersion(current, steps.publish), 'PUBLICATION_BINDING');
    live(g3, stamp());
    live(g3, (await deny('d3', g3, ['PUBLICATION_CHANGED'])).received);
    const g4 = await grant('g4', { releaseId: current.releaseId, manifestSha256: current.manifestSha256 });
    await pointer('after', g4);
    await positive('p4', g4, safeV2);
    await revoke('cleanup', g4);
    stopWatching();
    mode = 'finished';
    return { workspaceId, sourceId, steps };
  }
  const snapshot = () => ({ workspaceId, sourceId, steps, lastDenialCode });
  return Object.freeze({ prepare, arm, finish, tapBefore, tapAfter, snapshot });
}
