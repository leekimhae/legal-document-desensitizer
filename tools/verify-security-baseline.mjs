import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const gitObjectPattern = /^[0-9a-f]{40}$/;
const sha256Pattern = /^[0-9a-f]{64}$/;
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const expectedReportSha256 = '56b8dd8ed588dc18047a7d6b003630d752262a8b43238c3a362327a181d19db7';

const expectedPolicy = {
  defaultMode: 'offline',
  networkDefault: 'deny-all',
  allowedInputSchemes: ['file'],
  remoteMaterialRule: 'only-lawyer-approved-deidentified-output-may-cross-an-explicit-export-boundary',
  dynamicDownloads: 'prohibited',
  publicHttpServices: 'prohibited',
  requiredEnvironment: {
    MINERU_MODEL_SOURCE: 'local',
    HF_HUB_OFFLINE: '1',
    TRANSFORMERS_OFFLINE: '1',
  },
  modelLoading: {
    trustRemoteCode: false,
    allowModelRepositoryCode: false,
    allowUntrustedPickle: false,
    requireSha256Manifest: true,
    preferredFormats: ['safetensors', 'onnx'],
  },
  markitdown: {
    allowUriInput: false,
    enablePlugins: false,
    allowAzureConverters: false,
    allowYoutubeConverter: false,
    allowLlmClient: false,
    allowExiftoolPath: false,
    allowGenericArchiveConverter: false,
  },
  commandExecution: {
    allowShell: false,
    allowUserExecutablePath: false,
    requireExecutableSha256: true,
    requireArgumentArray: true,
  },
  parserLimits: [
    'input-bytes',
    'page-count',
    'pixel-count',
    'archive-member-count',
    'archive-uncompressed-bytes',
    'archive-compression-ratio',
    'archive-recursion-depth',
    'cpu-time',
    'memory',
    'wall-clock-time',
  ],
  supplyChain: {
    requireResolvedPlatformLocks: true,
    requireOfflineArtifacts: true,
    requireArtifactHashes: true,
    requireCycloneDxSbom: true,
    requireReleaseTimeLicenseAndVulnerabilityRescan: true,
  },
};

const expectedSources = new Map([
  ['reference-source', {
    revision: '033b1e545bddf43d96d626d2b97783ef9316cb83',
    decision: 'ideas-only-independent-implementation',
    evidence: [
      ['requirements.txt', '745d81ac56bd77b0c5302ef96731f7affd905b8a', 739, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/requirements.txt'],
      ['llm_layer.py', '174cb292bf95d53c612f72d8ee446e2dd5ba6557', 13955, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/llm_layer.py'],
      ['ner_interface.py', '12bbd80da0f6a5f5e2040c275a87afb84848de14', 25293, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/ner_interface.py'],
      ['desensitize.py', 'aafd387d2f0d6054d644d0abb371cf333083ca3f', 290437, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/desensitize.py'],
      ['scripts/dev/api-push.py', '6879e92c564bc11e702b0256ebf4715bafc0de9b', 16660, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/scripts/dev/api-push.py'],
      ['scripts/dev/git-push-api.py', '70b0a74622692b0b7fa737cb1a3fcd5cf570496a', 18507, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/scripts/dev/git-push-api.py'],
    ],
  }],
  ['reference-format-converter', {
    revision: '033b1e545bddf43d96d626d2b97783ef9316cb83',
    decision: 'excluded',
    evidence: [
      ['format-converter/package-lock.json', '701beb18667c8e008615d3310b55ab0f7d45f794', 44772, 'https://github.com/Lirunyi-123/legal-document-desensitizer/blob/033b1e545bddf43d96d626d2b97783ef9316cb83/format-converter/package-lock.json'],
    ],
  }],
  ['markitdown', {
    revision: 'e57e33291f10e1bb9e3ae26885f735477994f48d',
    decision: 'candidate-local-adapter-only',
    evidence: [
      ['packages/markitdown/pyproject.toml', 'd4c20a402c75a76323d0b614a32d54cb382968c8', 2877, 'https://github.com/microsoft/markitdown/blob/e57e33291f10e1bb9e3ae26885f735477994f48d/packages/markitdown/pyproject.toml'],
      ['packages/markitdown/src/markitdown/_markitdown.py', '5090113368d7d806b9b54188a74704aa91e9e210', 32249, 'https://github.com/microsoft/markitdown/blob/e57e33291f10e1bb9e3ae26885f735477994f48d/packages/markitdown/src/markitdown/_markitdown.py'],
      ['packages/markitdown/src/markitdown/converters/_zip_converter.py', '3d388a7812aa6e62dcf24751a9d092144703a6b8', 3714, 'https://github.com/microsoft/markitdown/blob/e57e33291f10e1bb9e3ae26885f735477994f48d/packages/markitdown/src/markitdown/converters/_zip_converter.py'],
      ['packages/markitdown/src/markitdown/converters/_exiftool.py', 'f605024fd7370aec71800b3b8a5b7dc23d5caf6d', 1448, 'https://github.com/microsoft/markitdown/blob/e57e33291f10e1bb9e3ae26885f735477994f48d/packages/markitdown/src/markitdown/converters/_exiftool.py'],
    ],
  }],
  ['mineru-source', {
    revision: '4fe4bde114a23ee5dd637eae99b767f4669bf58c',
    decision: 'candidate-vlm-local-library-only',
    evidence: [
      ['pyproject.toml', '8c77c62388d08ffebd0ddc156452b69228b6c753', 4534, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/pyproject.toml'],
      ['mineru/utils/models_download_utils.py', 'd059132bb2d7bca06a898b47b970e5b21b59ba03', 13159, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/utils/models_download_utils.py'],
      ['mineru/cli/public_http_client_policy.py', 'e14420303200c21b0a903289eb827ba422d07b14', 2103, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/cli/public_http_client_policy.py'],
      ['mineru/model/utils/pytorchocr/base_ocr_v20.py', '96af9ef6d2816251ea4f3ce8fcd2b5ccdf98e9a6', 4455, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/model/utils/pytorchocr/base_ocr_v20.py'],
      ['mineru/model/table/rec/slanet_plus/table_structure_utils.py', 'f865ff2908ad480fe66aa12818f9f8e8cdcee4cf', 14381, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/model/table/rec/slanet_plus/table_structure_utils.py'],
      ['mineru/model/vlm/lmdeploy_server.py', '1ed8016f730a4e6db5c4f43b9760d7676df2303a', 3312, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/model/vlm/lmdeploy_server.py'],
      ['mineru/utils/llm_aided.py', '9340858efe4237e1ce30a39a068dc08ec9a790ba', 12787, 'https://github.com/opendatalab/MinerU/blob/4fe4bde114a23ee5dd637eae99b767f4669bf58c/mineru/utils/llm_aided.py'],
    ],
  }],
  ['mineru-vlm-weights', {
    revision: 'bff20d4ae2bf202df9f45284b4d43681555a97ed',
    decision: 'candidate-local-safetensors-only',
    evidence: [{
      path: 'Hugging Face model tree',
      url: 'https://huggingface.co/api/models/opendatalab/MinerU2.5-Pro-2605-1.2B/revision/bff20d4ae2bf202df9f45284b4d43681555a97ed',
      reportedRevision: 'bff20d4ae2bf202df9f45284b4d43681555a97ed',
      fileCount: 13,
      extensionCounts: {
        '.gitattributes': 1,
        '.jinja': 1,
        '.json': 8,
        '.md': 1,
        '.safetensors': 1,
        '.txt': 1,
      },
      observedExecutableSource: false,
    }],
  }],
  ['mineru-pipeline-weights', {
    revision: 'ed6b654c018d742e65a17671e379c5e6ecc87ec9',
    decision: 'blocked',
    evidence: [{
      path: 'Hugging Face model tree',
      url: 'https://huggingface.co/api/models/opendatalab/PDF-Extract-Kit-1.0/revision/ed6b654c018d742e65a17671e379c5e6ecc87ec9',
      reportedRevision: 'ed6b654c018d742e65a17671e379c5e6ecc87ec9',
      fileCount: 187,
      extensionCounts: {
        '.bin': 1,
        '.gitattributes': 1,
        '.info': 21,
        '.json': 45,
        '.md': 10,
        '.mdl': 3,
        '.msc': 3,
        '.mv': 3,
        '.onnx': 4,
        '.pdiparams': 21,
        '.pdmodel': 21,
        '.pt': 4,
        '.pth': 29,
        '.py': 5,
        '.safetensors': 7,
        '.txt': 3,
        '.yaml': 5,
        '.yml': 1,
      },
      observedExecutableSource: true,
      observedPotentiallyPickleCompatibleExtensions: ['.bin', '.pt', '.pth'],
      observedBinaryModelExtensions: ['.onnx', '.pdiparams', '.pdmodel', '.safetensors'],
      licenseCarryForward: 'AGPL-3.0 repository declaration with incomplete per-submodel clarity',
    }],
  }],
  ['demo-prototype', {
    revision: '17c819e5d4b0630b45bca8fd6e434635cf2bd4e8656a932355240c1681cf951a',
    revisionType: 'sha256',
    decision: 'prototype-only-not-a-product-runtime-baseline',
    evidence: [
      { path: 'demo/package.json', sha256: '64cdbf10e5659c5ae9c420ea178bd070257c82751616ae84cd3d095bd1e77f72' },
      { path: 'demo/pnpm-lock.yaml', sha256: '17c819e5d4b0630b45bca8fd6e434635cf2bd4e8656a932355240c1681cf951a' },
    ],
  }],
]);

const expectedFindings = [
  ['reference-remote-llm', 'network-egress', 'critical', ['reference-source'], 'excluded', 'Do not copy the reference network layer; the product core must not send case material to OpenAI-compatible or other remote endpoints.'],
  ['reference-unpinned-python', 'supply-chain', 'high', ['reference-source'], 'excluded', 'Do not reuse the lower-bound-only requirements; create a complete platform lock and hash manifest for independently selected dependencies.'],
  ['reference-github-push-scripts', 'remote-mutation-and-credential-access', 'critical', ['reference-source'], 'excluded', 'Do not copy or ship GitHub push helpers; keep this repository without a remote and never push without explicit user consent.'],
  ['reference-external-ocr-process', 'process-execution', 'high', ['reference-source'], 'excluded', 'Replace external executable discovery with an independently designed allowlisted worker and executable hash verification.'],
  ['format-converter-copyleft-closure', 'copyleft-and-native-supply-chain', 'high', ['reference-format-converter'], 'excluded', 'Keep the component excluded; any future review must cover sharp/libvips LGPL terms, platform binaries and malicious parser inputs.'],
  ['markitdown-unbounded-url-fetch', 'ssrf-and-resource-exhaustion', 'critical', ['markitdown'], 'blocked-by-adapter', 'Never pass user strings to the URI converter; accept only authorized local streams and enforce process-level egress denial.'],
  ['markitdown-remote-integrations', 'privacy-egress', 'critical', ['markitdown'], 'excluded', 'Do not install all, Azure or YouTube extras and never provide Azure endpoints or an LLM client.'],
  ['markitdown-plugin-external-execution', 'dynamic-code-loading-and-process-execution', 'high', ['markitdown'], 'blocked-by-adapter', 'Force enable_plugins=false in a sealed environment and do not expose exiftool_path.'],
  ['markitdown-archive-resource-exhaustion', 'decompression-bomb', 'high', ['markitdown'], 'blocked-by-adapter', 'Disable the generic archive converter; preflight Office containers and enforce member, ratio, size, depth, memory and time limits.'],
  ['candidate-unlocked-python-closures', 'supply-chain', 'high', ['markitdown', 'mineru-source'], 'release-blocked', 'Resolve minimal platform-specific locks, offline artifacts, hashes, licenses and CycloneDX SBOMs before packaging.'],
  ['mineru-auto-download-floating-config', 'dynamic-download-and-supply-chain', 'critical', ['mineru-source'], 'blocked-by-runtime-policy', 'Set local-only model mode, pre-stage hash-pinned artifacts and deny runtime egress; never fetch the floating master template.'],
  ['mineru-remote-service-ssrf-egress', 'ssrf-privacy-egress-and-service-exposure', 'critical', ['mineru-source'], 'excluded', 'Exclude http-client backends, server_url, Router/API Server, remote LLM helpers and S3 support from the product.'],
  ['mineru-model-config-execution', 'unsafe-deserialization-and-eval', 'critical', ['mineru-source', 'mineru-pipeline-weights'], 'blocked', 'Do not enable pipeline while its fixed model repository includes executable Python and pickle-compatible .bin/.pt/.pth payloads, or until unsafe torch.load fallback and config eval are removed and every model/config file is hash allowlisted.'],
  ['mineru-lmdeploy-shell-command', 'command-injection', 'critical', ['mineru-source'], 'excluded', 'Never ship or call the lmdeploy shell entrypoint; any future worker must use a fixed executable hash and argument array without a shell.'],
  ['mineru-license-restricted-pipeline', 'agpl-and-custom-commercial-terms', 'high', ['mineru-source', 'mineru-pipeline-weights'], 'blocked', 'Carry forward T00.2: no pipeline weight bundling until per-model licensing or a complete AGPL compliance design is approved.'],
  ['demo-known-vulnerabilities', 'known-vulnerabilities', 'high', ['demo-prototype'], 'prototype-only', 'Do not inherit the prototype runtime; if deployed separately, upgrade coherent React/RSC, Vite, esbuild and Vinext/image-size closures and retest.'],
].map(([id, category, severity, sources, status, resolution]) => ({ id, category, severity, sources, status, resolution }));

const expectedDemoAudit = {
  scannedAt: '2026-09-02',
  lockSha256: '17c819e5d4b0630b45bca8fd6e434635cf2bd4e8656a932355240c1681cf951a',
  dependencyCounts: { dependencies: 485, optionalDependencies: 73, totalDependencies: 558 },
  vulnerabilityCounts: { info: 0, low: 1, moderate: 1, high: 4, critical: 0 },
  advisories: [
    { id: 'GHSA-g7r4-m6w7-qqqr', package: 'esbuild', version: '0.27.3', severity: 'low', patched: '>=0.28.1' },
    { id: 'GHSA-v6wh-96g9-6wx3', package: 'vite', version: '8.0.13', severity: 'moderate', patched: '>=8.0.16' },
    { id: 'GHSA-fx2h-pf6j-xcff', package: 'vite', version: '8.0.13', severity: 'high', patched: '>=8.0.16' },
    { id: 'GHSA-wx67-qw84-cm4g', package: 'react-server-dom-webpack', version: '19.2.6', severity: 'high', patched: '>=19.2.8' },
    { id: 'GHSA-w3rx-r6r6-pgpr', package: 'image-size', version: '2.0.2', severity: 'high', patched: null },
    { id: 'GHSA-5p2g-fcmc-qvqq', package: 'image-size', version: '2.0.2', severity: 'high', patched: null },
  ],
};

const expectedFormatConverterAudit = {
  scannedAt: '2026-09-02',
  sourceLockBlob: '701beb18667c8e008615d3310b55ab0f7d45f794',
  dependencyCounts: { dependencies: 35, optionalDependencies: 42, totalDependencies: 77 },
  vulnerabilityCounts: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 },
  licenseFlags: [
    'sharp platform closures include LGPL-3.0-or-later combinations',
    'jszip metadata is (MIT OR GPL-3.0-or-later)',
  ],
  caveat: 'Advisory database snapshot only; exclusion remains in force for license and attack-surface reasons.',
};

const expectedReleaseGates = [
  ['reference-code-and-push-tools', 'Do not copy or package reference source, network helpers or GitHub push tools.'],
  ['markitdown-generic-and-remote-entrypoints', 'Expose only authorized local streams through a minimal converter allowlist; exclude URL, cloud, LLM, plugin, ExifTool and generic archive entrypoints.'],
  ['mineru-runtime-downloads', 'No auto probing, model/config download or floating master URL may run in installation, startup or case processing.'],
  ['mineru-remote-services', 'Do not expose http-client, server_url, Router/API Server, remote LLM or S3 features.'],
  ['mineru-lmdeploy-shell', 'Do not ship or invoke the lmdeploy os.system entrypoint.'],
  ['mineru-pipeline-unsafe-loading', 'Do not enable pipeline while model-repository Python, pickle-compatible .bin/.pt/.pth payloads, config eval or non-weights-only torch loading remains reachable.'],
  ['mineru-pipeline-license', 'Do not bundle PDF-Extract-Kit pipeline weights until per-model licensing or an approved AGPL compliance design exists.'],
  ['resolved-offline-supply-chain', 'Do not release MarkItDown or MinerU until platform locks, offline artifacts, hashes, licenses and an SBOM are verified.'],
  ['prototype-runtime-reuse', 'Do not promote the current Vinext/Vite concept-demo dependency graph into the product runtime.'],
].map(([id, resolution]) => ({ id, status: 'blocked', resolution }));

const expectedFollowUps = [
  'T00.4 add fixed benign and malicious parser samples with expected failures',
  'T00.5 encode process isolation and network denial in the architecture decision',
  'T03.1 resolve and hash-pin the minimal MarkItDown platform closure',
  'T04.1 choose the MinerU backend and pin every source, model, config and runtime artifact',
  'T09.5 rerun vulnerability and license scans against the exact shipped SBOM',
];

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizedSha256(text) {
  const normalized = `${text.replace(/\r\n/g, '\n').trimEnd()}\n`;
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function validatePolicy(policy) {
  invariant(policy?.networkDefault === 'deny-all', 'network default must remain deny-all');
  invariant(isDeepStrictEqual(policy?.allowedInputSchemes, ['file']), 'allowed input schemes must remain local-file-only');
  invariant(policy?.dynamicDownloads === 'prohibited', 'dynamic downloads must remain prohibited');
  invariant(policy?.requiredEnvironment?.MINERU_MODEL_SOURCE === 'local', 'MINERU_MODEL_SOURCE must remain local');
  invariant(policy?.modelLoading?.trustRemoteCode === false, 'trustRemoteCode must remain false');
  invariant(policy?.modelLoading?.allowModelRepositoryCode === false, 'model repository code must remain prohibited');
  invariant(policy?.modelLoading?.allowUntrustedPickle === false, 'untrusted pickle-compatible weights must remain prohibited');
  invariant(policy?.markitdown?.enablePlugins === false, 'MarkItDown plugin discovery must remain disabled');
  invariant(isDeepStrictEqual(policy, expectedPolicy), 'security policy does not match the reviewed T00.3 baseline');
}

function validateSource(source, expected) {
  invariant(source.revision === expected.revision, `${source.id} revision does not match reviewed evidence`);
  invariant(source.decision === expected.decision, `${source.id} decision does not match the reviewed T00.3 audit`);
  if (expected.revisionType !== undefined) {
    invariant(source.revisionType === expected.revisionType, `${source.id} revision type does not match reviewed evidence`);
  } else {
    invariant(source.revisionType === undefined, `${source.id} has an unexpected revision type`);
    invariant(gitObjectPattern.test(source.revision), `${source.id} revision must be a Git object id`);
  }
  invariant(Array.isArray(source.evidence) && source.evidence.length === expected.evidence.length, `${source.id} evidence list does not match reviewed evidence`);

  for (let index = 0; index < expected.evidence.length; index += 1) {
    const actualEvidence = source.evidence[index];
    const expectedEvidence = expected.evidence[index];
    if (Array.isArray(expectedEvidence)) {
      const [path, sha, size, url] = expectedEvidence;
      invariant(gitObjectPattern.test(actualEvidence.sha ?? ''), `${source.id} evidence sha must be a Git object id`);
      invariant(actualEvidence.path === path && actualEvidence.sha === sha && actualEvidence.size === size,
        `${source.id} evidence identity does not match: ${path}`);
      invariant(actualEvidence.url === url, `${source.id} evidence URL does not match: ${path}`);
    } else {
      invariant(isDeepStrictEqual(actualEvidence, expectedEvidence), `${source.id} evidence identity does not match: ${expectedEvidence.path}`);
    }
  }
}

export function validateSecurityBaseline(baseline, reportText) {
  invariant(baseline?.schemaVersion === 1, 'schemaVersion must be 1');
  invariant(baseline?.auditId === 'T00.3', 'auditId must be T00.3');
  invariant(baseline?.auditedAt === '2026-09-02', 'audit date does not match the reviewed T00.3 snapshot');
  invariant(baseline?.scopeNote === 'Static source, manifest, model-tree and advisory review only; no upstream code or model was executed.', 'scope note must preserve the static-audit limitation');
  validatePolicy(baseline.policy);

  invariant(Array.isArray(baseline.sources) && baseline.sources.length === expectedSources.size, 'baseline must contain exactly seven reviewed sources');
  const seenSources = new Set();
  for (const source of baseline.sources) {
    invariant(expectedSources.has(source.id), `unexpected source: ${source.id}`);
    invariant(!seenSources.has(source.id), `duplicate source: ${source.id}`);
    seenSources.add(source.id);
    validateSource(source, expectedSources.get(source.id));
  }

  invariant(isDeepStrictEqual(baseline.findings, expectedFindings), 'findings do not match the reviewed T00.3 decisions');
  invariant(isDeepStrictEqual(baseline.auditSnapshots?.demoPnpmProduction, expectedDemoAudit), 'Demo npm advisory snapshot does not match the reviewed audit');
  invariant(isDeepStrictEqual(baseline.auditSnapshots?.referenceFormatConverterPnpmProduction, expectedFormatConverterAudit), 'format-converter npm snapshot does not match the reviewed audit');
  invariant(isDeepStrictEqual(baseline.releaseGates, expectedReleaseGates), 'release gates do not match the reviewed T00.3 decisions');
  invariant(isDeepStrictEqual(baseline.requiredFollowUps, expectedFollowUps), 'required follow-ups do not match the reviewed T00.3 decisions');

  invariant(baseline.report?.path === 'docs/research/T00.3-依赖与安全审计.md', 'report path does not match T00.3');
  invariant(baseline.report?.normalizedSha256 === expectedReportSha256, 'report digest does not match the reviewed T00.3 audit');
  invariant(normalizedSha256(reportText) === expectedReportSha256, 'report content does not match the reviewed T00.3 audit');
}

async function verifyLocalPrototypeHashes(baseline) {
  const demo = baseline.sources.find(({ id }) => id === 'demo-prototype');
  invariant(demo !== undefined, 'demo-prototype source is required');
  for (const evidence of demo.evidence) {
    invariant(sha256Pattern.test(evidence.sha256 ?? ''), `${evidence.path} sha256 must be valid`);
    // These reviewed JSON/YAML files are text; Git checkout may use CRLF.
    // Preserve all other bytes, including trailing whitespace and final newlines.
    const file = (await readFile(resolve(repoRoot, evidence.path), 'utf8')).replaceAll('\r\n', '\n');
    const actual = createHash('sha256').update(file).digest('hex');
    invariant(actual === evidence.sha256, `${evidence.path} no longer matches the audited dependency snapshot`);
  }
}

async function main() {
  const baselinePath = resolve(process.argv[2] ?? resolve(repoRoot, 'references/security/T00.3-dependency-security-baseline.json'));
  const reportPath = resolve(process.argv[3] ?? resolve(repoRoot, 'docs/research/T00.3-依赖与安全审计.md'));
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const reportText = await readFile(reportPath, 'utf8');

  validateSecurityBaseline(baseline, reportText);
  await verifyLocalPrototypeHashes(baseline);

  const blocked = baseline.releaseGates.filter(({ status }) => status === 'blocked').length;
  console.log(`T00.3 security baseline: ${baseline.sources.length} sources, ${baseline.findings.length} findings, ${blocked} blocked release gates`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
