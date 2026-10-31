import { _ as _isoDateTime, Z as ZodISODateTime, t as timeoutSchema, D as DEFAULT_TIMEOUT_MS, f as failure, s as statusResponseSchema, a as statusSchema, r as reactExports, j as jsxRuntimeExports, E as ErrorNotice, b as _enum, d as array, e as strictObject, n as number, l as literal, g as string, u as uuidSchema, h as tuple, i as union, k as boolean, m as errorCodeSchema, p as partialRecord, o as record, q as uuid, v as ERROR_MESSAGES, w as discriminatedUnion, x as materialLabel, y as object, z as unknown, B as stages, C as stageFromHash, F as networkSignal, c as clientExports, A as AppErrorBoundary } from "./styles-CNE0jAk2.js";
function datetime(params) {
  return _isoDateTime(ZodISODateTime, params);
}
function checkedResponse(schema, raw, requestId) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success || parsed.data.requestId !== requestId) return failure(requestId, "INVALID_RESPONSE");
  return parsed.data;
}
async function boundedCall(call, schema, requestId, timeoutMs, onStop = () => {
}, signal) {
  if (signal?.aborted) return failure(requestId, "CANCELLED");
  return await new Promise((resolve) => {
    let settled = false;
    const finish = (response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolve(response);
    };
    const deadline = performance.now() + timeoutMs;
    const expire = () => {
      if (!settled) {
        finish(failure(requestId, "TIMEOUT"));
        onStop();
      }
    };
    const abort = () => {
      if (!settled) {
        finish(failure(requestId, "CANCELLED"));
        onStop();
      }
    };
    const timer = setTimeout(expire, timeoutMs);
    signal?.addEventListener("abort", abort, { once: true });
    void Promise.resolve().then(call).then((raw) => {
      if (performance.now() >= deadline) expire();
      else finish(checkedResponse(schema, raw, requestId));
    }).catch(() => finish(failure(requestId, "TRANSPORT_ERROR")));
  });
}
function createClient(bridge) {
  async function getStatus(options = {}) {
    const requestId = crypto.randomUUID();
    const timeout = timeoutSchema.safeParse(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (!timeout.success) return failure(requestId, "INVALID_REQUEST");
    if (options.signal?.aborted) return failure(requestId, "CANCELLED");
    const cancel = () => {
      void Promise.resolve().then(() => bridge.cancel({ requestId: crypto.randomUUID(), targetRequestId: requestId })).catch(() => {
      });
    };
    return await boundedCall(
      () => bridge.getStatus({ requestId, timeoutMs: timeout.data }),
      statusResponseSchema,
      requestId,
      timeout.data + 250,
      cancel,
      options.signal
    );
  }
  return Object.freeze({ getStatus });
}
const applicationIpc = createClient(window.caseRedactor);
function createStatusTask(request) {
  let snapshot = { phase: "idle", errorCode: null, value: null };
  let generation = 0;
  let controller;
  const listeners2 = /* @__PURE__ */ new Set();
  function update(phase, errorCode = null, value = null) {
    snapshot = { phase, errorCode, value };
    for (const listener of listeners2) listener();
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners2.add(listener);
      return () => {
        listeners2.delete(listener);
      };
    },
    async start() {
      if (snapshot.phase === "running") return;
      const ownGeneration = ++generation;
      const ownController = new AbortController();
      controller = ownController;
      update("running");
      try {
        const response = await request({ signal: ownController.signal });
        if (ownGeneration !== generation) return;
        if (response.ok) {
          const parsed = statusSchema.safeParse(response.result);
          if (parsed.success) update("succeeded", null, parsed.data);
          else update("failed", "INVALID_RESPONSE");
        } else {
          const code = response.error.code;
          update(code === "CANCELLED" ? "cancelled" : code === "TIMEOUT" ? "timed-out" : "failed", code);
        }
      } catch {
        if (ownGeneration === generation) update("failed", "TRANSPORT_ERROR");
      } finally {
        if (ownGeneration === generation) controller = void 0;
      }
    },
    cancel() {
      if (snapshot.phase !== "running") return;
      generation++;
      controller?.abort();
      controller = void 0;
      update("cancelled", "CANCELLED");
    },
    dispose() {
      generation++;
      controller?.abort();
      controller = void 0;
      listeners2.clear();
      snapshot = { phase: "idle", errorCode: null, value: null };
    }
  };
}
const labels = {
  idle: "待检查",
  running: "检查中",
  succeeded: "检查完成",
  cancelled: "已取消",
  "timed-out": "已超时",
  failed: "检查失败"
};
const descriptions = {
  idle: "检查桌面通信连接，不读取案件材料。",
  running: "正在等待应用响应，最长 5 秒；可随时取消。",
  succeeded: "桌面 IPC 连接正常；未执行材料处理。",
  cancelled: "已停止本次状态检查，可重新检查。",
  "timed-out": "未在时限内收到响应，可重试检查。",
  failed: "本次检查未成功，可查看提示后重试。"
};
const coreLabels = { "not-connected": "尚未连接" };
function StatusPanel() {
  const [task] = reactExports.useState(() => createStatusTask((options) => applicationIpc.getStatus(options)));
  const snapshot = reactExports.useSyncExternalStore(task.subscribe, task.getSnapshot);
  const [dismissed, setDismissed] = reactExports.useState(false);
  const [toolsOpen, setToolsOpen] = reactExports.useState(false);
  const action = reactExports.useRef(null);
  reactExports.useEffect(() => () => {
    task.dispose();
  }, [task]);
  const start = () => {
    setDismissed(false);
    void task.start();
    action.current?.focus();
  };
  const showError = (snapshot.phase === "failed" || snapshot.phase === "timed-out") && !dismissed;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "details",
    {
      className: "task-section advanced-tools",
      "data-status-tools": true,
      open: toolsOpen || snapshot.phase === "running" || showError,
      onToggle: (event) => {
        if ((snapshot.phase === "running" || showError) && !event.currentTarget.open) event.currentTarget.open = true;
        setToolsOpen(event.currentTarget.open);
      },
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("summary", { children: [
          "应用状态与诊断 ",
          /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: labels[snapshot.phase] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "task-panel", "data-task-phase": snapshot.phase, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "task-copy", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "task-title", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { children: "应用状态检查" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: `task-badge ${snapshot.phase}`, role: "status", "aria-live": "polite", children: labels[snapshot.phase] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: descriptions[snapshot.phase] }),
            snapshot.phase === "succeeded" && snapshot.value ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "runtime-status", "data-core-state": snapshot.value.core, children: [
              "核心运行时：",
              coreLabels[snapshot.value.core]
            ] }) : null
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              className: "secondary-button",
              ref: action,
              "data-action": snapshot.phase === "running" ? "cancel-check" : "check-status",
              onClick: snapshot.phase === "running" ? () => task.cancel() : start,
              children: snapshot.phase === "running" ? "取消检查" : snapshot.phase === "idle" ? "检查应用状态" : "重新检查"
            }
          )
        ] }),
        showError ? /* @__PURE__ */ jsxRuntimeExports.jsx(ErrorNotice, { code: snapshot.errorCode, onRetry: start, onDismiss: () => {
          setDismissed(true);
          action.current?.focus();
        } }) : null
      ]
    }
  );
}
const pdfReasonSchema = _enum([
  "NO_TEXT_LAYER",
  "SPARSE_TEXT",
  "GARBLED_TEXT",
  "REPEATED_GLYPHS",
  "IMAGE_DOMINANT",
  "MARKITDOWN_FAILED",
  "TEXT_LOSS"
]);
const reasons = array(pdfReasonSchema).max(7);
const pdfPageMetricSchema = strictObject({
  page: number().int().min(1).max(200),
  chars: number().int().min(0).max(1e6),
  badChars: number().int().min(0).max(1e6),
  imageCoveragePermille: number().int().min(0).max(1e3),
  reasons
});
const pdfQualitySchema = strictObject({
  policyVersion: literal("pdf-text-v1"),
  pageCount: number().int().min(1).max(200),
  totalChars: number().int().min(0).max(2e8),
  reasons: reasons.min(1),
  pages: array(pdfPageMetricSchema).min(1).max(200)
});
function samplePageNumbers(pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 200) throw new RangeError("INVALID_PAGE_COUNT");
  return [.../* @__PURE__ */ new Set([1, Math.ceil(pageCount / 4), Math.ceil(pageCount / 2), Math.ceil(3 * pageCount / 4), pageCount])].sort((a, b) => a - b);
}
const sampleReasons = /* @__PURE__ */ new Set(["NO_TEXT_LAYER", "SPARSE_TEXT", "GARBLED_TEXT", "REPEATED_GLYPHS", "IMAGE_DOMINANT"]);
function preferredPdfEngine(samples) {
  return samples.some((page2) => page2.reasons.some((reason) => sampleReasons.has(reason))) ? "mineru" : "markitdown";
}
const pdfSampleResultSchema = strictObject({
  policyVersion: literal("pdf-route-v1"),
  pageCount: number().int().min(1).max(200),
  totalChars: number().int().min(0).max(5e6),
  samplePages: array(number().int().min(1).max(200)).min(1).max(5),
  pages: array(pdfPageMetricSchema).min(1).max(5),
  reasons,
  preferredEngine: _enum(["markitdown", "mineru"]),
  sourceSha256: string().regex(/^[a-f0-9]{64}$/)
}).superRefine((value, ctx) => {
  const issue = (message) => ctx.addIssue({ code: "custom", message });
  if (value.pages.some((page2) => page2.badChars > page2.chars)) issue("badChars exceeds chars");
  if (JSON.stringify(value.samplePages) !== JSON.stringify(samplePageNumbers(value.pageCount))) issue("sample pages mismatch");
  if (JSON.stringify(value.pages.map((page2) => page2.page)) !== JSON.stringify(value.samplePages)) issue("page metrics mismatch");
  if (value.totalChars !== value.pages.reduce((sum, page2) => sum + page2.chars, 0)) issue("total chars mismatch");
  const aggregated = [...new Set(value.pages.flatMap((page2) => page2.reasons))].sort();
  if (JSON.stringify(value.reasons) !== JSON.stringify(aggregated)) issue("sample reasons mismatch");
  if (value.preferredEngine !== preferredPdfEngine(value.pages)) issue("preferred engine mismatch");
});
strictObject({
  schemaVersion: literal(1),
  engine: literal("mineru"),
  state: literal("pending-runtime"),
  workspaceId: uuidSchema,
  materialId: uuidSchema,
  jobId: uuidSchema,
  sourceSha256: string().regex(/^[a-f0-9]{64}$/),
  quality: pdfQualitySchema
});
const sha$4 = string().regex(/^[a-f0-9]{64}$/), coord = number().min(-1e6).max(1e6);
const artifact = strictObject({ path: string().regex(/^(?:document\.md|pages\/page-\d{4}\.png|crops\/p\d{4}-b\d{4}\.png)$/), sha256: sha$4, bytes: number().int().min(1).max(32 * 1024 * 1024) });
const bbox$1 = tuple([coord, coord, coord, coord]);
const page$2 = strictObject({
  page: number().int().min(1).max(20),
  width: number().int().min(1).max(2400),
  height: number().int().min(1).max(2400),
  pdfWidth: number().positive().max(14400),
  pdfHeight: number().positive().max(14400),
  rotation: union([literal(0), literal(90), literal(180), literal(270)]),
  cropBox: bbox$1,
  pixelToPdf: tuple([coord, coord, coord, coord, coord, coord]),
  image: artifact
});
function inertTableHtml(value) {
  if (!value.startsWith("<table>") || !value.endsWith("</table>")) return false;
  const stack = [];
  const tokens = value.match(/<[^>]*>|[^<]+/g) ?? [];
  if (tokens.join("") !== value) return false;
  for (const token of tokens) {
    if (!token.startsWith("<")) continue;
    const m = /^<(\/?)(table|thead|tbody|tfoot|tr|td|th|br)((?: (?:colspan|rowspan)="(?:[1-9]|[1-9][0-9]|100)")*)>$/.exec(token);
    if (!m || m[3] && !["td", "th"].includes(m[2])) return false;
    if (m[2] === "br") {
      if (m[1] || m[3]) return false;
      continue;
    }
    if (m[1]) {
      if (m[3] || stack.pop() !== m[2]) return false;
    } else stack.push(m[2]);
  }
  return stack.length === 0;
}
const block = strictObject({
  id: string().regex(/^p\d{4}-b\d{4}$/),
  kind: _enum(["paragraph", "table", "image"]),
  sourceType: string().min(1).max(64).regex(/^[a-z_]+$/),
  page: number().int().min(1).max(20),
  bbox: bbox$1,
  pdfQuad: tuple([coord, coord, coord, coord, coord, coord, coord, coord]),
  text: string().max(1e6),
  html: string().max(1e6).nullable(),
  crop: artifact.nullable()
});
strictObject({
  schemaVersion: literal(1),
  engine: literal("mineru"),
  productionReady: literal(false),
  sourceSha256: sha$4,
  pageCount: number().int().min(1).max(20),
  markdown: artifact,
  pages: array(page$2).min(1).max(20),
  blocks: array(block).max(4e4)
}).superRefine((doc, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Invalid OCR provenance" });
  if (doc.pages.length !== doc.pageCount || doc.markdown.path !== "document.md") invalid();
  const ids = /* @__PURE__ */ new Set(), paths = /* @__PURE__ */ new Set(["document.md"]);
  let total = doc.markdown.bytes;
  for (const [i, p] of doc.pages.entries()) {
    if (p.page !== i + 1 || p.image.path !== `pages/page-${String(p.page).padStart(4, "0")}.png` || p.cropBox[0] >= p.cropBox[2] || p.cropBox[1] >= p.cropBox[3]) invalid();
    const [a, b, c, d] = p.pixelToPdf;
    if (Math.abs(a * d - b * c) < 1e-12) invalid();
    paths.add(p.image.path);
    total += p.image.bytes;
  }
  const counts = /* @__PURE__ */ new Map();
  for (const b of doc.blocks) {
    const p = doc.pages[b.page - 1], n = (counts.get(b.page) ?? 0) + 1;
    counts.set(b.page, n);
    if (n > 2e3 || ids.has(b.id) || !b.id.startsWith(`p${String(b.page).padStart(4, "0")}-`)) {
      invalid();
      continue;
    }
    ids.add(b.id);
    if (!p) {
      invalid();
      continue;
    }
    const [x0, y0, x1, y1] = b.bbox;
    if (x0 < 0 || y0 < 0 || x1 > p.width || y1 > p.height || x0 >= x1 || y0 >= y1) invalid();
    const [a, c, bm, d, e, f] = p.pixelToPdf;
    for (const [i, [x, y]] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].entries()) {
      if (Math.abs(b.pdfQuad[i * 2] - (a * x + bm * y + e)) > 0.02 || Math.abs(b.pdfQuad[i * 2 + 1] - (c * x + d * y + f)) > 0.02) invalid();
    }
    if (b.kind === "table" ? b.html === null || !inertTableHtml(b.html) : b.html !== null) invalid();
    if (b.kind === "paragraph" ? b.crop !== null : b.crop === null) invalid();
    if (b.crop) {
      if (b.crop.path !== `crops/${b.id}.png` || paths.has(b.crop.path)) invalid();
      paths.add(b.crop.path);
      total += b.crop.bytes;
    }
  }
  if (total > 256 * 1024 * 1024) invalid();
});
const LOW_CONFIDENCE_MEAN_LOGPROB_MILLI = -1500;
const sampleComparisonSchema = strictObject({
  page: number().int().min(1).max(200),
  sample: strictObject({
    chars: number().int().min(0).max(1e6),
    badChars: number().int().min(0).max(1e6),
    imageCoveragePermille: number().int().min(0).max(1e3),
    reasons: array(pdfReasonSchema).max(7)
  }),
  ocr: strictObject({
    chars: number().int().min(0).max(1e6),
    badChars: number().int().min(0).max(1e6),
    meanLogprobMilli: number().int().min(-1e6).max(0).nullable()
  }),
  verdict: _enum(["recovered", "ocr-thin", "ocr-empty", "both-empty", "consistent"])
});
const confidenceReasonSchema = _enum(["LOGPROBS_UNAVAILABLE", "MODEL_GENERATE_UNAVAILABLE", "SCORED_OUTPUT_UNAVAILABLE", "SCORED_PATCH_FAILED"]);
const confidenceSchema = strictObject({
  available: boolean(),
  tokenCount: number().int().min(0).max(4e10),
  meanLogprobMilli: number().int().min(-1e6).max(0).nullable(),
  minLogprobMilli: number().int().min(-1e6).max(0).nullable(),
  perplexityMilli: number().int().min(1e3).max(1e9).nullable(),
  scoredBlocks: number().int().min(0).max(4e4),
  totalBlocks: number().int().min(0).max(4e4),
  reason: confidenceReasonSchema.nullable()
});
function validConfidence(value) {
  if (value.scoredBlocks > value.totalBlocks) return false;
  if (value.available) return value.reason === null && value.tokenCount > 0 && value.meanLogprobMilli !== null && value.minLogprobMilli !== null && value.perplexityMilli !== null && value.minLogprobMilli <= value.meanLogprobMilli && value.minLogprobMilli <= 0;
  return value.reason !== null && value.tokenCount === 0 && value.meanLogprobMilli === null && value.minLogprobMilli === null && value.perplexityMilli === null;
}
const pageQualitySchema = strictObject({
  page: number().int().min(1).max(20),
  chars: number().int().min(0).max(1e6),
  badChars: number().int().min(0).max(1e6),
  blank: boolean(),
  lowConfidence: boolean(),
  confidence: confidenceSchema
});
const ocrQualityBase = strictObject({
  policyVersion: literal("ocr-quality-v1"),
  pageCount: number().int().min(1).max(20),
  totalChars: number().int().min(0).max(2e7),
  totalBadChars: number().int().min(0).max(2e7),
  blankRatePermille: number().int().min(0).max(1e3),
  garbledRatePermille: number().int().min(0).max(1e3),
  blankPages: array(number().int().min(1).max(20)).max(20),
  lowConfidencePages: array(number().int().min(1).max(20)).max(20),
  confidence: confidenceSchema,
  pages: array(pageQualitySchema).min(1).max(20)
});
const ocrQualitySchema = ocrQualityBase.superRefine((quality, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Invalid OCR quality report" });
  if (quality.pages.length !== quality.pageCount) return invalid();
  for (const [index, page2] of quality.pages.entries()) {
    if (page2.page !== index + 1 || page2.badChars > page2.chars || page2.blank !== (page2.chars === 0) || !validConfidence(page2.confidence)) return invalid();
    const low = page2.chars > 0 && page2.confidence.available && page2.confidence.meanLogprobMilli !== null && page2.confidence.meanLogprobMilli <= LOW_CONFIDENCE_MEAN_LOGPROB_MILLI;
    if (page2.lowConfidence !== low) return invalid();
  }
  if (quality.totalChars !== quality.pages.reduce((sum, page2) => sum + page2.chars, 0)) return invalid();
  if (quality.totalBadChars !== quality.pages.reduce((sum, page2) => sum + page2.badChars, 0)) return invalid();
  const blanks = quality.pages.filter((page2) => page2.blank).map((page2) => page2.page), lows = quality.pages.filter((page2) => page2.lowConfidence).map((page2) => page2.page);
  if (JSON.stringify(quality.blankPages) !== JSON.stringify(blanks) || JSON.stringify(quality.lowConfidencePages) !== JSON.stringify(lows)) return invalid();
  if (quality.blankRatePermille !== Math.floor(blanks.length * 1e3 / quality.pageCount)) return invalid();
  if (quality.garbledRatePermille !== (quality.totalChars === 0 ? 0 : Math.floor(quality.totalBadChars * 1e3 / quality.totalChars))) return invalid();
  if (quality.confidence.totalBlocks !== quality.pages.reduce((sum, page2) => sum + page2.confidence.totalBlocks, 0)) return invalid();
  if (quality.confidence.scoredBlocks !== quality.pages.reduce((sum, page2) => sum + page2.confidence.scoredBlocks, 0)) return invalid();
  if (!validConfidence(quality.confidence)) return invalid();
  const scored = quality.pages.map((page2) => page2.confidence).filter((item) => item.available);
  if (quality.confidence.available) {
    if (quality.confidence.tokenCount !== scored.reduce((sum, item) => sum + item.tokenCount, 0)) return invalid();
    if (quality.confidence.minLogprobMilli !== Math.min(...scored.map((item) => item.minLogprobMilli))) return invalid();
  } else if (quality.confidence.scoredBlocks !== 0) return invalid();
});
strictObject({
  engine: literal("mineru"),
  state: literal("ocr-complete"),
  output: literal("ocr.json"),
  sha256: sha$4,
  bytes: number().int().min(1).max(1048576),
  sourceSha256: sha$4,
  pageCount: number().int().min(1).max(20),
  quality: ocrQualitySchema,
  productionReady: literal(false)
}).superRefine((result, ctx) => {
  if (result.quality.pageCount !== result.pageCount) ctx.addIssue({ code: "custom", message: "Invalid OCR quality provenance" });
});
const ocrQualityReportSchema = strictObject({
  ...ocrQualityBase.shape,
  sampleComparison: array(sampleComparisonSchema).min(1).max(5).nullable()
});
const routeModeSchema = _enum(["auto", "force-markitdown", "force-mineru"]);
const routeEngineSchema = _enum(["markitdown", "mineru"]);
const routeEngineVersions = Object.freeze({ markitdown: "0.1.7", mineru: "3.4.5" });
strictObject({
  workspaceId: uuidSchema,
  materialId: uuidSchema,
  mode: routeModeSchema,
  timeoutMs: number().int().min(1).max(84e4).default(84e4)
});
const attemptSchema = strictObject({
  engine: routeEngineSchema,
  engineVersion: _enum(["0.1.7", "3.4.5"]),
  durationMs: number().int().nonnegative(),
  status: _enum(["succeeded", "failed", "quality-rejected"]),
  jobId: uuidSchema.nullable(),
  errorCode: errorCodeSchema.optional(),
  reasons: array(pdfReasonSchema).min(1).max(7).optional()
}).superRefine((a, ctx) => {
  if (a.engineVersion !== routeEngineVersions[a.engine] || a.jobId === null && a.status !== "failed" || a.status === "succeeded" && (a.errorCode || a.reasons) || a.status === "failed" && (!a.errorCode || a.reasons) || a.status === "quality-rejected" && (a.engine !== "markitdown" || a.errorCode !== "INVALID_RESPONSE"))
    ctx.addIssue({ code: "custom", message: "Invalid attempt" });
});
const common = {
  schemaVersion: literal(1),
  policyVersion: literal("pdf-route-v1"),
  workspaceId: uuidSchema,
  materialId: uuidSchema,
  routeJobId: uuidSchema,
  completedAt: datetime(),
  durationMs: number().int().nonnegative(),
  mode: routeModeSchema,
  attempts: array(attemptSchema).max(2),
  status: _enum(["succeeded", "failed", "cancelled"]),
  finalEngine: routeEngineSchema.nullable(),
  errorCode: errorCodeSchema.optional(),
  failureStage: _enum(["sampling", "before-engine", "engine"]).optional(),
  productionReady: literal(false)
};
const artifactSchema = strictObject({ jobId: uuidSchema, output: _enum(["document.md", "ocr.json"]), sha256: string().regex(/^[a-f0-9]{64}$/), bytes: number().int().min(0).max(32 * 1024 * 1024) });
const fallbackCodes = /* @__PURE__ */ new Set(["INTERNAL_ERROR", "TRANSPORT_ERROR", "TIMEOUT", "MODEL_LOAD_FAILED", "MEMORY_LIMIT"]);
function validEmptyAttempts(route) {
  return route.attempts.length > 0 || route.status !== "succeeded" && (route.failureStage === "sampling" || route.failureStage === "before-engine" && (route.status === "cancelled" && route.errorCode === "CANCELLED" || route.status === "failed" && route.errorCode === "TIMEOUT"));
}
strictObject({
  ...common,
  sourceSha256: string().regex(/^[a-f0-9]{64}$/),
  sample: pdfSampleResultSchema.nullable(),
  quality: ocrQualityReportSchema.optional(),
  artifact: artifactSchema.optional()
}).superRefine((r, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Invalid route provenance" }), last = r.attempts.at(-1);
  if (new Set(r.attempts.map((a) => a.engine)).size !== r.attempts.length) invalid();
  if (r.attempts.some((a) => a.jobId === r.routeJobId) || new Set(r.attempts.flatMap((a) => a.jobId ? [a.jobId] : [])).size !== r.attempts.filter((a) => a.jobId).length) invalid();
  if (r.mode !== "auto" && (r.sample !== null || r.attempts.length > 1 || r.attempts.some((a) => a.engine !== r.mode.slice(6)))) invalid();
  if (r.sample && r.sample.sourceSha256 !== r.sourceSha256) invalid();
  if (r.sample && r.attempts.length && r.attempts[0].engine !== r.sample.preferredEngine) invalid();
  if (r.attempts.length === 2 && r.attempts[0].status !== "quality-rejected" && !fallbackCodes.has(r.attempts[0].errorCode ?? "")) invalid();
  if (r.status === "succeeded") {
    if (!last || last.status !== "succeeded" || r.finalEngine !== last.engine || r.errorCode || r.failureStage || !r.artifact || r.artifact.jobId !== last.jobId || r.artifact.output !== (last.engine === "mineru" ? "ocr.json" : "document.md")) invalid();
  } else if (r.artifact || r.finalEngine !== null || !r.errorCode || !r.failureStage || r.attempts.some((a) => a.status === "succeeded")) invalid();
  if ((r.status === "succeeded" && r.finalEngine === "mineru") !== (r.quality !== void 0)) invalid();
  if (r.quality) {
    const comparison = r.quality.sampleComparison;
    if (r.quality.pageCount !== (r.sample ? r.sample.pageCount : r.quality.pageCount)) invalid();
    if (r.mode === "auto") {
      if (!r.sample || !comparison || comparison.length !== r.sample.samplePages.length) invalid();
      else if (comparison.some((item, index) => item.page !== r.sample.samplePages[index])) invalid();
    } else if (comparison !== null) invalid();
  }
  if (r.status === "cancelled" && r.errorCode !== "CANCELLED" || r.status === "failed" && r.errorCode === "CANCELLED") invalid();
  if (r.attempts.slice(0, -1).some((a) => a.status === "succeeded")) invalid();
  if (r.attempts.length && r.status !== "succeeded" && r.failureStage !== "engine") invalid();
  if (!validEmptyAttempts(r)) invalid();
});
const publicSample = strictObject({
  policyVersion: literal("pdf-route-v1"),
  pageCount: number().int().min(1).max(200),
  samplePages: array(number().int().min(1).max(200)).min(1).max(5),
  reasons: array(pdfReasonSchema).max(7),
  preferredEngine: routeEngineSchema
});
const routeSummarySchema = strictObject({ ...common, sample: publicSample.nullable(), quality: ocrQualityReportSchema.nullable() }).superRefine((r, ctx) => {
  const last = r.attempts.at(-1), invalid = () => ctx.addIssue({ code: "custom", message: "Invalid route summary" });
  if (new Set(r.attempts.map((a) => a.engine)).size !== r.attempts.length) invalid();
  if (r.status === "succeeded" ? !last || last.status !== "succeeded" || r.finalEngine !== last.engine || r.errorCode || r.failureStage : r.finalEngine !== null || !r.errorCode || !r.failureStage || r.attempts.some((a) => a.status === "succeeded")) invalid();
  if (r.status === "cancelled" && r.errorCode !== "CANCELLED" || r.status === "failed" && r.errorCode === "CANCELLED") invalid();
  if (!validEmptyAttempts(r)) invalid();
  if (r.mode !== "auto" && (r.sample || r.attempts.length > 1 || r.attempts.some((a) => a.engine !== r.mode.slice(6)))) invalid();
  if ((r.status === "succeeded" && r.finalEngine === "mineru") !== (r.quality !== null)) invalid();
  if (r.quality && r.mode === "auto" && (!r.quality.sampleComparison || r.quality.sampleComparison.length !== (r.sample?.samplePages.length ?? 0))) invalid();
  if (r.quality && r.mode !== "auto" && r.quality.sampleComparison !== null) invalid();
});
function compareRouteSummaries(a, b) {
  return Date.parse(b.completedAt) - Date.parse(a.completedAt) || a.routeJobId.localeCompare(b.routeJobId);
}
const importLimits = Object.freeze({
  fileBytes: 32 * 1024 * 1024,
  batchBytes: 2 * 1024 ** 3,
  workspaceBytes: 8 * 1024 ** 3,
  batchFiles: 64,
  workspaceFiles: 256,
  entries: 512,
  depth: 16,
  batches: 64
});
const importMessages = Object.freeze({
  IMPORT_PATH: "文件路径不符合本地导入边界。",
  IMPORT_LINK: "不允许导入链接或通过链接访问材料。",
  IMPORT_COLLISION: "内部目标已存在或目录类型不正确，未覆盖已有内容。",
  IMPORT_TYPE: "文件类型不支持，或文件内容与扩展名不一致。",
  IMPORT_LIMIT: "材料超过导入上限。请按界面列出的单文件、每批和案件限额缩小批次，或拆分案件后重试。",
  IMPORT_CHANGED: "导入过程中源文件发生变化，请确认文件已保存后重试。",
  IMPORT_INTEGRITY: "导入清单或副本完整性校验失败。",
  IMPORT_IO: "本地导入未完成，请检查文件占用、权限和可用空间。",
  IMPORT_DUPLICATE: "本批已包含这份材料，重复选择已跳过。",
  IMPORT_NO_WORKSPACE: "请先创建或打开工作区。",
  IMPORT_CANCELLED: "导入已停止，未提交本批结果。"
});
const importCodeSchema = _enum(Object.keys(importMessages));
const extensionSchema = _enum([".pdf", ".docx", ".txt", ".html", ".htm"]);
const shaSchema = string().regex(/^[a-f0-9]{64}$/);
const importNameSchema = string().min(1).max(255);
const importedDocumentSchema = strictObject({
  materialId: uuidSchema,
  name: importNameSchema,
  bytes: number().int().min(1).max(importLimits.fileBytes),
  sha256: shaSchema,
  extension: extensionSchema,
  importedAt: datetime()
});
const rejectionSchema = strictObject({ name: importNameSchema, code: importCodeSchema });
const batchSummarySchema = strictObject({
  batchId: uuidSchema,
  importedAt: datetime(),
  accepted: number().int().min(0).max(importLimits.batchFiles),
  rejected: array(rejectionSchema).max(importLimits.batchFiles)
});
const importViewSchema = strictObject({ documents: array(importedDocumentSchema).max(importLimits.workspaceFiles), lastBatch: batchSummarySchema.nullable() });
const sourceRecordSchema = importedDocumentSchema.extend({
  sourcePath: string().min(1).max(1024),
  selectionRoot: string().min(1).max(1024),
  relativeSource: string().min(1).max(1024),
  sourceSha256: shaSchema,
  mime: _enum(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/html"]),
  sourceIdentity: strictObject({ device: string().regex(/^\d+$/), inode: string().regex(/^\d+$/), mtimeNs: string().regex(/^\d+$/), ctimeNs: string().regex(/^\d+$/) })
});
strictObject({
  schemaVersion: literal(1),
  workspaceId: uuidSchema,
  batchId: uuidSchema,
  sequence: number().int().min(1).max(importLimits.batches),
  importedAt: datetime(),
  appVersion: string().regex(/^\d+\.\d+\.\d+$/),
  files: array(sourceRecordSchema).max(importLimits.batchFiles),
  rejected: array(rejectionSchema).max(importLimits.batchFiles)
});
function unicodeCodePoints(text) {
  if (typeof text !== "string") throw new TypeError("Text must contain Unicode scalar values");
  const points = Array.from(text);
  for (const point of points) {
    const value = point.codePointAt(0);
    if (value >= 55296 && value <= 57343) throw new TypeError("Text must contain Unicode scalar values");
  }
  return points;
}
function unicodeCodePointLength(text) {
  if (typeof text !== "string") throw new TypeError("Text must contain Unicode scalar values");
  let length = 0;
  for (const point of text) {
    const value = point.codePointAt(0);
    if (value >= 55296 && value <= 57343) throw new TypeError("Text must contain Unicode scalar values");
    length += 1;
  }
  return length;
}
function unicodeScalarTextSchema(min, max) {
  return string().refine((text) => {
    if (text.length > max * 2) return false;
    try {
      const length = unicodeCodePointLength(text);
      return length >= min && length <= max;
    } catch {
      return false;
    }
  }, { message: "Text must contain Unicode scalar values within its length limits", abort: true }).meta({ minLength: min, maxLength: max });
}
const SENSITIVE_POLICY_VERSION = "sensitive-policy-v2";
const SENSITIVE_RULE_SET_VERSION = "sensitive-rules-v4";
const SENSITIVE_FOLDING_VERSION = "sensitive-folding-v1";
const SENSITIVE_UNVERIFIED_SUFFIX = "-unverified";
const sensitiveCategoryIdSchema = _enum([
  "id_card",
  "credit_code",
  "bank_card",
  "plate",
  "phone",
  "email",
  "name",
  "organization",
  "court",
  "case_number",
  "address",
  "account"
]);
const sensitiveCategorySchema = strictObject({
  id: sensitiveCategoryIdSchema,
  label: string().min(1).max(32),
  tokenLabel: string().min(1).max(32),
  priority: number().int().min(1).max(1e3),
  implemented: literal(true),
  description: string().min(1).max(200)
});
const sensitiveCategoryCatalogSchema = strictObject({
  schemaVersion: literal(1),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  categories: array(sensitiveCategorySchema).min(1).max(64)
}).superRefine((catalog, ctx) => {
  const priorities = catalog.categories.map((entry) => entry.priority);
  if (new Set(priorities).size !== priorities.length) ctx.addIssue({ code: "custom", message: "Duplicate category priority" });
  if (priorities.join() !== [...priorities].sort((a, b) => a - b).join()) ctx.addIssue({ code: "custom", message: "Catalogue is not in priority order" });
  const ids = catalog.categories.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Duplicate category id" });
  if (ids.join() !== sensitiveCategoryIdSchema.options.join())
    ctx.addIssue({ code: "custom", message: "Catalogue is not the declared category list in order" });
});
const sensitivePolicySchema = strictObject({
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  enabled: array(sensitiveCategoryIdSchema).min(1).max(sensitiveCategoryIdSchema.options.length)
}).superRefine((policy, ctx) => {
  if (new Set(policy.enabled).size !== policy.enabled.length)
    ctx.addIssue({ code: "custom", message: "Category selected twice" });
});
const sensitivePolicyMessages = Object.freeze({
  SENSITIVE_POLICY_INVALID: "脱敏类别设置无效，未开始扫描。",
  SENSITIVE_POLICY_EMPTY: "至少需要选择一个脱敏类别。",
  SENSITIVE_CATEGORY_UNKNOWN: "选择中包含未知的脱敏类别。",
  SENSITIVE_CATEGORY_NOT_IMPLEMENTED: "该脱敏类别尚未实现，启用它会得到一份未扫描过该类别的结果，因此不允许启用。"
});
const sensitivePolicyCodeSchema = _enum(Object.keys(sensitivePolicyMessages));
const sensitiveScanCodeSchema = _enum(["SENSITIVE_TEXT_INVALID", "SENSITIVE_SCAN_LIMIT_EXCEEDED"]);
const sensitiveEvidenceStateSchema = _enum(["valid", "failed", "not-applicable"]);
const sensitiveContextStateSchema = _enum(["confirmed", "none", "vetoed"]);
const sensitiveFoldStateSchema = _enum(["none", "space", "newline", "ocr", "traditional"]);
const SENSITIVE_FOLD_STATES = ["none", "space", "newline", "ocr", "traditional"];
const SENSITIVE_EVIDENCE_KEYS = ["checksum", "date", "plan", "lexicon", "structure", "context", "fold"];
const SENSITIVE_EVIDENCE_STATES = ["valid", "failed", "not-applicable"];
const SENSITIVE_CONTEXT_STATES = ["confirmed", "none", "vetoed"];
const sensitiveEvidenceSchema = strictObject({
  checksum: sensitiveEvidenceStateSchema,
  date: sensitiveEvidenceStateSchema,
  plan: sensitiveEvidenceStateSchema,
  lexicon: sensitiveEvidenceStateSchema,
  structure: sensitiveEvidenceStateSchema,
  context: sensitiveContextStateSchema,
  fold: sensitiveFoldStateSchema
});
const sensitiveRuleVariantSchema = strictObject({
  categoryId: sensitiveCategoryIdSchema,
  variant: string().min(1).max(32).regex(/^[a-z0-9-]+$/),
  confidencePermille: number().int().min(1).max(1e3),
  verified: boolean()
}).superRefine((entry, ctx) => {
  if (entry.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === entry.verified)
    ctx.addIssue({ code: "custom", message: "Variant name disagrees with its verified flag" });
});
strictObject({
  schemaVersion: literal(1),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  variants: array(sensitiveRuleVariantSchema).min(1).max(64),
  // Constrained to the contract's own vocabulary, so the table cannot promise an
  // evidence key, an evidence state or a context state the receipt schema would
  // then reject.
  evidence: array(_enum(SENSITIVE_EVIDENCE_KEYS)).min(1).max(16),
  evidenceStates: array(sensitiveEvidenceStateSchema).min(1).max(16),
  contextStates: array(sensitiveContextStateSchema).min(1).max(16),
  foldStates: array(sensitiveFoldStateSchema).min(1).max(16)
}).superRefine((table, ctx) => {
  const keys = table.variants.map((entry) => `${entry.categoryId}:${entry.variant}`);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "Duplicate rule variant" });
  for (const categoryId of sensitiveCategoryIdSchema.options)
    if (!table.variants.some((entry) => entry.categoryId === categoryId && entry.verified))
      ctx.addIssue({ code: "custom", message: `No verified variant for ${categoryId}` });
  if (SENSITIVE_EVIDENCE_KEYS.some((key) => !table.evidence.includes(key)))
    ctx.addIssue({ code: "custom", message: "The evidence vocabulary omits a checked property" });
  if (SENSITIVE_EVIDENCE_STATES.some((state) => !table.evidenceStates.includes(state)))
    ctx.addIssue({ code: "custom", message: "The evidence states omit a state" });
  if (SENSITIVE_CONTEXT_STATES.some((state) => !table.contextStates.includes(state)))
    ctx.addIssue({ code: "custom", message: "The context states omit a state" });
  if (SENSITIVE_FOLD_STATES.some((state) => !table.foldStates.includes(state)))
    ctx.addIssue({ code: "custom", message: "The fold states omit a state" });
});
({
  // Sorted, because the Python side serialises these tuples with `sorted()`; the
  // three-way check compares them as sets and the pin stores them in that order.
  // Derived rather than retyped so the table cannot drift from the vocabulary.
  evidence: [...SENSITIVE_EVIDENCE_KEYS].sort()
});
function findingChecks(finding, ctx) {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (finding.end - finding.start !== finding.length) invalid("Finding positions disagree with its text");
  if (unicodeCodePointLength(finding.text) !== finding.length) invalid("Finding positions disagree with its text");
  const checked = ["checksum", "date", "plan"];
  if (finding.verified !== checked.every((key) => finding.evidence[key] !== "failed"))
    invalid("verified disagrees with the evidence");
  if (finding.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === finding.verified)
    invalid("variant name disagrees with verified");
  if (finding.evidence.context === "vetoed") invalid("a vetoed candidate must not be reported");
}
const sensitiveFindingSchema = strictObject({
  categoryId: sensitiveCategoryIdSchema,
  ruleId: string().min(3).max(64).regex(/^[a-z_]+:[a-z0-9-]+$/),
  variant: string().min(1).max(32),
  // Code-point offsets, not UTF-16 units.  The Python engine owns the
  // numbering; a renderer that indexes a JavaScript string directly must
  // convert, and the conversion is asserted by the engine's own test.
  start: number().int().min(0).max(1e6),
  end: number().int().min(1).max(1e6),
  length: number().int().min(1).max(1e6),
  text: unicodeScalarTextSchema(1, 1e6),
  contextBefore: unicodeScalarTextSchema(0, 24),
  contextAfter: unicodeScalarTextSchema(0, 24),
  suggestedToken: string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/),
  confidencePermille: number().int().min(1).max(1e3),
  evidence: sensitiveEvidenceSchema,
  verified: boolean()
}).superRefine(findingChecks);
const sensitiveScanStatsSchema = strictObject({
  findingCount: number().int().min(0).max(5e3),
  verifiedCount: number().int().min(0).max(5e3),
  unverifiedCount: number().int().min(0).max(5e3),
  supersededCount: number().int().min(0).max(1e5),
  supersededByCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(1e5)),
  vetoedCount: number().int().min(0).max(1e5),
  vetoedByCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(1e5)),
  // T05.6.  A candidate that lost a claim is either nested inside the finding
  // that claimed it or merely overlapping its start, and the nested ones are
  // listed so a reader can see what covered what.  `nestedCandidates` is
  // capped, which is what `nestedTruncated` exists to say.
  nestedCount: number().int().min(0).max(5e3),
  nestedTruncated: boolean(),
  overlapCount: number().int().min(0).max(1e5),
  nestedCandidates: array(strictObject({
    categoryId: sensitiveCategoryIdSchema,
    start: number().int().min(0).max(1e6),
    end: number().int().min(1).max(1e6),
    claimedByCategoryId: sensitiveCategoryIdSchema
  })).max(5e3),
  byCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(5e3))
});
function scanTextChecks(receipt, ctx) {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (receipt.findings.length !== receipt.stats.findingCount) invalid("Finding count disagrees with the list");
  const verified = receipt.findings.filter((finding) => finding.verified).length;
  if (verified !== receipt.stats.verifiedCount) invalid("Verified count disagrees with the list");
  if (receipt.findings.length - verified !== receipt.stats.unverifiedCount)
    invalid("Unverified count disagrees with the list");
  if (receipt.stats.vetoedCount < Object.values(receipt.stats.vetoedByCategory).reduce((sum, count2) => sum + count2, 0))
    invalid("Per-category veto counts exceed the total");
  if (receipt.stats.nestedCount !== receipt.stats.nestedCandidates.length)
    invalid("Nested count disagrees with the list");
  if (!receipt.stats.nestedTruncated && receipt.stats.supersededCount !== receipt.stats.nestedCount + receipt.stats.overlapCount)
    invalid("Superseded candidates are neither nested nor overlapping");
  for (const nested of receipt.stats.nestedCandidates) {
    if (nested.end > receipt.textLength) {
      invalid("A nested candidate lies outside the scanned text");
      break;
    }
    if (!receipt.findings.some((finding) => finding.start <= nested.start && nested.end <= finding.end)) {
      invalid("A nested candidate is not inside any reported finding");
      break;
    }
  }
  let cursor = -1;
  for (const finding of receipt.findings) {
    if (finding.start <= cursor) {
      invalid("Findings overlap or are out of order");
      break;
    }
    if (finding.end > receipt.textLength) {
      invalid("Finding lies outside the scanned text");
      break;
    }
    cursor = finding.end;
  }
  const counted = {};
  for (const finding of receipt.findings) counted[finding.categoryId] = (counted[finding.categoryId] ?? 0) + 1;
  const reported = receipt.stats.byCategory;
  const keys = [.../* @__PURE__ */ new Set([...Object.keys(counted), ...Object.keys(reported)])].sort();
  if (keys.some((key) => counted[key] !== (reported[key] ?? 0))) invalid("Per-category counts disagree with the list");
}
function scanCategorySplitChecks(receipt, ctx) {
  const all = [...receipt.enabled, ...receipt.disabled];
  if (new Set(all).size !== all.length) ctx.addIssue({ code: "custom", message: "A category is both enabled and disabled" });
  if (all.length !== sensitiveCategoryIdSchema.options.length)
    ctx.addIssue({ code: "custom", message: "Every category must be enabled or disabled" });
}
strictObject({
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  foldingVersion: literal(SENSITIVE_FOLDING_VERSION),
  textLength: number().int().min(0).max(1e6),
  enabled: array(sensitiveCategoryIdSchema).min(1),
  disabled: array(sensitiveCategoryIdSchema),
  findings: array(sensitiveFindingSchema).max(5e3),
  stats: sensitiveScanStatsSchema
}).superRefine((receipt, ctx) => {
  scanTextChecks(receipt, ctx);
  scanCategorySplitChecks(receipt, ctx);
});
const caseScanDocumentReceiptSchema = strictObject({
  documentId: string().min(1).max(64),
  textLength: number().int().min(0).max(1e6),
  textSha256: string().regex(/^[0-9a-f]{64}$/),
  findings: array(sensitiveFindingSchema).max(5e3),
  stats: sensitiveScanStatsSchema
}).superRefine(scanTextChecks);
const caseScanReceiptFields = {
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  foldingVersion: literal(SENSITIVE_FOLDING_VERSION),
  enabled: array(sensitiveCategoryIdSchema).min(1),
  disabled: array(sensitiveCategoryIdSchema),
  documents: array(caseScanDocumentReceiptSchema).min(1)
};
const caseScanReceiptSchema = strictObject(caseScanReceiptFields).superRefine(scanCategorySplitChecks);
const sensitiveCategoryCatalog = {
  categories: [
    {
      id: "id_card",
      label: "身份证号",
      tokenLabel: "身份证",
      priority: 10,
      implemented: true,
      description: "居民身份证号码：18 位（末位可为 X）或 15 位旧证号，校验行政区划码、出生日期与 ISO 7064 MOD 11-2 校验位"
    },
    {
      id: "credit_code",
      label: "统一社会信用代码",
      tokenLabel: "信用代码",
      priority: 20,
      implemented: true,
      description: "18 位统一社会信用代码（GB 32100-2015 字符集），校验 MOD 31-2 校验位"
    },
    {
      id: "bank_card",
      label: "银行卡号",
      tokenLabel: "银行卡",
      priority: 30,
      implemented: true,
      description: "银行卡号：15–19 位，可含每 4 位一个空格或连字符，校验 Luhn 校验位"
    },
    {
      id: "plate",
      label: "车牌号",
      tokenLabel: "车牌",
      priority: 40,
      implemented: true,
      description: "车牌号码：普通、新能源与使领馆号牌，校验省份字与号牌字母表"
    },
    {
      id: "phone",
      label: "电话",
      tokenLabel: "电话",
      priority: 50,
      implemented: true,
      description: "电话号码：手机号（含 +86）与固定电话（含区号和分机），校验区号结构与本地号长度"
    },
    {
      id: "email",
      label: "电子邮箱",
      tokenLabel: "邮箱",
      priority: 60,
      implemented: true,
      description: "电子邮件地址，校验本地部分、域名与顶级域结构"
    },
    {
      id: "name",
      label: "姓名",
      tokenLabel: "姓名",
      priority: 70,
      implemented: true,
      description: "自然人姓名：姓氏词表＋称谓标签＋非姓名用字边界；无称谓的姓氏开头词组不报告，已写「某」的姓名不重复脱敏"
    },
    {
      id: "organization",
      label: "企业名称",
      tokenLabel: "企业",
      priority: 80,
      implemented: true,
      description: "企业与社会组织名称：须有字号与组织形式后缀（公司、事务所、合伙企业、协会等）；无字号的国家机关名称不在本类"
    },
    {
      id: "court",
      label: "法院名称",
      tokenLabel: "法院",
      priority: 90,
      implemented: true,
      description: "人民法院与专门法院名称：须有法院后缀与层级、行政区划或专门化限定语"
    },
    {
      id: "case_number",
      label: "案号",
      tokenLabel: "案号",
      priority: 100,
      implemented: true,
      description: "法院案号：（年度）＋法院代字＋案件类型代字＋编号＋号，校验年份窗口与案件类型代字表"
    },
    {
      id: "address",
      label: "地址",
      tokenLabel: "地址",
      priority: 110,
      implemented: true,
      description: "住所地、经常居住地等地址：须两级以上行政区划，或一级行政区划加道路／村组／门牌，或道路加门牌"
    },
    {
      id: "account",
      label: "银行账户",
      tokenLabel: "账户",
      priority: 120,
      implemented: true,
      description: "银行账户及其他支付账号：8–32 位数字（可分组），须有账号类标签；补上裸数字串且非 Luhn 时银行卡类别丢弃的那一档"
    }
  ]
};
const SENSITIVE_RESOLUTION_VERSION = "sensitive-resolution-v1";
const SENSITIVE_NORMALIZATION_VERSION = "resolution-normalization-v1";
const SENSITIVE_RESOLUTION_SEGMENT_BREAKS = ["。", "！", "？", "；", "\n", "\r"];
const SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP = 40;
const SENSITIVE_IDENTITY_CATEGORY_IDS = [
  "id_card",
  "credit_code",
  "bank_card",
  "plate",
  "phone",
  "email",
  "organization",
  "court",
  "case_number",
  "address",
  "account"
];
const SENSITIVE_AMBIGUOUS_CATEGORY_IDS = ["name"];
const SENSITIVE_ANCHOR_CATEGORY_IDS = ["id_card"];
const identityCategories = new Set(SENSITIVE_IDENTITY_CATEGORY_IDS);
const ambiguousCategories = new Set(SENSITIVE_AMBIGUOUS_CATEGORY_IDS);
if ([...identityCategories, ...ambiguousCategories].sort().join() !== [...sensitiveCategoryIdSchema.options].sort().join() || SENSITIVE_IDENTITY_CATEGORY_IDS.some((id) => ambiguousCategories.has(id)) || SENSITIVE_ANCHOR_CATEGORY_IDS.some((id) => !identityCategories.has(id)))
  throw new Error("SENSITIVE_RESOLUTION_CATEGORY_MISMATCH");
const sensitiveResolutionBasisSchema = _enum(["identity", "surface", "anchor", "decision"]);
const sensitiveResolutionOutcomeSchema = _enum(["identity", "single", "split", "conflict"]);
const sensitiveConflictKindSchema = _enum(["ambiguous-name"]);
const sensitiveDecisionKindSchema = _enum(["partition"]);
const sensitiveResolutionMessages = Object.freeze({
  SENSITIVE_RESOLUTION_INPUT_INVALID: "案件材料无效（文书编号重复、键集合不符或正文不是文本），未开始跨文件解析。",
  SENSITIVE_RESOLUTION_LIMIT_EXCEEDED: "案件规模超出上限，未开始跨文件解析。",
  SENSITIVE_RESOLUTION_DECISION_INVALID: "律师决定无效：只接受按类别分组的分组决定，且同一类别只能有一份完整重述。",
  SENSITIVE_RESOLUTION_DECISION_UNKNOWN: "律师决定引用了本次案件里不存在的发现。",
  SENSITIVE_RESOLUTION_DECISION_CONFLICT: "同一类别收到了两份决定，无法确定以哪一份为准。",
  SENSITIVE_RESOLUTION_INCOMPLETE: "案件存在尚未由律师决定的同名冲突，不能输出代称。"
});
const sensitiveResolutionCodeSchema = _enum(Object.keys(sensitiveResolutionMessages));
const sensitiveMentionIdPattern = /^[A-Za-z0-9_-]+:\d+$/;
const sensitiveEntityIdPattern = /^[a-z_]+-\d{1,6}$/;
const sensitiveTokenPattern = /^【[^【】\n]{1,20}\d{1,6}】$/;
const sensitiveMentionIdSchema = string().min(3).max(80).regex(sensitiveMentionIdPattern);
const sensitiveEntityIdSchema = string().min(3).max(64).regex(sensitiveEntityIdPattern);
const sensitiveResolutionDecisionSchema = strictObject({
  kind: sensitiveDecisionKindSchema,
  clusters: array(array(sensitiveMentionIdSchema).min(1).max(5e3)).min(1).max(512)
}).superRefine((decision, ctx) => {
  const listed = decision.clusters.flat();
  if (new Set(listed).size !== listed.length)
    ctx.addIssue({ code: "custom", message: "A mention is placed in two groups" });
});
const sensitiveResolvedFindingSchema = strictObject({
  ...sensitiveFindingSchema.shape,
  mentionId: sensitiveMentionIdSchema,
  entityId: sensitiveEntityIdSchema.nullable(),
  // Either a case-wide token or nothing.  The scanner's per-document token is
  // deliberately *not* a fallback: it numbers by position inside one document, so
  // two documents would print the same token for two different people.
  suggestedToken: string().min(3).max(40).regex(sensitiveTokenPattern).nullable()
}).superRefine(findingChecks).superRefine((finding, ctx) => {
  if (finding.entityId === null !== (finding.suggestedToken === null))
    ctx.addIssue({ code: "custom", message: "An entity id and a token must be present or absent together" });
});
const sensitiveResolutionEntitySchema = strictObject({
  entityId: sensitiveEntityIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  ordinal: number().int().min(1).max(1e4),
  token: string().min(3).max(40).regex(sensitiveTokenPattern),
  basis: sensitiveResolutionBasisSchema,
  surfaceForms: array(string().min(1).max(1e3)).min(1).max(64),
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4),
  documentIds: array(string().min(1).max(64)).min(1).max(64)
}).superRefine((entity, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (entity.entityId !== `${entity.categoryId}-${entity.ordinal}`) invalid("Entity id disagrees with its category and ordinal");
  if (entity.basis === "identity" !== identityCategories.has(entity.categoryId)) invalid("Basis disagrees with the category");
  if (new Set(entity.mentionIds).size !== entity.mentionIds.length) invalid("A mention appears twice in one entity");
  if (new Set(entity.documentIds).size !== entity.documentIds.length) invalid("A document appears twice in one entity");
});
const sensitiveResolutionGroupSchema = strictObject({
  groupId: string().min(3).max(64).regex(/^[a-z_]+#\d+$/),
  categoryId: sensitiveCategoryIdSchema,
  outcome: sensitiveResolutionOutcomeSchema,
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4),
  entityIds: array(sensitiveEntityIdSchema).max(2e4),
  unresolvedMentionIds: array(sensitiveMentionIdSchema).max(2e4)
}).superRefine((group, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (group.outcome === "conflict" !== group.unresolvedMentionIds.length > 0)
    invalid("Outcome disagrees with the unresolved mentions");
  if (group.outcome === "single" && group.entityIds.length !== 1) invalid("A single group must carry exactly one entity");
  if (group.outcome === "identity" && group.entityIds.length !== 1) invalid("An identity group must carry exactly one entity");
  if (group.outcome === "split" && group.entityIds.length < 2) invalid("A split group must carry at least two entities");
});
const sensitiveResolutionConflictSchema = strictObject({
  conflictId: string().min(2).max(32).regex(/^c\d+$/),
  kind: sensitiveConflictKindSchema,
  categoryId: sensitiveCategoryIdSchema,
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4),
  candidateGroups: array(array(sensitiveMentionIdSchema).min(1).max(2e4)).min(2).max(2e4),
  reason: string().min(1).max(500)
}).superRefine((conflict, ctx) => {
  if (!ambiguousCategories.has(conflict.categoryId))
    ctx.addIssue({ code: "custom", message: "Only an ambiguous category can conflict" });
  if (new Set(conflict.mentionIds).size !== conflict.mentionIds.length)
    ctx.addIssue({ code: "custom", message: "A conflicting mention is listed twice" });
});
const sensitiveResolutionDocumentSchema = strictObject({
  textSha256: string().regex(/^[a-f0-9]{64}$/),
  documentId: string().min(1).max(64),
  textLength: number().int().min(0).max(1e6),
  findings: array(sensitiveResolvedFindingSchema).max(5e3)
}).superRefine((document2, ctx) => {
  let cursor = -1;
  for (const finding of document2.findings) {
    if (finding.start <= cursor) {
      ctx.addIssue({ code: "custom", message: "Findings overlap or are out of order" });
      break;
    }
    if (finding.end > document2.textLength) {
      ctx.addIssue({ code: "custom", message: "Finding lies outside the scanned text" });
      break;
    }
    cursor = finding.end;
  }
});
const sensitiveResolutionDecisionEchoSchema = strictObject({
  kind: sensitiveDecisionKindSchema,
  categoryId: sensitiveCategoryIdSchema,
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4)
});
const sensitiveResolutionReceiptSchema = strictObject({
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  normalizationVersion: literal(SENSITIVE_NORMALIZATION_VERSION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  enabled: array(sensitiveCategoryIdSchema).min(1),
  documents: array(sensitiveResolutionDocumentSchema).min(1).max(64),
  groups: array(sensitiveResolutionGroupSchema).min(1).max(2e4),
  entities: array(sensitiveResolutionEntitySchema).max(2e4),
  conflicts: array(sensitiveResolutionConflictSchema).max(2e4),
  decisions: array(sensitiveResolutionDecisionEchoSchema).max(12),
  resolved: boolean(),
  stats: strictObject({
    documentCount: number().int().min(1).max(64),
    mentionCount: number().int().min(0).max(2e4),
    entityCount: number().int().min(0).max(2e4),
    conflictCount: number().int().min(0).max(2e4),
    unresolvedMentionCount: number().int().min(0).max(2e4),
    unifiedEntityCount: number().int().min(0).max(2e4),
    decisionCount: number().int().min(0).max(12),
    byCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(2e4)),
    mentionsByCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(2e4)),
    basisCounts: partialRecord(sensitiveResolutionBasisSchema, number().int().min(1).max(2e4))
  })
}).superRefine((receipt, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const findings = receipt.documents.flatMap((document2) => document2.findings);
  if (receipt.resolved !== (receipt.conflicts.length === 0)) invalid("resolved disagrees with the conflict list");
  if (new Set(receipt.documents.map((document2) => document2.documentId)).size !== receipt.documents.length)
    invalid("Two documents share one id");
  if (new Set(findings.map((finding) => finding.mentionId)).size !== findings.length) invalid("Two findings share one mention id");
  const placed = receipt.entities.flatMap((entity) => entity.mentionIds);
  const open = receipt.conflicts.flatMap((conflict) => conflict.mentionIds);
  if (new Set(placed).size !== placed.length) invalid("A mention belongs to two entities");
  if (new Set(open).size !== open.length) invalid("A mention is left open twice");
  if (placed.length + open.length !== findings.length) invalid("Mentions are neither placed nor left open");
  const owned = new Map(receipt.entities.flatMap((entity) => entity.mentionIds.map((id) => [id, entity])));
  for (const finding of findings) {
    const entity = owned.get(finding.mentionId);
    if (entity === void 0 !== (finding.entityId === null)) invalid("A finding and its entity disagree about whether it was placed");
    else if (entity !== void 0 && (finding.entityId !== entity.entityId || finding.suggestedToken !== entity.token))
      invalid("A finding names an entity or token that does not own it");
  }
  const tokens = receipt.entities.map((entity) => entity.token);
  if (new Set(tokens).size !== tokens.length) invalid("Two entities share one token");
  const labels2 = new Map(sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.tokenLabel]));
  const ordinals = /* @__PURE__ */ new Map();
  for (const entity of receipt.entities) {
    if (entity.token !== `【${labels2.get(entity.categoryId)}${entity.ordinal}】`) invalid("A token disagrees with its entity ordinal");
    if (!receipt.enabled.includes(entity.categoryId)) invalid("An entity was reported for a category that was not enabled");
    const seen = (ordinals.get(entity.categoryId) ?? 0) + 1;
    if (entity.ordinal !== seen) invalid("Entity ordinals are not 1..n in order");
    ordinals.set(entity.categoryId, seen);
  }
  const grouped = receipt.groups.flatMap((group) => group.mentionIds);
  if (new Set(grouped).size !== grouped.length) invalid("A mention appears in two groups");
  if (grouped.length !== findings.length) invalid("Groups do not account for every mention");
  const openGroups = receipt.groups.filter((group) => group.outcome === "conflict");
  if (openGroups.length !== receipt.conflicts.length) invalid("The conflict list and the open groups disagree");
  const sets = openGroups.map((group) => [...group.unresolvedMentionIds].sort().join());
  for (const conflict of receipt.conflicts)
    if (!sets.includes([...conflict.mentionIds].sort().join())) invalid("A conflict does not restate an open group");
  for (const decision of receipt.decisions)
    if (!ambiguousCategories.has(decision.categoryId)) invalid("A decision was recorded for an identity category");
  if (new Set(receipt.decisions.map((decision) => decision.categoryId)).size !== receipt.decisions.length)
    invalid("Two decisions were recorded for one category");
  const stats = receipt.stats;
  if (stats.documentCount !== receipt.documents.length) invalid("Document count disagrees with the list");
  if (stats.mentionCount !== findings.length) invalid("Mention count disagrees with the findings");
  if (stats.entityCount !== receipt.entities.length) invalid("Entity count disagrees with the list");
  if (stats.conflictCount !== receipt.conflicts.length) invalid("Conflict count disagrees with the list");
  if (stats.unresolvedMentionCount !== open.length) invalid("Unresolved count disagrees with the open mentions");
  if (stats.unifiedEntityCount !== receipt.entities.filter((entity) => entity.documentIds.length > 1).length)
    invalid("Unified count disagrees with the entities spanning documents");
  if (stats.decisionCount !== receipt.decisions.length) invalid("Decision count disagrees with the list");
  const agrees = (tally2, reported) => [.../* @__PURE__ */ new Set([...Object.keys(tally2), ...Object.keys(reported)])].every((key) => (tally2[key] ?? 0) === (reported[key] ?? 0));
  const tally = (pick) => {
    const counted = {};
    for (const entity of receipt.entities) counted[pick(entity)] = (counted[pick(entity)] ?? 0) + 1;
    return counted;
  };
  if (!agrees(tally((entity) => entity.categoryId), stats.byCategory))
    invalid("Per-category entity counts disagree with the list");
  const mentionTally = {};
  for (const finding of findings) mentionTally[finding.categoryId] = (mentionTally[finding.categoryId] ?? 0) + 1;
  if (!agrees(mentionTally, stats.mentionsByCategory)) invalid("Per-category mention counts disagree with the findings");
  if (!agrees(tally((entity) => entity.basis), stats.basisCounts)) invalid("Basis counts disagree with the list");
});
strictObject({
  schemaVersion: literal(1),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  normalizationVersion: literal(SENSITIVE_NORMALIZATION_VERSION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  identityCategoryIds: array(sensitiveCategoryIdSchema).min(1),
  ambiguousCategoryIds: array(sensitiveCategoryIdSchema).min(1),
  anchorCategoryIds: array(sensitiveCategoryIdSchema).min(1),
  bases: array(sensitiveResolutionBasisSchema).min(1),
  outcomes: array(sensitiveResolutionOutcomeSchema).min(1),
  conflictKinds: array(sensitiveConflictKindSchema).min(1),
  decisionKinds: array(sensitiveDecisionKindSchema).min(1),
  anchorMaxGap: number().int().min(1).max(1e4),
  segmentBreaks: array(string().min(1).max(2)).min(1),
  codes: array(sensitiveResolutionCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.identityCategoryIds, SENSITIVE_IDENTITY_CATEGORY_IDS))
    invalid("The pin disagrees with the declared value-identified categories");
  if (!same(contract.ambiguousCategoryIds, SENSITIVE_AMBIGUOUS_CATEGORY_IDS))
    invalid("The pin disagrees with the declared ambiguous categories");
  if (!same(contract.anchorCategoryIds, SENSITIVE_ANCHOR_CATEGORY_IDS))
    invalid("The pin disagrees with the declared anchor categories");
  if (!same(contract.bases, sensitiveResolutionBasisSchema.options)) invalid("The pin omits a basis");
  if (!same(contract.outcomes, sensitiveResolutionOutcomeSchema.options)) invalid("The pin omits an outcome");
  if (!same(contract.conflictKinds, sensitiveConflictKindSchema.options)) invalid("The pin omits a conflict kind");
  if (!same(contract.decisionKinds, sensitiveDecisionKindSchema.options)) invalid("The pin omits a decision kind");
  if (!same(contract.codes, sensitiveResolutionCodeSchema.options)) invalid("The pin omits a refusal code");
  if (!same(contract.segmentBreaks, SENSITIVE_RESOLUTION_SEGMENT_BREAKS)) invalid("The pin omits a sentence break");
  if (contract.anchorMaxGap !== SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP) invalid("The pin disagrees about the anchor window");
});
({
  identityCategoryIds: [...SENSITIVE_IDENTITY_CATEGORY_IDS],
  ambiguousCategoryIds: [...SENSITIVE_AMBIGUOUS_CATEGORY_IDS],
  anchorCategoryIds: [...SENSITIVE_ANCHOR_CATEGORY_IDS],
  bases: [...sensitiveResolutionBasisSchema.options].sort(),
  outcomes: [...sensitiveResolutionOutcomeSchema.options].sort(),
  conflictKinds: [...sensitiveConflictKindSchema.options],
  decisionKinds: [...sensitiveDecisionKindSchema.options],
  segmentBreaks: [...SENSITIVE_RESOLUTION_SEGMENT_BREAKS]
});
const SENSITIVE_VAULT_VERSION = "sensitive-vault-v1";
const SENSITIVE_VAULT_KDF_VERSION = "vault-kdf-v1";
const SENSITIVE_VAULT_CIPHER_VERSION = "vault-cipher-v1";
const SENSITIVE_VAULT_SALT_BYTES = 16;
const SENSITIVE_VAULT_NONCE_BYTES = 12;
const SENSITIVE_VAULT_TAG_BYTES = 16;
const SENSITIVE_VAULT_KEY_BYTES = 32;
const SENSITIVE_VAULT_MASTER_MIN_BYTES = 32;
const SENSITIVE_VAULT_MAX_RECORDS = 2e3;
const SENSITIVE_VAULT_MAX_VALUES = 2e4;
const SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES = 4 * 1024 * 1024;
const SENSITIVE_VAULT_RECORD_KINDS = ["mapping"];
const SENSITIVE_VAULT_BASES = ["findings", "records"];
const SENSITIVE_MAPPING_SECTION = "03_实体与映射";
const SENSITIVE_PUBLISH_ROOT_NAME = "02_Agent脱敏材料";
const SENSITIVE_VAULT_SECRET_LABELS = ["master", "salt", "nonce", "key", "ciphertext", "value"];
const SENSITIVE_VAULT_ENVELOPE_FIELDS = [
  "cipherVersion",
  "ciphertext",
  "caseId",
  "kdfVersion",
  "kind",
  "nonce",
  "plaintextBytes",
  "recordCount",
  "salt",
  "tag",
  "valueCount",
  "vaultVersion"
];
const SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS = ["vaultVersion", "kind", "caseId"];
const SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR = "U+001F";
const sensitiveVaultReceiptSchema = strictObject({
  schemaVersion: literal(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  kdfVersion: literal(SENSITIVE_VAULT_KDF_VERSION),
  cipherVersion: literal(SENSITIVE_VAULT_CIPHER_VERSION),
  caseId: string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/),
  kind: _enum(SENSITIVE_VAULT_RECORD_KINDS),
  recordCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  valueCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
  plaintextBytes: number().int().min(1).max(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  ciphertextBytes: number().int().min(0).max(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  saltBytes: literal(SENSITIVE_VAULT_SALT_BYTES),
  nonceBytes: literal(SENSITIVE_VAULT_NONCE_BYTES),
  tagBytes: literal(SENSITIVE_VAULT_TAG_BYTES),
  saltSha256: string().regex(/^[0-9a-f]{64}$/),
  nonceSha256: string().regex(/^[0-9a-f]{64}$/),
  envelopeSha256: string().regex(/^[0-9a-f]{64}$/)
}).refine(
  (receipt) => receipt.ciphertextBytes === receipt.plaintextBytes,
  { message: "密文长度必须等于明文长度：vault-cipher-v1 是流式密码，两者相差即为不可能的信封" }
);
const sensitiveVaultMessages = Object.freeze({
  SENSITIVE_VAULT_INPUT_INVALID: "映射封存输入无效（条目、类别或案件编号不符），未产生任何密文。",
  SENSITIVE_VAULT_KEY_MISSING: "缺少案件主密钥或密钥长度不足，拒绝封存或开封——不降级、不明文落盘。",
  SENSITIVE_VAULT_NONCE_REUSED: "同一案件密钥下重复使用了随机数，已拒绝：重复随机数会使 AES-GCM 失去保密性。",
  SENSITIVE_VAULT_AUTH_FAILED: "密文校验失败：密钥不对、案件不对或字节被改动，均不返回任何明文。",
  SENSITIVE_VAULT_REALM_MISMATCH: "信封不属于本案（案件编号、版本或盐不一致），拒绝开封。",
  SENSITIVE_VAULT_LIMIT_EXCEEDED: "映射规模超出上限，拒绝封存。",
  SENSITIVE_VAULT_PUBLISH_FORBIDDEN: "目标位于 Agent 发布区，拒绝写入：密封映射不得进入 Agent 可读目录。",
  SENSITIVE_VAULT_TARGET_FORBIDDEN: "目标不是内部区的「实体与映射」分节，拒绝写入。",
  SENSITIVE_VAULT_SECRET_IN_LOG: "日志记录携带了密钥材料或还原值，已整条丢弃而不是打码。"
});
const sensitiveVaultCodeSchema = _enum(Object.keys(sensitiveVaultMessages));
const sensitivePassphraseMessages = Object.freeze({
  SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID: "口令不是可派生的输入（为空、超过上限或不是字节），拒绝派生主秘密。",
  SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID: "口令派生参数不在允许范围内，拒绝派生主秘密。",
  SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID: "本案的口令盐记录不合法（字段集、盐或盐摘要对不上），拒绝派生——不会改用默认参数继续。",
  SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING: "本案缺少口令盐记录，拒绝封存：已经封印过的案子不会另造一把盐把损坏掩盖成第一次。",
  SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED: '口令盐记录声明的派生算法不受本版本支持，拒绝派生（这是"该升级"，不是"文件坏了"）。',
  SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED: "口令盐与信封盐相同，域分离被破坏，拒绝派生。"
});
_enum(Object.keys(sensitivePassphraseMessages));
strictObject({
  schemaVersion: literal(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  kdfVersion: literal(SENSITIVE_VAULT_KDF_VERSION),
  cipherVersion: literal(SENSITIVE_VAULT_CIPHER_VERSION),
  kdf: literal("HKDF-SHA256"),
  cipher: literal("AES-256-GCM"),
  saltBytes: literal(SENSITIVE_VAULT_SALT_BYTES),
  nonceBytes: literal(SENSITIVE_VAULT_NONCE_BYTES),
  tagBytes: literal(SENSITIVE_VAULT_TAG_BYTES),
  keyBytes: literal(SENSITIVE_VAULT_KEY_BYTES),
  masterMinBytes: literal(SENSITIVE_VAULT_MASTER_MIN_BYTES),
  recordKinds: array(_enum(SENSITIVE_VAULT_RECORD_KINDS)).min(1),
  bases: array(_enum(SENSITIVE_VAULT_BASES)).min(1),
  categoryIds: array(sensitiveCategoryIdSchema).min(1),
  maxRecords: literal(SENSITIVE_VAULT_MAX_RECORDS),
  maxValues: literal(SENSITIVE_VAULT_MAX_VALUES),
  maxPlaintextBytes: literal(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  mappingSection: literal(SENSITIVE_MAPPING_SECTION),
  publishRootName: literal(SENSITIVE_PUBLISH_ROOT_NAME),
  secretLabels: array(_enum(SENSITIVE_VAULT_SECRET_LABELS)).min(1),
  envelopeFields: array(string().min(1)).min(1),
  associatedDataParts: array(_enum(SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS)).min(1),
  associatedDataSeparator: literal(SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR),
  codes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.recordKinds, SENSITIVE_VAULT_RECORD_KINDS)) invalid("The pin disagrees about the record kinds");
  if (!same(contract.bases, SENSITIVE_VAULT_BASES)) invalid("The pin disagrees about the vault bases");
  if (!same(contract.categoryIds, sensitiveCategoryIdSchema.options)) invalid("The pin omits a category");
  if (!same(contract.secretLabels, SENSITIVE_VAULT_SECRET_LABELS)) invalid("The pin omits a secret label");
  if (!same(contract.envelopeFields, SENSITIVE_VAULT_ENVELOPE_FIELDS)) invalid("The pin disagrees about the envelope fields");
  if (!same(contract.associatedDataParts, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS)) invalid("The pin disagrees about the associated data");
  if (!same(contract.codes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a refusal code");
});
({
  recordKinds: [...SENSITIVE_VAULT_RECORD_KINDS],
  bases: [...SENSITIVE_VAULT_BASES],
  categoryIds: [...sensitiveCategoryIdSchema.options],
  secretLabels: [...SENSITIVE_VAULT_SECRET_LABELS],
  envelopeFields: [...SENSITIVE_VAULT_ENVELOPE_FIELDS],
  associatedDataParts: [...SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS]
});
const SENSITIVE_INTEGRITY_VERSION = "sensitive-integrity-v1";
const SENSITIVE_TOKEN_UNIQUENESS_VERSION = "token-uniqueness-v1";
const SENSITIVE_ENVELOPE_INTEGRITY_VERSION = "envelope-integrity-v1";
const SENSITIVE_CASE_BINDING_VERSION = "case-binding-v1";
const SENSITIVE_INTEGRITY_CLAIMS = ["tokens", "envelope", "binding"];
const SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS = 3;
const SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS = 40;
const sensitiveIntegrityClaimSchema = _enum(SENSITIVE_INTEGRITY_CLAIMS);
const sensitiveIntegrityMessages = Object.freeze({
  SENSITIVE_INTEGRITY_INPUT_INVALID: "完整性校验请求无效，未开始校验。",
  SENSITIVE_INTEGRITY_KEY_MISSING: "缺少案件主密钥或密钥长度不足，无法校验密文校验和——不降级为「未校验」。",
  SENSITIVE_INTEGRITY_CLAIM_UNKNOWN: "要求校验的项不属于本层能回答的三项之一。",
  SENSITIVE_INTEGRITY_ENTITY_INVALID: "实体条目或文书条目结构无效，无法判断代称唯一性。",
  SENSITIVE_INTEGRITY_TOKEN_MALFORMED: "代称形状不成立（不是「【类别N】」形式），不能写入脱敏稿。",
  SENSITIVE_INTEGRITY_TOKEN_DUPLICATE: "两个实体共用一个代称，映射无法区分该代称代表哪个值。",
  SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH: "代称中的字样不是它所属类别的字样，指错了对象种类。",
  SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH: "代称序号与实体序号不一致，或某类别的序号不是 1..n。",
  SENSITIVE_INTEGRITY_FINDING_UNPAIRED: "某处发现带有实体编号却没有代称（或相反），两者必须同进同出。",
  SENSITIVE_INTEGRITY_FINDING_ORPHANED: "某处发现指向实体表中不存在的实体编号。",
  SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH: "某处发现印出的代称或类别与其所属实体不一致。",
  SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH: "信封整体与其签发时的摘要不一致。",
  SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT: "契约声明的关联数据组成与引擎实际使用的不一致。"
});
const sensitiveIntegrityCodeSchema = _enum(Object.keys(sensitiveIntegrityMessages));
const SENSITIVE_TOKEN_ISSUE_CODES = [
  "SENSITIVE_INTEGRITY_ENTITY_INVALID",
  "SENSITIVE_INTEGRITY_TOKEN_MALFORMED",
  "SENSITIVE_INTEGRITY_TOKEN_DUPLICATE",
  "SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH",
  "SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH",
  "SENSITIVE_INTEGRITY_FINDING_UNPAIRED",
  "SENSITIVE_INTEGRITY_FINDING_ORPHANED",
  "SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH"
];
const SENSITIVE_ENVELOPE_ISSUE_CODES = [
  "SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH",
  "SENSITIVE_VAULT_AUTH_FAILED",
  "SENSITIVE_VAULT_REALM_MISMATCH",
  "SENSITIVE_VAULT_INPUT_INVALID",
  "SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT"
];
const SENSITIVE_INTEGRITY_ISSUE_CODES = [
  ...SENSITIVE_TOKEN_ISSUE_CODES,
  ...SENSITIVE_ENVELOPE_ISSUE_CODES
];
const sensitiveIntegrityIssueCodeSchema = union([
  sensitiveIntegrityCodeSchema,
  sensitiveVaultCodeSchema
]);
strictObject({
  schemaVersion: literal(1),
  integrityVersion: literal(SENSITIVE_INTEGRITY_VERSION),
  tokenUniquenessVersion: literal(SENSITIVE_TOKEN_UNIQUENESS_VERSION),
  envelopeIntegrityVersion: literal(SENSITIVE_ENVELOPE_INTEGRITY_VERSION),
  caseBindingVersion: literal(SENSITIVE_CASE_BINDING_VERSION),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  cipherVersion: literal(SENSITIVE_VAULT_CIPHER_VERSION),
  claims: array(sensitiveIntegrityClaimSchema).min(1),
  tokenMinChars: literal(SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS),
  tokenMaxChars: literal(SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS),
  tokenLabels: array(strictObject({
    categoryId: sensitiveCategoryIdSchema,
    tokenLabel: string().min(1).max(32)
  })).min(1),
  tokenIssueCodes: array(sensitiveIntegrityCodeSchema).min(1),
  issueCodes: array(sensitiveIntegrityIssueCodeSchema).min(1),
  inputCodes: array(sensitiveIntegrityCodeSchema).min(1),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.claims, SENSITIVE_INTEGRITY_CLAIMS)) invalid("The pin omits a claim");
  if (!same(contract.tokenIssueCodes, SENSITIVE_TOKEN_ISSUE_CODES)) invalid("The pin omits a token issue code");
  if (!same(contract.issueCodes, SENSITIVE_INTEGRITY_ISSUE_CODES)) invalid("The pin omits an issue code");
  if (SENSITIVE_INTEGRITY_ISSUE_CODES.some((code) => !(code in sensitiveIntegrityMessages) && !(code in sensitiveVaultMessages)))
    invalid("An issue code has no message");
  if (contract.tokenLabels.length !== sensitiveCategoryCatalog.categories.length)
    invalid("The pin does not cover every category");
  for (const entry of sensitiveCategoryCatalog.categories) {
    const pinned = contract.tokenLabels.find((item) => item.categoryId === entry.id);
    if (pinned === void 0 || pinned.tokenLabel !== entry.tokenLabel)
      invalid(`The pin disagrees about the label for ${entry.id}`);
  }
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a vault code");
});
({
  claims: [...SENSITIVE_INTEGRITY_CLAIMS],
  tokenLabels: sensitiveCategoryCatalog.categories.map((entry) => ({
    categoryId: entry.id,
    tokenLabel: entry.tokenLabel
  })),
  tokenIssueCodes: [...SENSITIVE_TOKEN_ISSUE_CODES],
  issueCodes: [...SENSITIVE_INTEGRITY_ISSUE_CODES],
  inputCodes: Object.keys(sensitiveIntegrityMessages).filter((code) => code.startsWith("SENSITIVE_INTEGRITY_") && [
    "SENSITIVE_INTEGRITY_INPUT_INVALID",
    "SENSITIVE_INTEGRITY_KEY_MISSING",
    "SENSITIVE_INTEGRITY_CLAIM_UNKNOWN"
  ].includes(code))
});
new Set(sensitiveCategoryCatalog.categories.map((entry) => entry.tokenLabel));
const SENSITIVE_RECOVERY_VERSION = "sensitive-recovery-v1";
const SENSITIVE_RECOVERY_WARNING_VERSION = "recovery-warning-v1";
const SENSITIVE_RECOVERY_GRANT_VERSION = "recovery-grant-v1";
const SENSITIVE_RECOVERY_RECEIPT_VERSION = "recovery-receipt-v1";
const SENSITIVE_RECOVERY_SECTION = "04_审计与恢复";
const SENSITIVE_RECOVERED_NAME = "recovered-mapping.json";
const SENSITIVE_RECOVERY_STAGING_SUFFIX = ".staging";
const SENSITIVE_RECOVERY_CHECKPOINTS = ["plaintext-staged"];
const SENSITIVE_RECOVERY_STEPS = [
  "warning",
  "confirmation",
  "internal-output",
  "fail-safe-close"
];
const SENSITIVE_RECOVERY_WARNING_FACTS = [
  "reveals-real-identities",
  "identity-count",
  "stays-internal",
  "is-recorded",
  "no-sharing"
];
const SENSITIVE_RECOVERY_CODES = [
  "SENSITIVE_RECOVERY_INPUT_INVALID",
  "SENSITIVE_RECOVERY_SESSION_CLOSED",
  "SENSITIVE_RECOVERY_WARNING_ABSENT",
  "SENSITIVE_RECOVERY_WARNING_DRIFT",
  "SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED",
  "SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH",
  "SENSITIVE_RECOVERY_CONFIRMATION_REPLAY",
  "SENSITIVE_RECOVERY_GRANT_UNKNOWN",
  "SENSITIVE_RECOVERY_GRANT_SPENT",
  "SENSITIVE_RECOVERY_REALM_MISMATCH",
  "SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN",
  "SENSITIVE_RECOVERY_TARGET_FORBIDDEN",
  "SENSITIVE_RECOVERY_DECRYPT_FAILED",
  "SENSITIVE_RECOVERY_WRITE_FAILED"
];
const sensitiveRecoveryMessages = Object.freeze({
  SENSITIVE_RECOVERY_INPUT_INVALID: "恢复请求无效（案件编号、主密钥或回调不合法），未开始恢复。",
  SENSITIVE_RECOVERY_SESSION_CLOSED: "恢复会话已关闭；关闭后不再接受确认或写入，需重新开始流程。",
  SENSITIVE_RECOVERY_WARNING_ABSENT: "确认未附上警示内容；只有摘要不能算作已经看过警示。",
  SENSITIVE_RECOVERY_WARNING_DRIFT: "所附警示内容与其摘要不符，警示已被改动，拒绝确认。",
  SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED: "缺少律师确认（摘要或确认人），不能恢复。",
  SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH: "确认指向的是另一份警示，不是本次恢复的警示。",
  SENSITIVE_RECOVERY_CONFIRMATION_REPLAY: "同一份警示只能确认一次。",
  SENSITIVE_RECOVERY_GRANT_UNKNOWN: "该确认凭据不是本次会话签发的，拒绝恢复。",
  SENSITIVE_RECOVERY_GRANT_SPENT: "该确认凭据已被使用；失败即关闭，需重新确认。",
  SENSITIVE_RECOVERY_REALM_MISMATCH: "凭据或信封所指的案件与本次恢复的案件不一致。",
  SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN: "目标在发布区，恢复明文绝不写入发布区。",
  SENSITIVE_RECOVERY_TARGET_FORBIDDEN: "目标不在内部区「审计与恢复」分节，或文件名不是约定的恢复文件名。",
  SENSITIVE_RECOVERY_DECRYPT_FAILED: "解密失败（校验和不符或密钥不匹配），已安全终止且未写出任何内容。",
  SENSITIVE_RECOVERY_WRITE_FAILED: "写入内部区失败，已丢弃暂存文件且未留下部分内容。"
});
const sensitiveRecoveryCodeSchema = _enum(SENSITIVE_RECOVERY_CODES);
const sensitiveRecoveryStepSchema = _enum(SENSITIVE_RECOVERY_STEPS);
strictObject({
  schemaVersion: literal(1),
  recoveryVersion: literal(SENSITIVE_RECOVERY_VERSION),
  warningVersion: literal(SENSITIVE_RECOVERY_WARNING_VERSION),
  grantVersion: literal(SENSITIVE_RECOVERY_GRANT_VERSION),
  receiptVersion: literal(SENSITIVE_RECOVERY_RECEIPT_VERSION),
  recoverySection: literal(SENSITIVE_RECOVERY_SECTION),
  recoveredName: literal(SENSITIVE_RECOVERED_NAME),
  stagingSuffix: literal(SENSITIVE_RECOVERY_STAGING_SUFFIX),
  checkpoints: array(_enum(SENSITIVE_RECOVERY_CHECKPOINTS)).min(1),
  steps: array(sensitiveRecoveryStepSchema).min(1),
  warningFacts: array(_enum(SENSITIVE_RECOVERY_WARNING_FACTS)).min(1),
  warningTemplates: record(_enum(SENSITIVE_RECOVERY_WARNING_FACTS), string().min(1)),
  categories: array(sensitiveCategoryIdSchema).min(1),
  codes: array(sensitiveRecoveryCodeSchema).min(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.codes, SENSITIVE_RECOVERY_CODES)) invalid("The pin omits a recovery code");
  if (!same(contract.steps, SENSITIVE_RECOVERY_STEPS)) invalid("The pin omits a step");
  if (!same(contract.warningFacts, SENSITIVE_RECOVERY_WARNING_FACTS))
    invalid("The pin omits a warning fact");
  if (!same(Object.keys(contract.warningTemplates), SENSITIVE_RECOVERY_WARNING_FACTS))
    invalid("The warning does not say exactly the facts it declares");
  for (const required of ["warning", "internal-output", "fail-safe-close"]) {
    if (!contract.steps.includes(required)) invalid(`The flow no longer declares ${required}`);
  }
  if (SENSITIVE_RECOVERY_CODES.some((code) => sensitiveRecoveryMessages[code].length === 0))
    invalid("A recovery code has no sentence");
  if (!same(contract.categories, sensitiveCategoryCatalog.categories.map((entry) => entry.id)))
    invalid("The pin does not cover every category");
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a vault code");
});
const sensitiveRecoveryWarningTemplates = Object.freeze({
  "reveals-real-identities": "本次恢复会把代称还原为真实身份，明文将出现在内部工作区。",
  "identity-count": "将被还原的条目数为 %d 项，涉及 %d 个取值。",
  "stays-internal": `恢复结果只写入内部区「${SENSITIVE_RECOVERY_SECTION}」，不会写入发布区，也不会进入 Agent 可读目录。`,
  "is-recorded": "本次恢复与确认人将被记入审计。",
  "no-sharing": "恢复结果不得对外提供；确需交付，请另行重新发布。"
});
({
  checkpoints: [...SENSITIVE_RECOVERY_CHECKPOINTS],
  steps: [...SENSITIVE_RECOVERY_STEPS],
  warningFacts: [...SENSITIVE_RECOVERY_WARNING_FACTS],
  warningTemplates: { ...sensitiveRecoveryWarningTemplates },
  categories: sensitiveCategoryCatalog.categories.map((entry) => entry.id),
  codes: [...SENSITIVE_RECOVERY_CODES]
});
const SENSITIVE_AUDIT_VERSION = "sensitive-audit-v1";
const SENSITIVE_AUDIT_ENTRY_VERSION = "audit-entry-v1";
const SENSITIVE_AUDIT_SECTION = "04_审计与恢复";
const SENSITIVE_AUDIT_NAME = "audit-log.jsonl";
const SENSITIVE_AUDIT_REDACTION = "[已屏蔽]";
const SENSITIVE_AUDIT_STEPS = [
  "identifiers-only",
  "scrub-before-write",
  "append-internally"
];
const SENSITIVE_AUDIT_FIELD_KINDS = ["identifier", "action", "outcome"];
const SENSITIVE_AUDIT_FIELD_RULES = [
  "no-document-text",
  "no-key-material",
  "no-restored-value",
  "no-absolute-path",
  "closed-set"
];
const SENSITIVE_AUDIT_FIELDS = [
  { name: "entryVersion", kind: "outcome" },
  { name: "caseId", kind: "identifier" },
  { name: "actor", kind: "identifier" },
  { name: "action", kind: "action" },
  { name: "outcome", kind: "outcome" },
  { name: "occurredAt", kind: "outcome" },
  { name: "correlationId", kind: "identifier" },
  { name: "objectId", kind: "identifier" },
  { name: "categoryId", kind: "identifier" },
  { name: "recordCount", kind: "outcome" },
  { name: "redactedCount", kind: "outcome" },
  { name: "redactionLabels", kind: "outcome" }
];
const SENSITIVE_AUDIT_ACTIONS = [
  "case-opened",
  "documents-imported",
  "text-scanned",
  "entities-resolved",
  "mapping-sealed",
  "review-decided",
  "release-planned",
  "release-published",
  "mapping-verified",
  "mapping-recovered"
];
const SENSITIVE_AUDIT_OUTCOMES = [
  "succeeded",
  "refused",
  "failed",
  "abstained"
];
const SENSITIVE_AUDIT_SCRUBBED_FIELDS = [
  "actor",
  "objectId",
  "correlationId"
];
const SENSITIVE_AUDIT_POLICY_FIELDS = ["mode", "reduction", "internalOnly"];
const SENSITIVE_AUDIT_STRUCTURAL_LABELS = [
  "id-card",
  "bank-card",
  "mobile",
  "telephone",
  "e-mail",
  "case-number",
  "unified-code"
];
const SENSITIVE_AUDIT_CODES = [
  "SENSITIVE_AUDIT_INPUT_INVALID",
  "SENSITIVE_AUDIT_FIELD_UNKNOWN",
  "SENSITIVE_AUDIT_ACTION_UNKNOWN",
  "SENSITIVE_AUDIT_OUTCOME_UNKNOWN",
  "SENSITIVE_AUDIT_ACTOR_INVALID",
  "SENSITIVE_AUDIT_OBJECT_ID_INVALID",
  "SENSITIVE_AUDIT_CORRELATION_INVALID",
  "SENSITIVE_AUDIT_TIME_INVALID",
  "SENSITIVE_AUDIT_COUNT_INVALID",
  "SENSITIVE_AUDIT_TARGET_FORBIDDEN",
  "SENSITIVE_AUDIT_WRITE_FAILED"
];
const sensitiveAuditMessages = Object.freeze({
  SENSITIVE_AUDIT_INPUT_INVALID: "审计条目无效（案件编号或类别不在允许范围），未记录。",
  SENSITIVE_AUDIT_FIELD_UNKNOWN: "审计条目带有本层不认识的字段，拒绝记录。",
  SENSITIVE_AUDIT_ACTION_UNKNOWN: "动作不在允许列表内，拒绝记录。",
  SENSITIVE_AUDIT_OUTCOME_UNKNOWN: "结果不在允许列表内，拒绝记录。",
  SENSITIVE_AUDIT_ACTOR_INVALID: "操作人标识为空、含换行或超出长度上限，拒绝记录。",
  SENSITIVE_AUDIT_OBJECT_ID_INVALID: "对象标识为空、含换行或超出长度上限，拒绝记录。",
  SENSITIVE_AUDIT_CORRELATION_INVALID: "关联编号含不允许的字符或超出长度上限，拒绝记录。",
  SENSITIVE_AUDIT_TIME_INVALID: "发生时间不是约定格式（UTC ISO-8601），拒绝记录。",
  SENSITIVE_AUDIT_COUNT_INVALID: "计数不是非负整数或超出上限，拒绝记录。",
  SENSITIVE_AUDIT_TARGET_FORBIDDEN: "审计日志只能写入内部区「审计与恢复」，且文件名必须固定。",
  SENSITIVE_AUDIT_WRITE_FAILED: "写入审计日志失败，未留下半行内容。"
});
const sensitiveAuditCodeSchema = _enum(SENSITIVE_AUDIT_CODES);
const sensitiveAuditActionSchema = _enum(SENSITIVE_AUDIT_ACTIONS);
const sensitiveAuditOutcomeSchema = _enum(SENSITIVE_AUDIT_OUTCOMES);
const sensitiveAuditFieldKindSchema = _enum(SENSITIVE_AUDIT_FIELD_KINDS);
strictObject({
  schemaVersion: literal(1),
  auditVersion: literal(SENSITIVE_AUDIT_VERSION),
  entryVersion: literal(SENSITIVE_AUDIT_ENTRY_VERSION),
  auditSection: literal(SENSITIVE_AUDIT_SECTION),
  auditName: literal(SENSITIVE_AUDIT_NAME),
  appendTempSuffix: literal(".writing"),
  steps: array(_enum(SENSITIVE_AUDIT_STEPS)).min(1),
  fieldRules: array(_enum(SENSITIVE_AUDIT_FIELD_RULES)).min(1),
  fields: array(strictObject({
    name: string().min(1),
    kind: sensitiveAuditFieldKindSchema
  })).min(1),
  // The fields the screen covers, declared here as well so a reader can check
  // "which fields may carry text" against the pin without a round trip.  Without
  // this key in the schema the pin could drop it entirely and still validate,
  // which would leave the second clause with nothing in the pin to point at.
  scrubbedFields: array(_enum(SENSITIVE_AUDIT_SCRUBBED_FIELDS)).min(1),
  policyFields: array(_enum(SENSITIVE_AUDIT_POLICY_FIELDS)).min(1),
  actions: array(sensitiveAuditActionSchema).min(1),
  outcomes: array(sensitiveAuditOutcomeSchema).min(1),
  secretLabels: array(_enum(SENSITIVE_VAULT_SECRET_LABELS)).min(1),
  redaction: literal(SENSITIVE_AUDIT_REDACTION),
  limits: strictObject({
    actorChars: number().int().positive(),
    objectChars: number().int().positive(),
    correlationChars: number().int().positive(),
    redactionLabels: number().int().positive(),
    recordCount: number().int().positive()
  }),
  structuralLabels: array(_enum(SENSITIVE_AUDIT_STRUCTURAL_LABELS)).min(1),
  codes: array(sensitiveAuditCodeSchema).min(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.codes, SENSITIVE_AUDIT_CODES)) invalid("The pin omits an audit code");
  if (!same(contract.actions, SENSITIVE_AUDIT_ACTIONS)) invalid("The pin omits an action");
  if (!same(contract.outcomes, SENSITIVE_AUDIT_OUTCOMES)) invalid("The pin omits an outcome");
  if (!same(contract.steps, SENSITIVE_AUDIT_STEPS)) invalid("The pin omits a step");
  if (!same(contract.structuralLabels, SENSITIVE_AUDIT_STRUCTURAL_LABELS))
    invalid("The pin omits a structural pattern");
  if (!same(
    contract.fields.map((field) => field.name),
    SENSITIVE_AUDIT_FIELDS.map((field) => field.name)
  ))
    invalid("The pin omits an audit field");
  if (new Set(contract.fields.map((field) => field.kind)).size !== SENSITIVE_AUDIT_FIELD_KINDS.length)
    invalid("A field kind is unrepresented in the pin");
  if (!same(contract.fieldRules, SENSITIVE_AUDIT_FIELD_RULES))
    invalid("The pin omits a field rule");
  if (!same(contract.scrubbedFields, SENSITIVE_AUDIT_SCRUBBED_FIELDS))
    invalid("The pin omits a scrubbed field");
  if (!same(contract.policyFields, SENSITIVE_AUDIT_POLICY_FIELDS))
    invalid("The pin omits a policy field");
  for (const required of ["identifiers-only", "scrub-before-write"])
    if (!contract.steps.includes(required)) invalid(`The log no longer declares ${required}`);
  if (contract.auditSection === SENSITIVE_PUBLISH_ROOT_NAME)
    invalid("The audit section is the publish area");
  if (SENSITIVE_AUDIT_CODES.some((code) => sensitiveAuditMessages[code].length === 0))
    invalid("An audit code has no sentence");
  if (!same(contract.secretLabels, SENSITIVE_VAULT_SECRET_LABELS)) invalid("The pin omits a secret label");
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a vault code");
});
({
  steps: [...SENSITIVE_AUDIT_STEPS],
  fieldRules: [...SENSITIVE_AUDIT_FIELD_RULES],
  fields: SENSITIVE_AUDIT_FIELDS.map((field) => ({ name: field.name, kind: field.kind })),
  scrubbedFields: [...SENSITIVE_AUDIT_SCRUBBED_FIELDS],
  policyFields: [...SENSITIVE_AUDIT_POLICY_FIELDS],
  actions: [...SENSITIVE_AUDIT_ACTIONS],
  outcomes: [...SENSITIVE_AUDIT_OUTCOMES],
  secretLabels: [...SENSITIVE_VAULT_SECRET_LABELS],
  structuralLabels: [...SENSITIVE_AUDIT_STRUCTURAL_LABELS],
  codes: [...SENSITIVE_AUDIT_CODES]
});
const SENSITIVE_SIGN_VERSION = "sensitive-signature-v1";
const SENSITIVE_SIGN_RECORD_VERSION = "release-signature-v1";
const SENSITIVE_SIGN_SECTION = "04_审计与恢复";
const SENSITIVE_SIGN_NAME = "release-signatures.jsonl";
const SENSITIVE_SIGN_MANIFEST_NAME = "manifest.json";
const SENSITIVE_SIGN_TEMP_SUFFIX = ".writing";
const SENSITIVE_SIGN_STEPS = [
  "reviewer-recorded",
  "rules-version-recorded",
  "report-attested",
  "materials-rehashed"
];
const SENSITIVE_SIGN_FIELD_KINDS = [
  "release",
  "signer",
  "rules",
  "report",
  "materials",
  "identifier",
  "outcome"
];
const SENSITIVE_SIGN_FIELD_RULES = [
  "no-document-text",
  "no-key-material",
  "no-restored-value",
  "no-absolute-path",
  "closed-set"
];
const SENSITIVE_SIGN_SCREEN_POLICIES = ["refuse", "rewrite"];
const SENSITIVE_SIGN_REVIEWER_PATTERN = "^[A-Za-z0-9._-]{1,64}$";
const SENSITIVE_SIGN_CORRELATION_PATTERN = "^[A-Za-z0-9._-]{1,64}$";
const SENSITIVE_SIGN_FIELDS = [
  { name: "recordVersion", kind: "outcome" },
  { name: "releaseId", kind: "release" },
  { name: "manifestDigest", kind: "release" },
  { name: "reviewer", kind: "signer" },
  { name: "ruleSetVersion", kind: "rules" },
  { name: "policyVersion", kind: "rules" },
  { name: "reportDigest", kind: "report" },
  { name: "reportDocumentCount", kind: "report" },
  { name: "reportRefusedCount", kind: "report" },
  { name: "materialCount", kind: "materials" },
  { name: "materialRoot", kind: "materials" },
  { name: "signedAt", kind: "outcome" },
  { name: "correlationId", kind: "identifier" }
];
const SENSITIVE_SIGN_STEP_KINDS = [
  { step: "reviewer-recorded", kind: "signer" },
  { step: "rules-version-recorded", kind: "rules" },
  { step: "report-attested", kind: "report" },
  { step: "materials-rehashed", kind: "materials" }
];
const SENSITIVE_SIGN_SCRUBBED_FIELDS = ["reviewer", "correlationId"];
const SENSITIVE_SIGN_SCREEN_POLICY = [
  { field: "reviewer", policy: "refuse" },
  { field: "correlationId", policy: "rewrite" }
];
const SENSITIVE_SIGN_MANIFEST_KEYS = [
  "schemaVersion",
  "releaseVersion",
  "releaseId",
  "entries",
  "counts",
  "contentDigest",
  "provenance"
];
const SENSITIVE_SIGN_PROVENANCE_KEYS = [
  "sourcePlanDigest",
  "indexDigest",
  "reportDigest"
];
const SENSITIVE_SIGN_MATERIAL_KEYS = ["path", "byteSize", "digest"];
const SENSITIVE_SIGN_REPORT_KEYS = [
  "schemaVersion",
  "publishVersion",
  "releaseId",
  "documents",
  "findings",
  "byKind",
  "byFamily",
  "stats",
  "reportDigest"
];
const SENSITIVE_SIGN_REPORT_STATS_KEYS = [
  "documentCount",
  "converged",
  "refusedReferenceCount"
];
const SENSITIVE_SIGN_CODES = [
  "SENSITIVE_SIGN_INPUT_INVALID",
  "SENSITIVE_SIGN_FIELD_UNKNOWN",
  "SENSITIVE_SIGN_REVIEWER_INVALID",
  "SENSITIVE_SIGN_CORRELATION_INVALID",
  "SENSITIVE_SIGN_TIME_INVALID",
  "SENSITIVE_SIGN_MANIFEST_INVALID",
  "SENSITIVE_SIGN_REPORT_ABSENT",
  "SENSITIVE_SIGN_REPORT_DRIFT",
  "SENSITIVE_SIGN_REPORT_BLOCKED",
  "SENSITIVE_SIGN_MATERIAL_MISSING",
  "SENSITIVE_SIGN_MATERIAL_MISMATCH",
  "SENSITIVE_SIGN_ALREADY_SIGNED",
  "SENSITIVE_SIGN_LEDGER_INVALID",
  "SENSITIVE_SIGN_LEDGER_TRUNCATED",
  "SENSITIVE_SIGN_TARGET_FORBIDDEN",
  "SENSITIVE_SIGN_WRITE_FAILED"
];
const sensitiveSignMessages = Object.freeze({
  SENSITIVE_SIGN_INPUT_INVALID: "签署请求无效，未记录。",
  SENSITIVE_SIGN_FIELD_UNKNOWN: "签署记录带有本层不认识的字段，拒绝记录。",
  SENSITIVE_SIGN_REVIEWER_INVALID: "复核人必须是标识（不是姓名），且不得包含被屏蔽的内容或超出长度上限；拒绝记录。",
  SENSITIVE_SIGN_CORRELATION_INVALID: "关联编号含不允许的字符或超出长度上限，拒绝记录。",
  SENSITIVE_SIGN_TIME_INVALID: "签署时间不是约定格式（UTC ISO-8601），拒绝记录。",
  SENSITIVE_SIGN_MANIFEST_INVALID: "版本清单的形状不是本层认识的那一份，拒绝签署。",
  SENSITIVE_SIGN_REPORT_ABSENT: "没有安全报告，无法签署。",
  SENSITIVE_SIGN_REPORT_DRIFT: "安全报告与清单互相矛盾（报告自身摘要、所属版本或清单绑定不一致），拒绝签署。",
  SENSITIVE_SIGN_REPORT_BLOCKED: "安全报告本身自洽，但列出了阻断项（未收敛或存在被拒引用），拒绝签署。",
  SENSITIVE_SIGN_MATERIAL_MISSING: "清单声明的材料在版本目录里找不到，或路径不落在版本目录内，拒绝签署。",
  SENSITIVE_SIGN_MATERIAL_MISMATCH: "材料的字节数或摘要与清单声明不一致，拒绝签署。",
  SENSITIVE_SIGN_ALREADY_SIGNED: "该发布版本已经有一份签署记录，本层不接受第二次签署。",
  SENSITIVE_SIGN_LEDGER_INVALID: "签署台账存在但读不出来，无法证明该版本尚未签署，拒绝写入。",
  SENSITIVE_SIGN_LEDGER_TRUNCATED: "签署台账最后一行不完整，已保留原始内容并暂停签署；请先核验台账，不会自动截断。",
  SENSITIVE_SIGN_TARGET_FORBIDDEN: "签署台账只能写入内部区「审计与恢复」，且文件名必须固定。",
  SENSITIVE_SIGN_WRITE_FAILED: "写入签署台账失败，请核验台账状态；不会自动重试或删改已有内容。"
});
const sensitiveSignCodeSchema = _enum(SENSITIVE_SIGN_CODES);
const sensitiveSignStepSchema = _enum(SENSITIVE_SIGN_STEPS);
const sensitiveSignFieldKindSchema = _enum(SENSITIVE_SIGN_FIELD_KINDS);
const sensitiveSignScreenPolicySchema = _enum(SENSITIVE_SIGN_SCREEN_POLICIES);
strictObject({
  schemaVersion: literal(1),
  signVersion: literal(SENSITIVE_SIGN_VERSION),
  recordVersion: literal(SENSITIVE_SIGN_RECORD_VERSION),
  signatureSection: literal(SENSITIVE_SIGN_SECTION),
  signatureName: literal(SENSITIVE_SIGN_NAME),
  signatureTempSuffix: literal(SENSITIVE_SIGN_TEMP_SUFFIX),
  manifestName: literal(SENSITIVE_SIGN_MANIFEST_NAME),
  steps: array(sensitiveSignStepSchema).min(1),
  stepKinds: array(strictObject({
    step: sensitiveSignStepSchema,
    kind: sensitiveSignFieldKindSchema
  })).min(1),
  fieldRules: array(_enum(SENSITIVE_SIGN_FIELD_RULES)).min(1),
  fields: array(strictObject({
    name: string().min(1),
    kind: sensitiveSignFieldKindSchema
  })).min(1),
  fieldKinds: array(sensitiveSignFieldKindSchema).min(1),
  scrubbedFields: array(_enum(SENSITIVE_SIGN_SCRUBBED_FIELDS)).min(1),
  screenPolicy: array(strictObject({
    field: _enum(SENSITIVE_SIGN_SCRUBBED_FIELDS),
    policy: sensitiveSignScreenPolicySchema
  })).min(1),
  // The two shapes travel as their source text, and the schema closes over them
  // for the same reason it closes over the field table: a pin that kept a
  // `reviewer` field but lost the pattern that makes it an identifier would still
  // have the shape of a complete document while accepting a personal name.
  reviewerPattern: literal(SENSITIVE_SIGN_REVIEWER_PATTERN),
  correlationPattern: literal(SENSITIVE_SIGN_CORRELATION_PATTERN),
  manifestKeys: array(_enum(SENSITIVE_SIGN_MANIFEST_KEYS)).min(1),
  provenanceKeys: array(_enum(SENSITIVE_SIGN_PROVENANCE_KEYS)).min(1),
  materialKeys: array(_enum(SENSITIVE_SIGN_MATERIAL_KEYS)).min(1),
  reportKeys: array(_enum(SENSITIVE_SIGN_REPORT_KEYS)).min(1),
  reportStatsKeys: array(_enum(SENSITIVE_SIGN_REPORT_STATS_KEYS)).min(1),
  limits: strictObject({
    reviewerChars: number().int().positive(),
    correlationChars: number().int().positive(),
    materials: number().int().positive(),
    materialBytes: number().int().positive(),
    digestChars: number().int().positive()
  }),
  redaction: literal(SENSITIVE_AUDIT_REDACTION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  codes: array(sensitiveSignCodeSchema).min(1),
  auditCodes: array(sensitiveAuditCodeSchema).min(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.codes, SENSITIVE_SIGN_CODES)) invalid("The pin omits a signature code");
  if (!same(contract.steps, SENSITIVE_SIGN_STEPS)) invalid("The pin omits a step");
  if (!same(contract.fieldKinds, SENSITIVE_SIGN_FIELD_KINDS))
    invalid("The pin omits a field kind");
  if (!same(
    contract.fields.map((field) => field.name),
    SENSITIVE_SIGN_FIELDS.map((field) => field.name)
  ))
    invalid("The pin omits a signature field");
  if (new Set(contract.fields.map((field) => field.kind)).size !== SENSITIVE_SIGN_FIELD_KINDS.length)
    invalid("A field kind is unrepresented in the pin");
  if (contract.stepKinds.length !== SENSITIVE_SIGN_STEP_KINDS.length)
    invalid("The pin omits a clause");
  for (const pair of SENSITIVE_SIGN_STEP_KINDS) {
    const carried = contract.stepKinds.find((entry) => entry.step === pair.step);
    if (!carried || carried.kind !== pair.kind)
      invalid(`The pin answers ${pair.step} with the wrong kind of field`);
  }
  for (const pair of SENSITIVE_SIGN_STEP_KINDS)
    if (!contract.fields.some((field) => field.kind === pair.kind))
      invalid(`No field answers ${pair.step}`);
  for (const kind of ["signer", "rules", "report", "materials"])
    if (!contract.fieldKinds.includes(kind)) invalid(`The pin omits the ${kind} kind`);
  if (!same(contract.fieldRules, SENSITIVE_SIGN_FIELD_RULES))
    invalid("The pin omits a field rule");
  if (!same(contract.scrubbedFields, SENSITIVE_SIGN_SCRUBBED_FIELDS))
    invalid("The pin omits a scrubbed field");
  if (contract.screenPolicy.length !== SENSITIVE_SIGN_SCREEN_POLICY.length)
    invalid("The pin omits a screen policy");
  for (const entry of SENSITIVE_SIGN_SCREEN_POLICY) {
    const carried = contract.screenPolicy.find((item) => item.field === entry.field);
    if (!carried || carried.policy !== entry.policy)
      invalid(`The pin gives ${entry.field} the wrong screen policy`);
  }
  if (!same(contract.manifestKeys, SENSITIVE_SIGN_MANIFEST_KEYS))
    invalid("The pin omits a manifest key");
  if (!same(contract.provenanceKeys, SENSITIVE_SIGN_PROVENANCE_KEYS))
    invalid("The pin omits a provenance key");
  if (!same(contract.materialKeys, SENSITIVE_SIGN_MATERIAL_KEYS))
    invalid("The pin omits a material key");
  if (!same(contract.reportKeys, SENSITIVE_SIGN_REPORT_KEYS))
    invalid("The pin omits a report key");
  if (!same(contract.reportStatsKeys, SENSITIVE_SIGN_REPORT_STATS_KEYS))
    invalid("The pin omits a report statistic");
  for (const code of [
    "SENSITIVE_SIGN_REPORT_ABSENT",
    "SENSITIVE_SIGN_REPORT_DRIFT",
    "SENSITIVE_SIGN_REPORT_BLOCKED"
  ])
    if (!contract.codes.includes(code)) invalid(`The report clause lost ${code}`);
  if (!contract.screenPolicy.some((entry) => entry.field === "reviewer" && entry.policy === "refuse"))
    invalid("The reviewer is no longer gated");
  if (new RegExp(contract.reviewerPattern).test("张三"))
    invalid("The reviewer pattern accepts a personal name");
  if (!new RegExp(contract.reviewerPattern).test("lawyer-001"))
    invalid("The reviewer pattern rejects an identifier");
  if (new RegExp(contract.reviewerPattern).test("lawyer 001"))
    invalid("The reviewer pattern accepts a space");
  if (contract.correlationPattern !== contract.reviewerPattern)
    invalid("The signature handle is judged by a different shape than the audit log");
  if (contract.signatureSection === SENSITIVE_PUBLISH_ROOT_NAME)
    invalid("The signature section is the publish area");
  if (SENSITIVE_SIGN_CODES.some((code) => sensitiveSignMessages[code].length === 0))
    invalid("A signature code has no sentence");
  if (!same(contract.auditCodes, SENSITIVE_AUDIT_CODES))
    invalid("The pin omits an audit code");
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options))
    invalid("The pin omits a vault code");
});
({
  steps: [...SENSITIVE_SIGN_STEPS],
  stepKinds: SENSITIVE_SIGN_STEP_KINDS.map((pair) => ({ step: pair.step, kind: pair.kind })),
  fieldRules: [...SENSITIVE_SIGN_FIELD_RULES],
  fields: SENSITIVE_SIGN_FIELDS.map((field) => ({ name: field.name, kind: field.kind })),
  fieldKinds: [...SENSITIVE_SIGN_FIELD_KINDS],
  scrubbedFields: [...SENSITIVE_SIGN_SCRUBBED_FIELDS],
  screenPolicy: SENSITIVE_SIGN_SCREEN_POLICY.map((entry) => ({
    field: entry.field,
    policy: entry.policy
  })),
  manifestKeys: [...SENSITIVE_SIGN_MANIFEST_KEYS],
  provenanceKeys: [...SENSITIVE_SIGN_PROVENANCE_KEYS],
  materialKeys: [...SENSITIVE_SIGN_MATERIAL_KEYS],
  reportKeys: [...SENSITIVE_SIGN_REPORT_KEYS],
  reportStatsKeys: [...SENSITIVE_SIGN_REPORT_STATS_KEYS],
  codes: [...SENSITIVE_SIGN_CODES],
  auditCodes: [...SENSITIVE_AUDIT_CODES]
});
const legacyExportReceiptSchema = strictObject({
  sourceWorkspaceId: uuid(),
  releaseId: uuid(),
  manifestSha256: string().regex(/^[a-f0-9]{64}$/u),
  files: number().int().min(1).max(2048),
  bytes: number().int().min(1).max(68719476736),
  verified: literal(true)
});
const migrationSignatureHistorySchema = strictObject({
  sourceWorkspaceId: uuid(),
  format: literal("release-signature-v1"),
  releaseId: uuid(),
  reviewer: string().min(1).max(80),
  signedAt: string().min(1).max(40),
  manifestSha256: string().regex(/^[a-f0-9]{64}$/u),
  recordDigest: string().regex(/^[a-f0-9]{32}$/u)
});
const migrationViewSchema = strictObject({
  sourceWorkspaceId: uuid(),
  sourceDigest: string().regex(/^[a-f0-9]{64}$/u),
  originals: number().int().min(0).max(256),
  historyFiles: number().int().min(1).max(4096),
  decisions: number().int().min(0).max(2e4),
  batches: number().int().min(0).max(2e4),
  manualActs: number().int().min(0).max(2e3),
  publications: number().int().min(0).max(4096),
  signatures: number().int().min(0).max(4096),
  hasEncryptedMapping: boolean(),
  signatureHistory: array(migrationSignatureHistorySchema).max(50),
  signatureHistoryTruncated: boolean(),
  legacyState: strictObject({
    hasScan: boolean(),
    hasResolution: boolean(),
    hasRegion: boolean(),
    hasPreviewConfirmation: boolean(),
    policy: sensitivePolicySchema.nullable()
  }).optional(),
  legacyPublications: array(strictObject({
    releaseId: uuid(),
    manifestSha256: string().regex(/^[a-f0-9]{64}$/u),
    entryCount: number().int().min(1).max(2048),
    byteCount: number().int().min(0).max(68719476736)
  })).max(4096).optional(),
  pendingOperations: array(strictObject({
    operationId: uuid(),
    targetWorkspaceId: uuid(),
    state: _enum(["needs-reconcile", "registered"])
  })).max(64).optional(),
  requiresNewReview: literal(true)
});
const migrationReceiptSchema = strictObject({
  operationId: uuid(),
  sourceWorkspaceId: uuid(),
  targetWorkspaceId: uuid(),
  provenanceSha256: string().regex(/^[a-f0-9]{64}$/u),
  originals: number().int().min(0).max(256),
  historyFiles: number().int().min(1).max(4096),
  mappingAuthenticated: boolean(),
  requiresNewReview: literal(true)
});
const parsingBatchInputSchema = strictObject({
  workspaceId: uuidSchema,
  materialIds: array(uuidSchema).min(1).max(256).refine((ids) => new Set(ids).size === ids.length),
  mode: routeModeSchema,
  timeoutMs: number().int().min(1).max(84e4)
});
const parsingBatchSnapshotSchema = strictObject({
  batchId: uuidSchema,
  workspaceId: uuidSchema,
  state: _enum(["running", "cancelling", "completed", "cancelled", "failed"]),
  errorCode: errorCodeSchema.optional(),
  items: array(strictObject({
    materialId: uuidSchema,
    state: _enum(["queued", "running", "succeeded", "failed", "cancelled"]),
    stage: string().regex(/^[a-z][a-z0-9-]{0,63}$/).optional(),
    percent: number().int().min(0).max(100).optional(),
    route: routeSummarySchema.optional(),
    errorCode: errorCodeSchema.optional()
  })).min(1).max(256)
}).superRefine((batch, ctx) => {
  if (new Set(batch.items.map((item) => item.materialId)).size !== batch.items.length) ctx.addIssue({ code: "custom", message: "Duplicate material" });
  if (batch.state === "failed" && !batch.errorCode) ctx.addIssue({ code: "custom", message: "Missing batch failure" });
  if (batch.errorCode && batch.state !== "failed" && batch.state !== "running" && batch.state !== "cancelling") ctx.addIssue({ code: "custom", message: "Unexpected batch failure" });
  for (const item of batch.items) {
    if (item.route && (item.route.workspaceId !== batch.workspaceId || item.route.materialId !== item.materialId || item.route.status !== item.state || item.route.errorCode !== item.errorCode)) ctx.addIssue({ code: "custom", message: "Route binding mismatch" });
    if (item.state === "succeeded" && !item.route) ctx.addIssue({ code: "custom", message: "Missing successful route" });
    if (!["running", "cancelling"].includes(batch.state) && ["queued", "running"].includes(item.state)) ctx.addIssue({ code: "custom", message: "Terminal batch has live items" });
  }
});
const caseLabelSchema = string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/);
const workspaceSummarySchema = strictObject({
  workspaceId: uuidSchema,
  caseLabel: caseLabelSchema,
  revision: number().int().min(1).max(99999999),
  publication: literal("unpublished"),
  storageFormat: _enum(["legacy-v1", "activation-v2"]).optional()
});
const workspaceMessages = Object.freeze({
  ...ERROR_MESSAGES,
  ...importMessages,
  ...sensitiveVaultMessages,
  ...sensitivePassphraseMessages,
  SENSITIVE_MIGRATION_INVALID: "迁移认证参数或两次新口令校验未通过，未登记新副本。",
  MIGRATION_SOURCE_CHANGED: "旧工作区的已验证内容已变化，请重新查看迁移预检。",
  MIGRATION_LIMIT: "迁移选择集超过 2048 个文件或保护资源上限，原件已保留，未登记副本。",
  MIGRATION_INDETERMINATE: "迁移结果待确认，请保留操作编号与现场。未完成验证的副本不能继续处理。",
  INVALID_REQUEST: "工作区请求格式不符合约定。",
  FORBIDDEN: "此页面无权操作工作区。",
  BUSY: "工作区正在处理另一项操作，请稍后重试。",
  WORKSPACE_COLLISION: "目标目录已存在。请选择另一个发布父目录，已有内容不会被覆盖。",
  WORKSPACE_INVALID: "工作区结构或清单校验未通过，已停止操作。",
  WORKSPACE_VERSION: "此工作区的数据版本不受当前应用支持。",
  WORKSPACE_READ_ONLY: "旧格式工作区以只读方式打开。请显式迁移到新副本后继续处理。",
  WORKSPACE_CONFLICT: "清单版本已变化，请重新打开工作区。",
  WORKSPACE_IO: "本地工作区操作未完成，请检查目录权限和可用空间。",
  WORKSPACE_RECOVERY: "中断恢复尚未完成或记录校验失败，已阻止继续处理。请保留工作区并检查目录权限。",
  INVALID_RESPONSE: "工作区响应校验未通过。"
});
const errorSchema = union(Object.keys(workspaceMessages).map((code) => strictObject({
  code: literal(code),
  message: literal(workspaceMessages[code])
})));
const base$1 = { protocolVersion: literal(1), requestId: uuidSchema };
discriminatedUnion("action", [
  strictObject({ ...base$1, action: literal("create"), caseLabel: caseLabelSchema }),
  strictObject({ ...base$1, action: _enum(["open", "status", "import-files", "import-folder", "list-imports", "list-routes"]) }),
  strictObject({ ...base$1, action: literal("route-material"), materialId: uuidSchema, mode: routeModeSchema, timeoutMs: number().int().min(1).max(84e4) }),
  strictObject({ ...base$1, action: literal("route-batch"), ...parsingBatchInputSchema.shape }),
  strictObject({ ...base$1, action: _enum(["route-batch-status", "route-batch-cancel"]), workspaceId: uuidSchema, batchId: uuidSchema }),
  strictObject({ ...base$1, action: literal("migration.inspect") }),
  strictObject({
    ...base$1,
    action: literal("history.export"),
    workspaceId: uuidSchema,
    releaseId: uuidSchema,
    sourceDigest: string().regex(/^[a-f0-9]{64}$/u)
  }),
  strictObject({ ...base$1, action: literal("migration.cancel"), workspaceId: uuidSchema }),
  strictObject({
    ...base$1,
    action: literal("migration.run"),
    workspaceId: uuidSchema,
    clientToken: uuidSchema,
    sourceDigest: string().regex(/^[a-f0-9]{64}$/u),
    confirmed: literal(true)
  })
]);
const workspaceResponseSchema = discriminatedUnion("ok", [
  strictObject({
    ...base$1,
    ok: literal(true),
    workspace: workspaceSummarySchema.nullable(),
    cancelled: boolean(),
    imports: importViewSchema.optional(),
    routes: array(routeSummarySchema).max(1e4).optional(),
    route: routeSummarySchema.optional(),
    migrationView: migrationViewSchema.nullable().optional(),
    migrationReceipt: migrationReceiptSchema.optional(),
    historyExport: legacyExportReceiptSchema.optional(),
    parsingBatch: parsingBatchSnapshotSchema.optional()
  }),
  strictObject({ protocolVersion: literal(1), requestId: uuidSchema.nullable(), ok: literal(false), error: errorSchema, operationId: uuidSchema.optional() })
]);
function matchesWorkspaceResponse(input, response) {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  if (input.action === "route-batch" || input.action === "route-batch-status" || input.action === "route-batch-cancel") {
    const batch = response.parsingBatch;
    return response.workspace?.workspaceId === input.workspaceId && !response.cancelled && !response.route && !response.routes && !response.imports && response.migrationView === void 0 && !response.migrationReceipt && !response.historyExport && !!batch && batch.workspaceId === input.workspaceId && (input.action === "route-batch" ? batch.batchId === input.requestId && batch.items.length === input.materialIds.length && batch.items.every((item, index) => item.materialId === input.materialIds[index]) : batch.batchId === input.batchId);
  }
  if (response.parsingBatch) return false;
  if (input.action === "history.export") return response.workspace?.workspaceId === input.workspaceId && !response.imports && !response.route && !response.routes && response.migrationView === void 0 && !response.migrationReceipt && (response.cancelled ? !response.historyExport : !!response.historyExport && response.historyExport.sourceWorkspaceId === input.workspaceId && response.historyExport.releaseId === input.releaseId);
  if (response.historyExport) return false;
  if (input.action === "migration.inspect") return !!response.workspace && !response.cancelled && response.migrationView !== void 0 && !response.migrationReceipt && !response.route && !response.routes && !response.imports;
  if (input.action === "migration.run") return !!response.workspace && !response.route && !response.routes && !response.imports && !response.migrationView && (response.cancelled ? !response.migrationReceipt : !!response.migrationReceipt && response.migrationReceipt.sourceWorkspaceId === input.workspaceId && response.migrationReceipt.targetWorkspaceId === response.workspace.workspaceId);
  if (response.migrationView !== void 0 || response.migrationReceipt) return false;
  if (input.action === "route-material") return !!response.workspace && !response.cancelled && !response.routes && !response.imports && !!response.route && response.route.workspaceId === response.workspace.workspaceId && response.route.materialId === input.materialId && response.route.mode === input.mode;
  if (input.action === "list-routes") return !!response.workspace && !response.cancelled && !response.route && !response.imports && !!response.routes && response.routes.every((route) => route.workspaceId === response.workspace.workspaceId);
  return !response.route && !response.routes;
}
function workspaceFailure(requestId, code) {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: workspaceMessages[code] } };
}
const outstanding = /* @__PURE__ */ new Set();
const listeners = /* @__PURE__ */ new Set();
function noteWorkspaceRequestStarted(requestId) {
  if (outstanding.has(requestId)) return;
  outstanding.add(requestId);
  changed();
}
function noteWorkspaceRequestFinished(requestId) {
  if (!outstanding.delete(requestId)) return;
  changed();
}
function workspaceRequestsInFlight() {
  return outstanding.size;
}
function subscribeWorkspaceRequests(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function changed() {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
    }
  }
}
const trace$1 = (entry) => {
  try {
    (window.__wb02WorkspaceTrace ??= []).push(entry);
  } catch {
  }
};
function WorkspacePanel({ workspace, onWorkspaceChange: setWorkspace, onBusyChange, disabled }) {
  const [caseLabel, setCaseLabel] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState(true);
  const [error, setError] = reactExports.useState(null);
  const [notice, setNotice] = reactExports.useState("");
  const pending = reactExports.useRef(false);
  const errorRef = reactExports.useRef(null);
  const focusError = reactExports.useRef(false);
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => {
    if (error && focusError.current) errorRef.current?.focus();
  }, [error]);
  function accept(response, action) {
    if (response.ok) {
      setWorkspace(response.workspace);
      if (response.workspace) setCaseLabel((value) => value || response.workspace.caseLabel);
      setNotice(response.cancelled ? "已取消，未创建或切换工作区。" : "");
    } else {
      if (action !== "create") setWorkspace(null);
      focusError.current = action !== "status";
      setError(`${response.error.message}（${response.error.code}）`);
    }
  }
  reactExports.useEffect(() => {
    let live = true;
    const id = crypto.randomUUID();
    const entry = {
      requestId: id,
      action: "status",
      sentAt: Date.now(),
      settledAt: null,
      response: null,
      suppressed: false
    };
    trace$1(entry);
    void Promise.resolve().then(() => window.caseWorkspace.request({ protocolVersion: 1, requestId: id, action: "status" })).then((raw) => {
      if (!live) return;
      const response = workspaceResponseSchema.safeParse(raw);
      const accepted = response.success && response.data.requestId === id ? response.data : workspaceFailure(id, "INVALID_RESPONSE");
      entry.response = {
        ok: accepted.ok,
        code: accepted.ok ? null : accepted.error.code,
        workspaceId: accepted.ok ? accepted.workspace?.workspaceId ?? null : null,
        caseLabel: accepted.ok ? accepted.workspace?.caseLabel ?? null : null,
        cancelled: null
      };
      accept(accepted, "status");
    }).catch(() => {
      if (live) accept(workspaceFailure(id, "WORKSPACE_IO"), "status");
    }).finally(() => {
      entry.settledAt = Date.now();
      if (live) setBusy(false);
    });
    return () => {
      live = false;
    };
  }, []);
  async function run(action) {
    const id = crypto.randomUUID();
    if (pending.current || disabled) {
      trace$1({
        requestId: id,
        action,
        sentAt: Date.now(),
        settledAt: Date.now(),
        response: null,
        suppressed: true
      });
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice("");
    noteWorkspaceRequestStarted(id);
    const entry = {
      requestId: id,
      action,
      sentAt: Date.now(),
      settledAt: null,
      response: null,
      suppressed: false
    };
    trace$1(entry);
    try {
      const raw = await window.caseWorkspace.request(action === "create" ? { protocolVersion: 1, requestId: id, action, caseLabel: caseLabel.trim() } : { protocolVersion: 1, requestId: id, action });
      const response = workspaceResponseSchema.safeParse(raw);
      const accepted = response.success && response.data.requestId === id ? response.data : workspaceFailure(id, "INVALID_RESPONSE");
      entry.response = raw && typeof raw === "object" ? {
        ok: accepted.ok,
        code: accepted.ok ? null : accepted.error.code,
        workspaceId: accepted.ok ? accepted.workspace?.workspaceId ?? null : null,
        caseLabel: accepted.ok ? accepted.workspace?.caseLabel ?? null : null,
        cancelled: accepted.ok ? accepted.cancelled : null
      } : null;
      accept(accepted, action);
    } catch {
      accept(workspaceFailure(id, "WORKSPACE_IO"), action);
    } finally {
      entry.settledAt = Date.now();
      pending.current = false;
      noteWorkspaceRequestFinished(id);
      setBusy(false);
    }
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "workspace-panel", "aria-label": "本地工作区", "data-workspace-state": busy ? "busy" : workspace ? "ready" : "empty", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "workspace-panel-heading", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { children: "本地工作区" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "task-badge", children: workspace ? "工作区已创建" : "尚未打开" })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "workspace-boundary", children: "内部材料分区保存；Agent 发布区独立创建，仅用于后续通过复核的脱敏成果。" }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("form", { onSubmit: (event) => {
      event.preventDefault();
      void run("create");
    }, className: "workspace-form", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { htmlFor: "case-label", children: [
        "案件代号",
        /* @__PURE__ */ jsxRuntimeExports.jsx("input", { id: "case-label", value: caseLabel, onChange: (event) => setCaseLabel(event.target.value), maxLength: 80, disabled: busy || disabled, placeholder: "建议使用不含身份信息的代号", autoComplete: "off" })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { className: "primary-button", type: "submit", "data-action": "create-workspace", disabled: busy || disabled || !caseLabel.trim(), children: "创建工作区" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { className: "secondary-button", type: "button", "data-action": "open-workspace", disabled: busy || disabled, onClick: () => void run("open"), children: "打开已有工作区" })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "workspace-help", children: "创建时选择发布父目录；打开时选择内部工作区的 UUID 文件夹。" }),
    workspace ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "workspace-summary", role: "status", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: workspace.caseLabel }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "内部区：6 个固定分区" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "发布状态：请在“发布给 Agent”查看" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
        "配置清单：第 ",
        workspace.revision,
        " 版"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("small", { children: [
        "工作区编号：",
        workspace.workspaceId
      ] })
    ] }) : null,
    busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", className: "workspace-help", children: "正在处理工作区操作；目录选择可在系统对话框中取消。" }) : null,
    notice ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", className: "workspace-help", children: notice }) : null,
    error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { ref: errorRef, role: "alert", tabIndex: -1, className: "workspace-error", "data-workspace-error": true, children: error }) : null
  ] });
}
const savedIntentSchema = strictObject({ workspaceId: uuid(), sourceDigest: string().regex(/^[a-f0-9]{64}$/u), clientToken: uuid() });
const intentKey = "case-redactor:migration-intent:v1";
function MigrationPanel({ workspace, onWorkspaceChange, onBusyChange, disabled }) {
  const [view, setView] = reactExports.useState(null), [receipt, setReceipt] = reactExports.useState(null);
  const [confirmed, setConfirmed] = reactExports.useState(false), [busy, setBusy] = reactExports.useState(false), [message, setMessage] = reactExports.useState(""), [error, setError] = reactExports.useState("");
  const [selectedRelease, setSelectedRelease] = reactExports.useState("");
  const pending = reactExports.useRef(false), active = reactExports.useRef(workspace?.workspaceId);
  active.current = workspace?.workspaceId;
  const intent = reactExports.useRef(null);
  reactExports.useEffect(() => {
    setView(null);
    setSelectedRelease("");
    setConfirmed(false);
    setError("");
    setMessage("");
    setReceipt((previous) => previous?.targetWorkspaceId === workspace?.workspaceId ? previous : null);
    try {
      const parsed = savedIntentSchema.safeParse(JSON.parse(localStorage.getItem(intentKey) ?? "null"));
      intent.current = parsed.success && parsed.data.workspaceId === workspace?.workspaceId ? parsed.data : null;
    } catch {
      intent.current = null;
    }
  }, [workspace?.workspaceId]);
  async function request(input) {
    noteWorkspaceRequestStarted(input.requestId);
    try {
      const result = workspaceResponseSchema.parse(await window.caseWorkspace.request(input));
      if (!matchesWorkspaceResponse(input, result)) throw Error("响应与迁移请求不一致（INVALID_RESPONSE）");
      if (!result.ok) throw Error(`${result.error.message}（${result.error.code}）${result.operationId ? ` 操作编号：${result.operationId}` : ""}`);
      return result;
    } finally {
      noteWorkspaceRequestFinished(input.requestId);
    }
  }
  async function run(migrate) {
    const id = workspace?.workspaceId;
    if (!id || pending.current || disabled) return;
    if (migrate && (!confirmed || !view)) return;
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setMessage("");
    try {
      let input = { protocolVersion: 1, requestId: crypto.randomUUID(), action: "migration.inspect" };
      if (migrate && view) {
        if (!intent.current || intent.current.sourceDigest !== view.sourceDigest) {
          intent.current = { workspaceId: id, sourceDigest: view.sourceDigest, clientToken: crypto.randomUUID() };
          localStorage.setItem(intentKey, JSON.stringify(intent.current));
        }
        input = { protocolVersion: 1, requestId: crypto.randomUUID(), action: "migration.run", ...intent.current, confirmed: true };
      }
      const response = await request(input);
      if (active.current !== id) return;
      if (response.cancelled) {
        setMessage("已取消选择或口令输入；原工作区保留。");
        return;
      }
      if (migrate && response.migrationReceipt) {
        setReceipt(response.migrationReceipt);
        onWorkspaceChange(response.workspace);
        intent.current = null;
        localStorage.removeItem(intentKey);
      } else {
        setView(response.migrationView ?? null);
        setSelectedRelease(response.migrationView?.legacyPublications?.[0]?.releaseId ?? "");
        setMessage(response.migrationView ? "已校验来源及历史摘要。" : "此工作区没有迁移历史。");
      }
    } catch (cause) {
      if (active.current === id) setError(cause instanceof Error ? cause.message : "迁移操作未完成。");
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }
  async function exportHistory() {
    const id = workspace?.workspaceId;
    if (!id || !view || !selectedRelease || pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setMessage("");
    try {
      const response = await request({
        protocolVersion: 1,
        requestId: crypto.randomUUID(),
        action: "history.export",
        workspaceId: id,
        sourceDigest: view.sourceDigest,
        releaseId: selectedRelease
      });
      if (active.current !== id) return;
      setMessage(response.cancelled ? "已取消历史发布导出。" : `已校验并导出原身份历史发布 ${response.historyExport.releaseId}，共 ${response.historyExport.files} 个文件。`);
    } catch (cause) {
      if (active.current === id) setError(cause instanceof Error ? cause.message : "历史发布导出未完成。");
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }
  async function cancel() {
    if (!workspace) return;
    try {
      await request({ protocolVersion: 1, requestId: crypto.randomUUID(), action: "migration.cancel", workspaceId: workspace.workspaceId });
      setMessage("已请求停止，正在确认已完成的阶段。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "停止请求未完成。");
    }
  }
  if (!workspace) return null;
  const legacy = workspace.storageFormat === "legacy-v1";
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "workspace-panel migration-panel", "aria-label": "格式与迁移历史", "data-storage-format": workspace.storageFormat ?? "unknown", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { children: legacy ? "旧格式工作区 · 只读" : "新版工作区 · 迁移历史" }),
    legacy ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "旧格式原件保留。校验后可明确创建新副本，再继续处理案件。" }) : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "业务使用新版存储。迁移历史保留原工作区身份，供单独核对。" }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: disabled || busy, onClick: () => void run(false), children: legacy ? "校验旧工作区与历史" : "查看已验证迁移历史" }),
    view ? /* @__PURE__ */ jsxRuntimeExports.jsxs("dl", { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "原工作区编号" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: view.sourceWorkspaceId }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "来源摘要" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: view.sourceDigest }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "原材料 / 历史文件" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("dd", { children: [
        view.originals,
        " / ",
        view.historyFiles
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "决定 / 批量 / 人工留痕" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("dd", { children: [
        view.decisions,
        " / ",
        view.batches,
        " / ",
        view.manualActs
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "历史发布 / 签署" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("dd", { children: [
        view.publications,
        " / ",
        view.signatures,
        "（原身份、旧格式）"
      ] })
    ] }) : null,
    view?.legacyState ? /* @__PURE__ */ jsxRuntimeExports.jsxs("dl", { "aria-label": "旧格式已验证状态", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "扫描 / 实体整理 / 区域渲染 / 预览确认" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: [
        view.legacyState.hasScan,
        view.legacyState.hasResolution,
        view.legacyState.hasRegion,
        view.legacyState.hasPreviewConfirmation
      ].map((value) => value ? "有记录" : "无记录").join(" / ") }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "原策略" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: view.legacyState.policy ? view.legacyState.policy.enabled.map((id) => sensitiveCategoryCatalog.categories.find((row) => row.id === id).label).join("、") : "未设置" })
    ] }) : null,
    legacy && view?.legacyPublications?.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "原身份历史发布",
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "select",
          {
            "aria-label": "原身份历史发布",
            value: selectedRelease,
            disabled: busy,
            onChange: (event) => setSelectedRelease(event.target.value),
            children: view.legacyPublications.map((row) => /* @__PURE__ */ jsxRuntimeExports.jsxs("option", { value: row.releaseId, children: [
              row.releaseId,
              " · ",
              row.entryCount,
              " 个清单文件"
            ] }, row.releaseId))
          }
        )
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: busy || disabled || !selectedRelease, onClick: () => void exportHistory(), children: "导出已验证历史发布" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "导出保留原身份和旧格式。新副本仍需重新复核和签署。" })
    ] }) : null,
    view?.signatureHistory.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "查看原身份签署记录" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
        "格式 release-signature-v1；来源工作区 ",
        view.sourceWorkspaceId,
        "。这些记录不会确认新副本。"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("table", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("thead", { children: /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "历史发布" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "复核人标识" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "签署时间" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "记录摘要" })
        ] }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("tbody", { children: view.signatureHistory.map((row) => /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: row.releaseId }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: row.reviewer }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: row.signedAt }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: row.recordDigest })
        ] }, row.releaseId)) })
      ] }),
      view.signatureHistoryTruncated ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "此处显示最近 50 条，完整历史按原字节保留。" }) : null
    ] }) : null,
    view?.pendingOperations?.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { open: true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "已保留的迁移操作" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: view.pendingOperations.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { children: [
        "操作编号 ",
        item.operationId,
        "；副本 ",
        item.targetWorkspaceId,
        "；",
        item.state === "registered" ? "已验证登记" : "待确认，不能继续处理"
      ] }, item.operationId)) })
    ] }) : null,
    legacy ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "迁移将选择新的发布位置。已有加密映射时，需要原口令，并设置、再次确认新副本口令；口令只在本机密码窗口输入。" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("input", { type: "checkbox", checked: confirmed, disabled: busy, onChange: (event) => setConfirmed(event.target.checked) }),
        "我确认创建新身份副本，并在副本中重新扫描、复核、确认预览、发布和签署。"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: disabled || busy || !view || !confirmed, onClick: () => void run(true), children: "选择目标并创建迁移副本" }),
      error ? /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: busy || disabled || !confirmed, onClick: () => {
        intent.current = null;
        localStorage.removeItem(intentKey);
        setView(null);
        setMessage("原迁移操作与副本保留。请重新校验来源，并为新的迁移选择另一个空发布位置。");
      }, children: "保留原操作，另起迁移" }) : null,
      busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", onClick: () => void cancel(), children: "停止迁移" }) : null
    ] }) : null,
    receipt ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { role: "status", children: [
      "迁移副本已登记。操作编号 ",
      receipt.operationId,
      "；请重新扫描和复核，历史签署仅供查阅。"
    ] }) : null,
    message ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: message }) : null,
    error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", children: error }) : null
  ] });
}
const empty = { documents: [], lastBatch: null };
function size(bytes) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}
const trace = (entry) => {
  try {
    (window.__wb02ImportTrace ??= []).push(entry);
  } catch {
  }
};
function ImportPanel({ workspace, onWorkspaceChange, onBusyChange, disabled, hidden }) {
  const [view, setView] = reactExports.useState(empty);
  const [busy, setBusy] = reactExports.useState(false);
  const [verified, setVerified] = reactExports.useState(false);
  const [error, setError] = reactExports.useState(null);
  const [notice, setNotice] = reactExports.useState("");
  const pending = reactExports.useRef(false);
  const errorRef = reactExports.useRef(null);
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  reactExports.useEffect(() => {
    if (error && !hidden) errorRef.current?.focus();
  }, [error, hidden]);
  async function request(action, live = () => true) {
    const id = crypto.randomUUID();
    if (!workspace || pending.current) {
      trace({
        requestId: id,
        action,
        sentAt: Date.now(),
        settledAt: Date.now(),
        response: null,
        suppressed: true
      });
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice("");
    noteWorkspaceRequestStarted(id);
    const entry = {
      requestId: id,
      action,
      sentAt: Date.now(),
      settledAt: null,
      response: null,
      suppressed: false
    };
    trace(entry);
    try {
      const raw = await window.caseWorkspace.request({ protocolVersion: 1, requestId: id, action });
      const parsed = workspaceResponseSchema.safeParse(raw);
      const response = parsed.success && parsed.data.requestId === id ? parsed.data : workspaceFailure(id, "INVALID_RESPONSE");
      entry.response = { ok: response.ok, code: response.ok ? null : response.error.code };
      if (!live()) return;
      if (response.ok && response.imports) {
        setView(response.imports);
        setVerified(true);
        setNotice(response.cancelled ? "已取消选择，材料记录未改变。" : action === "list-imports" ? "" : "本批结果已保存，原件保持不变。");
      } else if (!response.ok) {
        setError(`${response.error.message}（${response.error.code}）`);
        if (response.error.code === "BUSY") setVerified(false);
        else if (action === "list-imports" || response.error.code === "IMPORT_INTEGRITY" || response.error.code.startsWith("WORKSPACE_")) {
          setView(empty);
          onWorkspaceChange(null);
        }
      } else {
        setError("材料记录响应不完整，请重新打开工作区。");
        setView(empty);
        onWorkspaceChange(null);
      }
    } catch {
      entry.response = { ok: false, code: "WORKSPACE_IO" };
      if (live()) {
        setError("本地导入连接中断，请重新打开工作区核对结果。");
        setView(empty);
        onWorkspaceChange(null);
      }
    } finally {
      entry.settledAt = Date.now();
      pending.current = false;
      noteWorkspaceRequestFinished(id);
      if (live()) setBusy(false);
    }
  }
  reactExports.useEffect(() => {
    let live = true;
    setView(empty);
    setVerified(false);
    setNotice("");
    if (workspace) {
      setError(null);
      void request("list-imports", () => live);
    } else setBusy(false);
    return () => {
      live = false;
    };
  }, [workspace]);
  const locked = disabled || busy || !workspace || !verified;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "section",
    {
      hidden,
      className: "import-card materials-panel",
      "aria-labelledby": "import-title",
      "data-stage": hidden ? void 0 : "import",
      "data-import-state": busy ? "busy" : workspace ? "ready" : "empty",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "步骤 01" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "import-title", children: "导入案件材料" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "创建只读工作副本并记录来源校验值，原件保持不变。材料仅保存在本机内部区。" })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "material-actions", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { className: "primary-button", type: "button", "data-action": "select-files", disabled: locked, onClick: () => void request("import-files"), children: "选择文件" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { className: "secondary-button", type: "button", "data-action": "select-folder", disabled: locked, onClick: () => void request("import-folder"), children: "选择文件夹" }),
          workspace && error ? /* @__PURE__ */ jsxRuntimeExports.jsx("button", { className: "secondary-button", type: "button", "data-action": "refresh-imports", disabled: disabled || busy, onClick: () => void request("list-imports"), children: "重新校验材料" }) : null,
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { id: hidden ? void 0 : "stage-prerequisite", children: workspace ? "支持 PDF、DOCX、TXT、HTML" : "请先创建或打开工作区" })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "workspace-help", children: [
          "单文件最多 ",
          size(importLimits.fileBytes),
          "，每批最多 ",
          importLimits.batchFiles,
          " 份、",
          size(importLimits.batchBytes),
          "；案件累计最多 ",
          importLimits.workspaceFiles,
          " 份、",
          size(importLimits.workspaceBytes),
          "。超限时请缩小批次或拆分案件；链接及异常路径会被拒绝。"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "workspace-help", children: "识别与归并当前最多支持 64 份材料，超过时请拆分案件。扫描件 OCR 仍仅限合成测试材料，页数、输出及解压保护限额继续适用。" }),
        busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", className: "workspace-help", children: "正在选择或校验材料，请稍候；选择窗口可以取消。" }) : null,
        notice ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", className: "workspace-help", "data-import-notice": true, children: notice }) : null,
        error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { ref: errorRef, tabIndex: -1, role: "alert", className: "workspace-error", "data-import-error": true, children: error }) : null,
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "material-summary", role: "status", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("strong", { "data-material-count": true, children: [
            "已导入 ",
            view.documents.length,
            " 份"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
            "累计 ",
            size(view.documents.reduce((total, document2) => total + document2.bytes, 0)),
            " / ",
            size(importLimits.workspaceBytes)
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: view.lastBatch ? `最近一批：成功 ${view.lastBatch.accepted} 份，未导入 ${view.lastBatch.rejected.length} 项` : "尚未读取案件文件" })
        ] }),
        view.lastBatch?.rejected.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "import-rejections", open: true, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "查看未导入原因" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: view.lastBatch.rejected.map((item, index) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: item.name }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: importMessages[item.code] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: item.code })
          ] }, index)) })
        ] }) : null,
        view.documents.length ? /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { className: "material-list", "aria-label": "已导入材料", children: view.documents.map((doc) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { "data-material-id": doc.materialId, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: doc.name }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              size(doc.bytes),
              " · 只读副本"
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "来源校验值 SHA-256" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("code", { children: doc.sha256 }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("small", { children: [
              "材料编号：",
              doc.materialId
            ] })
          ] })
        ] }, doc.materialId)) }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "material-empty", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "将材料放入安全工作区" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "导入后可查看文件清单和来源校验值，并在下一步运行解析与识别。" })
        ] })
      ]
    }
  );
}
const terminal = (batch) => !["running", "cancelling"].includes(batch.state);
class ParsingBatchMonitor {
  constructor(workspaceId, request, intervalMs = 500) {
    this.state = { batch: null, busy: false, error: "" };
    this.listeners = /* @__PURE__ */ new Set();
    this.batchId = null;
    this.generation = 0;
    this.timer = null;
    this.statusPending = null;
    this.cancelling = false;
    this.getSnapshot = () => this.state;
    this.subscribe = (listener) => {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    };
    this.workspaceId = workspaceId;
    this.request = request;
    this.intervalMs = intervalMs;
  }
  change(update) {
    this.state = { ...this.state, ...update };
    for (const listener of this.listeners) listener();
  }
  current(batchId, generation) {
    return this.batchId === batchId && this.generation === generation;
  }
  async send(input) {
    try {
      const parsed = workspaceResponseSchema.safeParse(await this.request(input));
      return parsed.success && matchesWorkspaceResponse(input, parsed.data) ? parsed.data : workspaceFailure(input.requestId, "INVALID_RESPONSE");
    } catch {
      return workspaceFailure(input.requestId, "WORKSPACE_IO");
    }
  }
  message(response) {
    return `${workspaceMessages[response.error.code]}（${response.error.code}）`;
  }
  finish(batchId, generation, update) {
    if (!this.current(batchId, generation) || !this.state.busy) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    noteWorkspaceRequestFinished(batchId);
    this.change({ ...update, busy: false });
  }
  accept(batch, batchId, generation) {
    if (!this.current(batchId, generation) || !this.state.busy || batch.batchId !== batchId || batch.workspaceId !== this.workspaceId) return;
    if (this.state.batch && terminal(this.state.batch)) return;
    if (this.cancelling && batch.state === "running") batch = { ...batch, state: "cancelling" };
    if (terminal(batch)) {
      this.finish(batchId, generation, { batch, error: "" });
      return;
    }
    this.change({ batch, busy: true, error: "" });
  }
  schedule(batchId, generation) {
    if (!this.current(batchId, generation) || !this.state.busy || this.state.error || this.timer) return;
    const timer = setTimeout(() => {
      if (this.timer === timer) this.timer = null;
      if (this.current(batchId, generation)) void this.refresh();
    }, this.intervalMs);
    this.timer = timer;
  }
  async start(materialIds, mode) {
    if (this.state.busy || !materialIds.length) return;
    const batchId = crypto.randomUUID();
    const generation = ++this.generation;
    this.batchId = batchId;
    this.statusPending = null;
    this.cancelling = false;
    noteWorkspaceRequestStarted(batchId);
    this.change({ batch: null, busy: true, error: "" });
    const response = await this.send({
      protocolVersion: 1,
      requestId: batchId,
      action: "route-batch",
      workspaceId: this.workspaceId,
      materialIds,
      mode,
      timeoutMs: 84e4
    });
    if (!this.current(batchId, generation) || !this.state.busy) return;
    if (response.ok && response.parsingBatch) {
      this.accept(response.parsingBatch, batchId, generation);
      this.schedule(batchId, generation);
      return;
    }
    const failure2 = !response.ok ? response : workspaceFailure(batchId, "INVALID_RESPONSE");
    if (["WORKSPACE_IO", "INVALID_RESPONSE", "TRANSPORT_ERROR"].includes(failure2.error.code)) {
      this.change({ error: this.message(failure2) });
      if (this.current(batchId, generation)) await this.refresh();
      return;
    }
    this.finish(batchId, generation, { error: this.message(failure2) });
  }
  refresh() {
    if (!this.batchId || !this.state.busy) return Promise.resolve();
    const batchId = this.batchId;
    const generation = this.generation;
    if (this.statusPending?.generation === generation) return this.statusPending.promise;
    const promise = (async () => {
      const response = await this.send({ protocolVersion: 1, requestId: crypto.randomUUID(), action: "route-batch-status", workspaceId: this.workspaceId, batchId });
      if (!this.current(batchId, generation) || !this.state.busy) return;
      if (response.ok && response.parsingBatch) this.accept(response.parsingBatch, batchId, generation);
      else this.change({ error: this.message(!response.ok ? response : workspaceFailure(null, "INVALID_RESPONSE")) });
    })().finally(() => {
      if (!this.current(batchId, generation) || this.statusPending?.promise !== promise) return;
      this.statusPending = null;
      this.schedule(batchId, generation);
    });
    this.statusPending = { generation, promise };
    return promise;
  }
  async cancel() {
    if (!this.batchId || !this.state.busy) return;
    const batchId = this.batchId;
    const generation = this.generation;
    this.cancelling = true;
    if (this.state.batch) this.change({ batch: { ...this.state.batch, state: "cancelling" } });
    const response = await this.send({ protocolVersion: 1, requestId: crypto.randomUUID(), action: "route-batch-cancel", workspaceId: this.workspaceId, batchId });
    if (!this.current(batchId, generation) || !this.state.busy) return;
    if (response.ok && response.parsingBatch) {
      this.accept(response.parsingBatch, batchId, generation);
      this.schedule(batchId, generation);
    } else this.change({ error: this.message(!response.ok ? response : workspaceFailure(null, "INVALID_RESPONSE")) });
  }
}
const monitors = /* @__PURE__ */ new Map();
function parsingMonitor(workspaceId) {
  let monitor = monitors.get(workspaceId);
  if (!monitor) {
    monitor = new ParsingBatchMonitor(workspaceId, (input) => window.caseWorkspace.request(input));
    monitors.set(workspaceId, monitor);
  }
  return monitor;
}
const modeLabels = { auto: "自动重试", "force-markitdown": "强制 MarkItDown", "force-mineru": "强制 MinerU" };
const statusLabels = { succeeded: "解析完成", failed: "解析失败", cancelled: "已取消" };
const engineLabels = { markitdown: "MarkItDown", mineru: "MinerU" };
const verdictLabels = {
  recovered: "OCR 取回文本层缺失的正文",
  "ocr-thin": "OCR 文本量明显少于文本层，需核对是否漏字",
  "ocr-empty": "OCR 未取回文字而文本层有文字，必须复核",
  "both-empty": "两侧都没有文字",
  consistent: "两侧文本量一致"
};
const confidenceReasonLabels = {
  LOGPROBS_UNAVAILABLE: "模型未返回对数概率",
  MODEL_GENERATE_UNAVAILABLE: "固定模型没有可用的生成接口",
  SCORED_OUTPUT_UNAVAILABLE: "固定运行时缺少置信度结构",
  SCORED_PATCH_FAILED: "置信度接口未能启用"
};
const percent = (permille) => `${(permille / 10).toFixed(1)}%`;
const probability = (milli) => milli === null ? "不可用" : `${(Math.exp(milli / 1e3) * 100).toFixed(1)}%`;
function QualityDetails({ route }) {
  const quality = route.quality;
  if (!quality) return null;
  const { confidence } = quality;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "route-quality", "aria-label": "OCR 质量报告", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
      "空白率：",
      percent(quality.blankRatePermille),
      "（",
      quality.blankPages.length ? `第 ${quality.blankPages.join("、")} 页` : "无空白页",
      "） · 乱码率：",
      percent(quality.garbledRatePermille),
      " · 总字数：",
      quality.totalChars,
      "（异常字符 ",
      quality.totalBadChars,
      "）"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: confidence.available ? `识别置信度：平均 token 概率 ${probability(confidence.meanLogprobMilli)} · 最不确定 token 概率 ${probability(confidence.minLogprobMilli)} · 困惑度 ${((confidence.perplexityMilli ?? 0) / 1e3).toFixed(2)} · 已评分块 ${confidence.scoredBlocks}/${confidence.totalBlocks}` : `识别置信度不可用：${confidenceReasonLabels[confidence.reason] ?? confidence.reason}` }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: quality.lowConfidencePages.length ? `低置信度页（需要重点复核）：第 ${quality.lowConfidencePages.join("、")} 页` : "低置信度页：无" }),
    quality.sampleComparison ? /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { "aria-label": "抽样对照", children: quality.sampleComparison.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { children: [
      "第 ",
      item.page,
      " 页 · 文本层 ",
      item.sample.chars,
      " 字（异常 ",
      item.sample.badChars,
      "、图像占比 ",
      percent(item.sample.imageCoveragePermille),
      "） · OCR ",
      item.ocr.chars,
      " 字（异常 ",
      item.ocr.badChars,
      "） · ",
      verdictLabels[item.verdict]
    ] }, item.page)) }) : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "抽样对照：强制模式没有抽样基线" }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "质量指标只描述识别结果，不能替代律师复核；置信度受限时不会给出替代分数。" })
  ] });
}
function RouteDetails({ route }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "route-details", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
      statusLabels[route.status],
      " · ",
      modeLabels[route.mode],
      " · 最终引擎：",
      route.finalEngine ? engineLabels[route.finalEngine] : "未完成"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
      "完成时间：",
      route.completedAt,
      " · 总耗时：",
      route.durationMs,
      " 毫秒"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
      "抽样页：",
      route.sample ? route.sample.samplePages.join("、") : "未抽样",
      "；原因：",
      route.sample ? route.sample.reasons.join("、") || "抽样文字质量通过" : "指定引擎或尚未完成抽样"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("ol", { "aria-label": "尝试顺序", children: route.attempts.map((attempt) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { children: [
      engineLabels[attempt.engine],
      " ",
      attempt.engineVersion,
      " · ",
      attempt.durationMs,
      " 毫秒 · ",
      attempt.status === "succeeded" ? "完成" : attempt.status === "quality-rejected" ? "文字质量未通过" : "失败",
      attempt.errorCode ? ` · ${workspaceMessages[attempt.errorCode]}（${attempt.errorCode}）` : "",
      attempt.reasons ? ` · ${attempt.reasons.join("、")}` : ""
    ] }, attempt.engine)) }),
    /* @__PURE__ */ jsxRuntimeExports.jsx(QualityDetails, { route }),
    route.errorCode ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "workspace-error", children: [
      workspaceMessages[route.errorCode],
      "（",
      route.errorCode,
      "）"
    ] }) : null
  ] });
}
const recognitionCache = /* @__PURE__ */ new Map();
const singleRetryBatchOverrides = /* @__PURE__ */ new Map();
const idleBatch = { batch: null, busy: false, error: "" };
const noSubscribe = () => () => {
};
const idleSnapshot = () => idleBatch;
const batchItemLabels = { queued: "排队中", running: "正在解析", succeeded: "解析完成", failed: "解析失败", cancelled: "已取消" };
function mergeRoutes(existing, incoming) {
  return [...new Map([...existing, ...incoming].map((route) => [route.routeJobId, route])).values()].sort(compareRouteSummaries);
}
function RecognitionPanel({ workspace, disabled, onBusyChange }) {
  const [documents, setDocuments] = reactExports.useState([]);
  const [routes, setRoutes] = reactExports.useState([]);
  const [busy, setBusy] = reactExports.useState(false);
  const [ready, setReady] = reactExports.useState(false);
  const [error, setError] = reactExports.useState("");
  const [materialError, setMaterialError] = reactExports.useState(null);
  const [focus, setFocus] = reactExports.useState(null);
  const lifecycle = reactExports.useRef({ live: false });
  const pending = reactExports.useRef(false);
  const statusElements = reactExports.useRef(/* @__PURE__ */ new Map());
  const monitor = reactExports.useMemo(() => workspace ? parsingMonitor(workspace.workspaceId) : null, [workspace?.workspaceId]);
  const batchState = reactExports.useSyncExternalStore(monitor?.subscribe ?? noSubscribe, monitor?.getSnapshot ?? idleSnapshot, idleSnapshot);
  const batch = batchState.batch;
  const working = busy || batchState.busy;
  reactExports.useEffect(() => {
    onBusyChange(working);
  }, [working, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  reactExports.useEffect(() => {
    if (focus) statusElements.current.get(focus.id)?.focus();
  }, [focus]);
  reactExports.useEffect(() => {
    if (!batch || batch.workspaceId !== workspace?.workspaceId) return;
    const completed = batch.items.flatMap((item) => item.route ? [item.route] : []);
    setRoutes((previous) => mergeRoutes(previous, completed));
  }, [batch, workspace?.workspaceId]);
  reactExports.useEffect(() => {
    if (workspace && ready) recognitionCache.set(workspace.workspaceId, { documents, routes });
  }, [workspace?.workspaceId, ready, documents, routes]);
  async function request(input) {
    try {
      const parsed = workspaceResponseSchema.safeParse(await window.caseWorkspace.request(input));
      if (!parsed.success || !matchesWorkspaceResponse(input, parsed.data) || parsed.data.ok && parsed.data.workspace?.workspaceId !== workspace?.workspaceId)
        return workspaceFailure(input.requestId, "INVALID_RESPONSE");
      return parsed.data;
    } catch {
      return workspaceFailure(input.requestId, "TRANSPORT_ERROR");
    }
  }
  reactExports.useEffect(() => {
    const token = { live: true };
    lifecycle.current = token;
    pending.current = false;
    setDocuments([]);
    setRoutes([]);
    setReady(false);
    setError("");
    setMaterialError(null);
    setBusy(false);
    if (workspace) {
      const cached = recognitionCache.get(workspace.workspaceId);
      if (monitor?.getSnapshot().busy && cached) {
        setDocuments(cached.documents);
        setRoutes(mergeRoutes(cached.routes, monitor.getSnapshot().batch?.items.flatMap((item) => item.route ? [item.route] : []) ?? []));
        setReady(true);
      } else {
        pending.current = true;
        setBusy(true);
        void (async () => {
          const imports = await request({ protocolVersion: 1, requestId: crypto.randomUUID(), action: "list-imports" });
          if (!token.live) return;
          if (!imports.ok || !imports.imports) {
            setError(!imports.ok ? `${imports.error.message}（${imports.error.code}）` : workspaceMessages.INVALID_RESPONSE);
            return;
          }
          const listed = await request({ protocolVersion: 1, requestId: crypto.randomUUID(), action: "list-routes" });
          if (!token.live) return;
          if (!listed.ok || !listed.routes) {
            setError(!listed.ok ? `${listed.error.message}（${listed.error.code}）` : workspaceMessages.INVALID_RESPONSE);
            return;
          }
          setDocuments(imports.imports.documents);
          setRoutes(listed.routes);
          setReady(true);
        })().finally(() => {
          if (token.live) {
            pending.current = false;
            setBusy(false);
          }
        });
      }
    }
    return () => {
      token.live = false;
    };
  }, [workspace?.workspaceId]);
  async function run(material2, mode) {
    if (!workspace || disabled || pending.current || batchState.busy || !ready || mode === "force-mineru" && material2.extension !== ".pdf") return;
    const token = lifecycle.current, id = crypto.randomUUID();
    pending.current = true;
    setBusy(true);
    setMaterialError(null);
    noteWorkspaceRequestStarted(id);
    try {
      const response = await request({ protocolVersion: 1, requestId: id, action: "route-material", materialId: material2.materialId, mode, timeoutMs: 84e4 });
      if (!token.live) return;
      if (response.ok && response.route) {
        const completedBatch = monitor?.getSnapshot().batch;
        if (completedBatch) singleRetryBatchOverrides.set(`${workspace.workspaceId}/${material2.materialId}`, completedBatch.batchId);
        setRoutes((previous) => mergeRoutes(previous, [response.route]));
      } else setMaterialError({ id: material2.materialId, message: !response.ok ? `${response.error.message}（${response.error.code}）` : workspaceMessages.INVALID_RESPONSE });
      setFocus({ id: material2.materialId });
    } finally {
      noteWorkspaceRequestFinished(id);
      if (token.live) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const latest = (id) => routes.find((route) => route.materialId === id);
  const pendingDocuments = documents.filter((material2) => latest(material2.materialId)?.status !== "succeeded");
  const currentBatchItem = (id) => singleRetryBatchOverrides.get(`${workspace?.workspaceId}/${id}`) === batch?.batchId ? void 0 : batch?.items.find((entry) => entry.materialId === id);
  const failedDocuments = documents.filter((material2) => ["failed", "cancelled"].includes(currentBatchItem(material2.materialId)?.state ?? latest(material2.materialId)?.status ?? ""));
  const startBatch = (selected) => {
    if (disabled || working || !ready || !selected.length) return;
    setMaterialError(null);
    void monitor?.start(selected.map((item) => item.materialId), "auto");
  };
  const completedCount = batch?.items.filter((item) => !["queued", "running"].includes(item.state)).length ?? 0;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "import-card recognition-panel", "data-stage": "recognize", "aria-labelledby": "recognition-title", "aria-busy": working, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "步骤 02" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "recognition-title", children: "批量解析案件材料" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "点击一次处理全部待解析材料。普通文档最多同时处理 2 份，扫描识别最多 1 份；完成的材料会保留。" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "workspace-help", children: "测试版：扫描件 OCR 目前仅支持受控合成 PDF；实际案件扫描件尚未开放。解析完成后，再选择下方的敏感信息类别。" })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "material-actions", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("button", { type: "button", className: "primary-button", "data-action": "parse-pending", disabled: disabled || working || !ready || !pendingDocuments.length, onClick: () => startBatch(pendingDocuments), children: [
        "解析全部待处理（",
        pendingDocuments.length,
        "）"
      ] }),
      failedDocuments.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("button", { type: "button", "data-action": "retry-failed", disabled: disabled || working || !ready, onClick: () => startBatch(failedDocuments), children: [
        "仅重试失败或取消（",
        failedDocuments.length,
        "）"
      ] }) : null,
      batchState.busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", "data-action": "cancel-batch", disabled: batch?.state === "cancelling" && !batchState.error, onClick: () => void monitor?.cancel(), children: "停止本批解析" }) : null,
      batchState.error && batchState.busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", "data-action": "refresh-batch", onClick: () => void monitor?.refresh(), children: "重新核对进度" }) : null
    ] }),
    batch ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { role: "status", "data-batch-status": true, children: [
      batch.state === "cancelling" ? "正在停止并回收运行中的任务，请稍候。" : batchState.busy ? "正在批量解析；切换页面后任务仍会继续。" : batch.state === "failed" ? "本批异常停止，请查看下方提示。" : batch.state === "cancelled" ? "本批已停止，已完成结果保留。" : "本批解析已结束，请查看每份结果。",
      " 已处理 ",
      completedCount,
      "/",
      batch.items.length,
      " 份"
    ] }) : null,
    batch?.errorCode ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { role: "alert", className: "workspace-error", children: [
      workspaceMessages[batch.errorCode],
      "（",
      batch.errorCode,
      "）"
    ] }) : null,
    batchState.error ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { role: "alert", className: "workspace-error", children: [
      batchState.error,
      batchState.busy ? " 当前状态待核对，其他案件操作暂时锁定。" : ""
    ] }) : null,
    busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "正在本机读取或处理，请稍候。" }) : null,
    error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", className: "workspace-error", children: error }) : null,
    !workspace ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "请先创建或打开工作区。" }) : ready && !documents.length ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "请先导入材料。" }) : null,
    /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { className: "recognition-list", "aria-label": "待解析材料", children: documents.map((material2) => {
      const history = routes.filter((route) => route.materialId === material2.materialId);
      const current = history[0], item = currentBatchItem(material2.materialId);
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { "data-material-id": material2.materialId, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: material2.name }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
          material2.extension.slice(1).toUpperCase(),
          " · ",
          item ? batchItemLabels[item.state] : current ? statusLabels[current.status] : "等待解析",
          item?.state === "running" && item.percent !== void 0 ? ` · ${item.percent}%` : ""
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "material-actions", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", className: "secondary-button", disabled: disabled || working || !ready, onClick: () => void run(material2, "auto"), children: current?.status === "succeeded" ? "重新解析" : current ? "重试这份材料" : "解析这份材料" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { "data-advanced-parser": true, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "高级解析选项" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "material-actions", children: Object.keys(modeLabels).filter((mode) => mode !== "auto" && (mode !== "force-mineru" || material2.extension === ".pdf")).map((mode) => /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: disabled || working || !ready, onClick: () => void run(material2, mode), children: modeLabels[mode] }, mode)) })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-route-status": true, role: "status", tabIndex: -1, ref: (element) => {
          if (element) statusElements.current.set(material2.materialId, element);
          else statusElements.current.delete(material2.materialId);
        }, children: [
          materialError?.id === material2.materialId ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "workspace-error", children: materialError.message }) : null,
          item?.errorCode && !item.route ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "workspace-error", children: [
            workspaceMessages[item.errorCode],
            "（",
            item.errorCode,
            "）"
          ] }) : null,
          current ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
              statusLabels[current.status],
              current.errorCode ? `：${workspaceMessages[current.errorCode]}（${current.errorCode}）` : ""
            ] }),
            current.quality?.lowConfidencePages.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
              "需要重点核对：第 ",
              current.quality.lowConfidencePages.join("、"),
              " 页。"
            ] }) : null,
            /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { "data-latest-details": true, children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "查看解析详情与质量报告" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(RouteDetails, { route: current })
            ] })
          ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "尚未执行解析" })
        ] }),
        history.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { "data-route-history": true, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("summary", { children: [
            "解析历史（",
            history.length,
            " 次）"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "按完成时间从新到旧" }),
          history.map((route) => /* @__PURE__ */ jsxRuntimeExports.jsx("div", { children: /* @__PURE__ */ jsxRuntimeExports.jsx(RouteDetails, { route }) }, route.routeJobId))
        ] }) : null
      ] }, material2.materialId);
    }) })
  ] });
}
const sourceBindingSchema = strictObject({
  documentId: string().min(1).max(64),
  textLength: number().int().min(0).max(1e6),
  textSha256: string().regex(/^[a-f0-9]{64}$/)
});
const sourceBindingsSchema = array(sourceBindingSchema).min(1).max(64).refine((entries) => new Set(entries.map((e) => e.documentId)).size === entries.length);
const SENSITIVE_REVIEW_VERSION = "sensitive-review-v1";
const SENSITIVE_REVIEW_RISKS = ["pending-decision", "unverified", "verified"];
const SENSITIVE_REVIEW_PENDING_RISKS = SENSITIVE_REVIEW_RISKS.slice(0, 2);
const SENSITIVE_REVIEW_AXES = ["risk", "document", "category"];
const SENSITIVE_REVIEW_SELECTOR_KEYS = ["risks", "documentIds", "categoryIds"];
const SENSITIVE_REVIEW_MAX_ROWS = 2e4;
const SENSITIVE_REVIEW_MAX_SELECTOR_VALUES = 512;
const sensitiveReviewRiskSchema = _enum(SENSITIVE_REVIEW_RISKS);
const sensitiveReviewMessages = Object.freeze({
  SENSITIVE_REVIEW_INPUT_INVALID: "发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。",
  SENSITIVE_REVIEW_FILTER_INVALID: "筛选条件无效（轴名未知、取值非法或该轴没有选择任何值），未应用筛选。",
  SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN: "筛选条件指向本案不存在的材料或未扫描的类别，拒绝按空清单作答。"
});
const sensitiveReviewCodeSchema = _enum(Object.keys(sensitiveReviewMessages));
const mentionIdSchema$1 = string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const entityIdSchema = string().min(3).max(64).regex(/^[a-z_]+-\d{1,6}$/);
const tokenSchema$2 = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const rowIdSchema$2 = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const conflictIdSchema = string().min(2).max(32).regex(/^c\d+$/);
const sensitiveReviewRowSchema = strictObject({
  // `document#mention`: the mention id is already unique across the case (the
  // resolution receipt asserts it), and prefixing the document makes a row id
  // that stays unique even if a later layer indexes mentions differently.
  rowId: rowIdSchema$2,
  documentId: string().min(1).max(64),
  mentionId: mentionIdSchema$1,
  categoryId: sensitiveCategoryIdSchema,
  ruleId: string().min(3).max(64).regex(/^[a-z_]+:[a-z0-9-]+$/),
  variant: string().min(1).max(32),
  start: number().int().min(0).max(1e6),
  end: number().int().min(1).max(1e6),
  length: number().int().min(1).max(1e6),
  text: unicodeScalarTextSchema(1, 1e6),
  contextBefore: unicodeScalarTextSchema(0, 24),
  contextAfter: unicodeScalarTextSchema(0, 24),
  confidencePermille: number().int().min(1).max(1e3),
  evidence: sensitiveEvidenceSchema,
  verified: boolean(),
  // `null` on both or a value on both: a row with a token and no entity, or an
  // entity and no token, is a row the workbench could not render honestly.
  entityId: entityIdSchema.nullable(),
  suggestedToken: tokenSchema$2.nullable(),
  risk: sensitiveReviewRiskSchema,
  // Which open questions cover this row; empty rather than null so the renderer
  // never has to tell "no conflicts" apart from "not computed".
  conflictIds: array(conflictIdSchema).max(64)
}).superRefine((row, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (row.end - row.start !== row.length) invalid("Row positions disagree with its text");
  if (unicodeCodePointLength(row.text) !== row.length) invalid("Row positions disagree with its text");
  if (row.rowId !== `${row.documentId}#${row.mentionId}`) invalid("Row id disagrees with its document and mention");
  if (row.entityId === null !== (row.suggestedToken === null))
    invalid("An entity id and a token must be present or absent together");
  if (row.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === row.verified)
    invalid("variant name disagrees with verified");
  const derived = row.entityId === null ? "pending-decision" : row.verified ? "verified" : "unverified";
  if (row.risk !== derived) invalid("risk disagrees with the entity and evidence it was derived from");
  if (row.risk === "pending-decision" !== row.conflictIds.length > 0)
    invalid("only an occurrence inside an open conflict waits for a decision");
});
const tallyOfRows = number().int().min(1).max(SENSITIVE_REVIEW_MAX_ROWS);
const sensitiveReviewListSchema = strictObject({
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  resolved: boolean(),
  documents: sourceBindingsSchema,
  rows: array(sensitiveReviewRowSchema).max(SENSITIVE_REVIEW_MAX_ROWS),
  stats: strictObject({
    rowCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    documentCount: number().int().min(1).max(64),
    pendingCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    conflictRowCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    riskCounts: partialRecord(sensitiveReviewRiskSchema, tallyOfRows),
    byDocument: partialRecord(string().min(1).max(64), tallyOfRows),
    byCategory: partialRecord(sensitiveCategoryIdSchema, tallyOfRows)
  })
}).superRefine((list, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (list.stats.rowCount !== list.rows.length) invalid("Row count disagrees with the list");
  if (new Set(list.rows.map((row) => row.rowId)).size !== list.rows.length) invalid("Two rows share one id");
  if (new Set(list.rows.map((row) => row.mentionId)).size !== list.rows.length) invalid("Two rows share one mention");
  if (list.stats.pendingCount !== list.rows.filter((row) => row.risk !== "verified").length)
    invalid("Pending count disagrees with the list");
  if (list.stats.conflictRowCount !== list.rows.filter((row) => row.conflictIds.length > 0).length)
    invalid("Conflict row count disagrees with the list");
  if (list.stats.documentCount !== list.documents.length)
    invalid("Document count disagrees with the list");
  const agrees = (tally2, reported) => [.../* @__PURE__ */ new Set([...Object.keys(tally2), ...Object.keys(reported)])].every((key) => (tally2[key] ?? 0) === (reported[key] ?? 0));
  const count2 = (pick) => {
    const counted = {};
    for (const row of list.rows) counted[pick(row)] = (counted[pick(row)] ?? 0) + 1;
    return counted;
  };
  if (!agrees(count2((row) => row.risk), list.stats.riskCounts)) invalid("Risk counts disagree with the list");
  if (!agrees(count2((row) => row.documentId), list.stats.byDocument)) invalid("Per-document counts disagree with the list");
  if (!agrees(count2((row) => row.categoryId), list.stats.byCategory)) invalid("Per-category counts disagree with the list");
  const seen = /* @__PURE__ */ new Set();
  let previous = null;
  for (const row of list.rows) {
    if (row.documentId !== previous?.documentId && seen.has(row.documentId))
      invalid("A document is not contiguous in the list");
    if (previous !== null && previous.documentId === row.documentId && row.start <= previous.start)
      invalid("Rows are not in ascending document order");
    seen.add(row.documentId);
    previous = row;
  }
});
const sensitiveReviewSelectorSchema = strictObject({
  risks: array(sensitiveReviewRiskSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  documentIds: array(string().min(1).max(64)).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  categoryIds: array(sensitiveCategoryIdSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional()
}).superRefine((selector, ctx) => {
  for (const values of [selector.risks, selector.documentIds, selector.categoryIds])
    if (values !== void 0 && new Set(values).size !== values.length)
      ctx.addIssue({ code: "custom", message: "A selector axis lists one value twice" });
});
const sensitiveReviewViewSchema = strictObject({
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  selector: strictObject({
    risks: array(sensitiveReviewRiskSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
    documentIds: array(string().min(1).max(64)).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
    categoryIds: array(sensitiveCategoryIdSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional()
  }),
  unconstrained: boolean(),
  rows: array(sensitiveReviewRowSchema).max(SENSITIVE_REVIEW_MAX_ROWS),
  stats: strictObject({
    rowCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    matchedCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    visibleCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    hiddenCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingVisibleCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingHiddenCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pinnedBySelectorCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS)
  })
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const stats = view.stats;
  const pendingVisible = view.rows.filter((row) => row.risk !== "verified").length;
  const visibleNonPending = view.rows.filter((row) => row.risk === "verified").length;
  if (view.rows.length !== stats.visibleCount) invalid("Visible count disagrees with the list");
  if (stats.pendingVisibleCount !== stats.pendingCount) invalid("A pending item was hidden by the filter");
  if (stats.pendingHiddenCount !== 0) invalid("A pending item was hidden by the filter");
  if (pendingVisible !== stats.pendingVisibleCount) invalid("Pending visible count disagrees with the list");
  if (stats.matchedCount !== visibleNonPending + (stats.pendingCount - stats.pinnedBySelectorCount))
    invalid("Matched count disagrees with the list");
  if (stats.visibleCount !== stats.matchedCount + stats.pinnedBySelectorCount)
    invalid("Visible count is not the union of matches and pinned items");
  if (stats.hiddenCount !== stats.rowCount - stats.visibleCount) invalid("Hidden count disagrees with the list");
  if (stats.pinnedBySelectorCount > stats.pendingCount) invalid("More pinned rows than pending rows");
  if (view.unconstrained !== (Object.keys(view.selector).length === 0))
    invalid("unconstrained disagrees with the selector");
});
strictObject({
  schemaVersion: literal(1),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  risks: array(sensitiveReviewRiskSchema).min(1),
  pendingRisks: array(sensitiveReviewRiskSchema).min(1),
  axes: array(_enum(SENSITIVE_REVIEW_AXES)).min(1),
  selectorKeys: array(_enum(SENSITIVE_REVIEW_SELECTOR_KEYS)).min(1),
  maxRows: literal(SENSITIVE_REVIEW_MAX_ROWS),
  maxSelectorValues: literal(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES),
  codes: array(sensitiveReviewCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.risks, SENSITIVE_REVIEW_RISKS)) invalid("The pin disagrees about the risk levels");
  if (!same(contract.pendingRisks, SENSITIVE_REVIEW_PENDING_RISKS)) invalid("The pin disagrees about the pending levels");
  if (!same(contract.pendingRisks, contract.risks.slice(0, contract.pendingRisks.length)))
    invalid("The pending levels are not the prefix of the risk levels");
  if (!same(contract.axes, SENSITIVE_REVIEW_AXES)) invalid("The pin omits a filter axis");
  if (!same(contract.selectorKeys, SENSITIVE_REVIEW_SELECTOR_KEYS)) invalid("The pin omits a selector key");
  if (!same(contract.codes, sensitiveReviewCodeSchema.options)) invalid("The pin omits a refusal code");
});
({
  risks: [...SENSITIVE_REVIEW_RISKS],
  pendingRisks: [...SENSITIVE_REVIEW_PENDING_RISKS],
  axes: [...SENSITIVE_REVIEW_AXES],
  selectorKeys: [...SENSITIVE_REVIEW_SELECTOR_KEYS]
});
const SENSITIVE_DECISIONS_V1 = "sensitive-decisions-v1";
const SENSITIVE_DECISIONS_VERSION = "sensitive-decisions-v2";
const SENSITIVE_DECISION_KINDS = ["confirm", "keep", "edit", "revoke"];
const SENSITIVE_DECISION_SETTLING_KINDS = ["confirm", "keep", "edit"];
const SENSITIVE_DECISION_KEEP_KIND = "keep";
const SENSITIVE_DECISION_REVOKE_KIND = "revoke";
const SENSITIVE_DECISION_UNDECIDED = "undecided";
const SENSITIVE_DECISION_ROW_STATES = [
  ...SENSITIVE_DECISION_SETTLING_KINDS,
  SENSITIVE_DECISION_UNDECIDED
];
const SENSITIVE_DECISION_RECORD_KEYS = [
  "seq",
  "rowId",
  "kind",
  "actor",
  "at",
  "token",
  "revokes",
  "valueDigest",
  "previousDigest",
  "digest",
  "contextDigest"
];
SENSITIVE_DECISION_RECORD_KEYS.filter((key) => key !== "contextDigest");
const SENSITIVE_DECISION_JOURNAL_KEYS = [
  "decisionsVersion",
  "resolutionVersion",
  "saltFingerprint",
  "records",
  "legacyHeaderPresent",
  "legacyRecordCount"
];
const SENSITIVE_DECISION_V1_JOURNAL_KEYS = SENSITIVE_DECISION_JOURNAL_KEYS.filter((key) => key !== "legacyHeaderPresent" && key !== "legacyRecordCount");
const SENSITIVE_DECISION_MAX_RECORDS = 2e4;
const SENSITIVE_DECISION_MAX_ACTOR = 64;
const SENSITIVE_DECISION_MAX_SALT = 256;
const SENSITIVE_DECISION_MAX_DOCUMENTS = 64;
const sensitiveDecisionMessages = Object.freeze({
  SENSITIVE_DECISION_INPUT_INVALID: "The decision, its actor or its time is not usable",
  SENSITIVE_DECISION_KIND_INVALID: "The act is unknown, or carries a payload that does not belong to it",
  SENSITIVE_DECISION_ROW_UNKNOWN: "The decision names an occurrence this case does not have",
  SENSITIVE_DECISION_ROW_UNPLACED: "This occurrence has no suggested token, so there is nothing to confirm",
  SENSITIVE_DECISION_VALUE_MISMATCH: "The record names a value other than the one at that occurrence",
  SENSITIVE_DECISION_TOKEN_INVALID: "The replacement token is not a token",
  SENSITIVE_DECISION_TOKEN_CONFLICT: "One entity may not carry two tokens, nor two entities share one",
  SENSITIVE_DECISION_REVOKE_STALE: "A revoke may only withdraw the decision currently in force",
  SENSITIVE_DECISION_JOURNAL_TAMPERED: "The trail does not hold together, so nothing in it can be relied on"
});
const sensitiveDecisionCodeSchema = _enum(
  Object.keys(sensitiveDecisionMessages)
);
const sensitiveDecisionDigestSchema = string().regex(/^[a-f0-9]{64}$/);
const sensitiveDecisionActorSchema = string().min(1).max(SENSITIVE_DECISION_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
const sensitiveDecisionAtSchema = string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const sensitiveDecisionTokenSchema = string().min(3).max(40).regex(/^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/);
const sensitiveDecisionRowIdSchema = string().regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const decisionRecordBase = strictObject({
  seq: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS),
  rowId: sensitiveDecisionRowIdSchema,
  kind: _enum(SENSITIVE_DECISION_KINDS),
  actor: sensitiveDecisionActorSchema,
  at: sensitiveDecisionAtSchema,
  token: sensitiveDecisionTokenSchema.nullable(),
  revokes: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  valueDigest: sensitiveDecisionDigestSchema,
  previousDigest: sensitiveDecisionDigestSchema.nullable(),
  digest: sensitiveDecisionDigestSchema
});
const decisionPayloadProblem = (record2, ctx) => {
  if (record2.kind === "edit") {
    if (record2.token === null) ctx.addIssue({ code: "custom", message: "An edit must carry its replacement token" });
    if (record2.revokes !== null) ctx.addIssue({ code: "custom", message: "An edit withdraws nothing" });
  } else if (record2.kind === SENSITIVE_DECISION_REVOKE_KIND) {
    if (record2.revokes === null) ctx.addIssue({ code: "custom", message: "A revoke must name the record it withdraws" });
    else if (record2.revokes >= record2.seq) ctx.addIssue({ code: "custom", message: "A revoke can only withdraw an earlier record" });
    if (record2.token !== null) ctx.addIssue({ code: "custom", message: "A revoke carries no token" });
  } else if (record2.token !== null || record2.revokes !== null) {
    ctx.addIssue({ code: "custom", message: `${record2.kind} carries neither a token nor a withdrawal` });
  }
};
const sensitiveDecisionV1RecordSchema = decisionRecordBase.superRefine(decisionPayloadProblem);
const sensitiveDecisionV2RecordSchema = decisionRecordBase.safeExtend({
  contextDigest: sensitiveDecisionDigestSchema.nullable()
}).superRefine((record2, ctx) => {
  decisionPayloadProblem(record2, ctx);
  if (record2.kind === SENSITIVE_DECISION_REVOKE_KIND !== (record2.contextDigest === null))
    ctx.addIssue({ code: "custom", message: "Only a revoke has no context binding" });
});
const sensitiveDecisionRecordSchema = union([
  sensitiveDecisionV1RecordSchema,
  sensitiveDecisionV2RecordSchema
]);
function decisionJournalStructureProblem(journal) {
  if (typeof journal !== "object" || journal === null || Array.isArray(journal)) return "The journal is not a record";
  const entry = journal;
  const keys = entry.decisionsVersion === SENSITIVE_DECISIONS_V1 ? SENSITIVE_DECISION_V1_JOURNAL_KEYS : SENSITIVE_DECISION_JOURNAL_KEYS;
  if (keys.some((key) => !(key in entry)) || Object.keys(entry).length !== keys.length)
    return "The journal does not carry exactly its own keys";
  const records = entry.records;
  if (!Array.isArray(records)) return "The records are not a list";
  if (records.length > SENSITIVE_DECISION_MAX_RECORDS) return "The trail is longer than a case may hold";
  let previous = null;
  for (let index = 0; index < records.length; index += 1) {
    const record2 = records[index];
    if (typeof record2 !== "object" || record2 === null || Array.isArray(record2)) return `Record ${index + 1} is not a record`;
    const item = record2;
    if (item.seq !== index + 1) return `Record ${index + 1} is out of sequence`;
    if (item.previousDigest !== previous) return `Record ${index + 1} does not link to the one before it`;
    previous = item.digest;
  }
  return null;
}
const decisionJournalV1Schema = strictObject({
  decisionsVersion: literal(SENSITIVE_DECISIONS_V1),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  records: array(sensitiveDecisionV1RecordSchema).max(SENSITIVE_DECISION_MAX_RECORDS)
}).superRefine((journal, ctx) => {
  const problem = decisionJournalStructureProblem(journal);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});
const decisionJournalV2Schema = strictObject({
  decisionsVersion: literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  legacyHeaderPresent: boolean(),
  legacyRecordCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
  records: array(sensitiveDecisionRecordSchema).max(SENSITIVE_DECISION_MAX_RECORDS)
}).superRefine((journal, ctx) => {
  const problem = decisionJournalStructureProblem(journal);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
  if (!journal.legacyHeaderPresent && journal.legacyRecordCount !== 0 || journal.legacyRecordCount > journal.records.length)
    ctx.addIssue({ code: "custom", message: "Legacy generation count is invalid" });
  journal.records.forEach((record2, index) => {
    const legacy = index < journal.legacyRecordCount;
    if (!(legacy ? sensitiveDecisionV1RecordSchema : sensitiveDecisionV2RecordSchema).safeParse(record2).success)
      ctx.addIssue({ code: "custom", message: `Record ${index + 1} has the wrong generation shape` });
  });
});
union([decisionJournalV1Schema, decisionJournalV2Schema]);
const sensitiveDecisionEntrySchema = strictObject({
  rowId: sensitiveDecisionRowIdSchema,
  documentId: string().min(1).max(64),
  categoryId: string().min(1).max(32),
  risk: string().min(1).max(32),
  entityId: string().min(1).max(64).nullable(),
  placed: boolean(),
  state: _enum(SENSITIVE_DECISION_ROW_STATES),
  token: sensitiveDecisionTokenSchema.nullable(),
  seq: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  actor: sensitiveDecisionActorSchema.nullable(),
  at: sensitiveDecisionAtSchema.nullable(),
  revokedSeq: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  revisionCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS)
}).superRefine((entry, ctx) => {
  const settled = entry.state !== SENSITIVE_DECISION_UNDECIDED;
  const named = [entry.seq, entry.actor, entry.at].filter((value) => value !== null).length;
  if (named !== (settled ? 3 : 0))
    ctx.addIssue({ code: "custom", message: "The standing record and the state disagree" });
  if (entry.token !== null !== (entry.state === "confirm" || entry.state === "edit"))
    ctx.addIssue({ code: "custom", message: "A token is carried exactly by confirmed and edited rows" });
});
const sensitiveDecisionViewSchema = strictObject({
  decisionsVersion: _enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  records: array(sensitiveDecisionRecordSchema),
  entries: array(sensitiveDecisionEntrySchema),
  stats: strictObject({
    rowCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    recordCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    undecidedCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    keptCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    settledCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    unplacedCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    unplacedSettledCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    revokedRecordCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    revisedRowCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    byKind: record(string(), number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS)),
    readyToPublish: boolean()
  })
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const stats = view.stats;
  if (stats.rowCount !== view.entries.length) invalid("The row count disagrees with the entries");
  if (stats.recordCount !== view.records.length) invalid("The record count disagrees with the trail");
  const undecided = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_UNDECIDED).length;
  const kept = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_KEEP_KIND).length;
  if (stats.undecidedCount !== undecided) invalid("The undecided count disagrees with the entries");
  if (stats.keptCount !== kept) invalid("The kept count disagrees with the entries");
  if (stats.settledCount !== view.entries.length - undecided)
    invalid("The settled count disagrees with the entries");
  if (stats.readyToPublish !== (undecided === 0)) invalid("A case is ready exactly when nothing is undecided");
  const unplaced = view.entries.filter((entry) => !entry.placed).length;
  if (stats.unplacedCount !== unplaced) invalid("The unplaced count disagrees with the entries");
  if (stats.unplacedSettledCount !== view.entries.filter((entry) => !entry.placed && entry.state !== SENSITIVE_DECISION_UNDECIDED).length)
    invalid("The settled unplaced count disagrees with the entries");
  if (stats.revokedRecordCount !== view.records.filter((record2) => record2.kind === SENSITIVE_DECISION_REVOKE_KIND).length)
    invalid("The revoke count disagrees with the trail");
  if (stats.revisedRowCount !== view.entries.filter((entry) => entry.revisionCount > 1).length)
    invalid("The revised row count disagrees with the entries");
  const counted = {};
  for (const record2 of view.records) counted[record2.kind] = (counted[record2.kind] ?? 0) + 1;
  if (JSON.stringify(counted) !== JSON.stringify(stats.byKind)) invalid("The kind tally disagrees with the trail");
});
const SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST = "0".repeat(64);
function decisionTrailDigest(view) {
  return view.records.length ? view.records[view.records.length - 1].digest : SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST;
}
strictObject({
  schemaVersion: literal(1),
  decisionsVersion: literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  kinds: array(_enum(SENSITIVE_DECISION_KINDS)).min(1),
  settlingKinds: array(_enum(SENSITIVE_DECISION_SETTLING_KINDS)).min(1),
  keepKind: literal(SENSITIVE_DECISION_KEEP_KIND),
  revokeKind: literal(SENSITIVE_DECISION_REVOKE_KIND),
  undecided: literal(SENSITIVE_DECISION_UNDECIDED),
  rowStates: array(_enum(SENSITIVE_DECISION_ROW_STATES)).min(1),
  recordKeys: array(string().min(1)).min(1),
  journalKeys: array(string().min(1)).min(1),
  maxRecords: literal(SENSITIVE_DECISION_MAX_RECORDS),
  maxActor: literal(SENSITIVE_DECISION_MAX_ACTOR),
  maxSalt: literal(SENSITIVE_DECISION_MAX_SALT),
  maxDocuments: literal(SENSITIVE_DECISION_MAX_DOCUMENTS),
  // Both patterns are pinned as literals rather than checked for non-emptiness:
  // a schema that only asked "is this a string" would let the pin and the
  // validators drift apart while both still parsed.
  tokenPattern: literal("^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$"),
  atPattern: literal("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$"),
  codes: array(sensitiveDecisionCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.kinds, SENSITIVE_DECISION_KINDS)) invalid("The pin disagrees about the acts");
  if (!same(contract.settlingKinds, SENSITIVE_DECISION_SETTLING_KINDS))
    invalid("The pin disagrees about which acts settle a row");
  if (contract.settlingKinds.includes(SENSITIVE_DECISION_REVOKE_KIND))
    invalid("A revoke settles nothing, so it cannot be a settling act");
  if (contract.kinds.includes(SENSITIVE_DECISION_UNDECIDED))
    invalid("Undecided is the absence of an act, not an act");
  if (!same(contract.rowStates, SENSITIVE_DECISION_ROW_STATES)) invalid("The pin disagrees about the row states");
  if (!same(contract.recordKeys, SENSITIVE_DECISION_RECORD_KEYS)) invalid("The pin omits a record key");
  if (!same(contract.journalKeys, SENSITIVE_DECISION_JOURNAL_KEYS)) invalid("The pin omits a journal key");
  if (!same(contract.codes, sensitiveDecisionCodeSchema.options)) invalid("The pin omits a refusal code");
});
({
  kinds: [...SENSITIVE_DECISION_KINDS],
  settlingKinds: [...SENSITIVE_DECISION_SETTLING_KINDS],
  rowStates: [...SENSITIVE_DECISION_ROW_STATES],
  recordKeys: [...SENSITIVE_DECISION_RECORD_KEYS],
  journalKeys: [...SENSITIVE_DECISION_JOURNAL_KEYS]
});
const SENSITIVE_BATCH_VERSION = "sensitive-batch-v1";
const SENSITIVE_BATCH_KINDS = ["merge", "replace"];
const SENSITIVE_BATCH_MERGE_KIND = "merge";
const SENSITIVE_BATCH_METHODS = ["confirm", "token"];
const SENSITIVE_BATCH_AXES = ["entity", "category", "document", "row", "risk"];
const SENSITIVE_BATCH_REQUEST_KEYS = ["kind", "method", "axis", "values", "token"];
const SENSITIVE_BATCH_RECORD_KEYS = [
  "seq",
  "batchId",
  "kind",
  "method",
  "axis",
  "values",
  "actor",
  "at",
  "affectedCount",
  "scopeDigest",
  "token",
  "decisionSeqFrom",
  "decisionSeqTo",
  "decisionDigest",
  "previousDigest",
  "digest"
];
const SENSITIVE_BATCH_JOURNAL_KEYS = [
  "batchVersion",
  "decisionsVersion",
  "resolutionVersion",
  "saltFingerprint",
  "records"
];
const SENSITIVE_BATCH_MAX_BATCHES = 2e4;
const SENSITIVE_BATCH_MAX_VALUES = 64;
const SENSITIVE_BATCH_MAX_VALUE_LENGTH = 128;
const SENSITIVE_BATCH_MAX_ACTOR = 64;
const SENSITIVE_BATCH_MAX_SALT = 256;
const sensitiveBatchMessages = Object.freeze({
  SENSITIVE_BATCH_INPUT_INVALID: "The batch, its selector, its actor or its time is not usable",
  SENSITIVE_BATCH_KIND_INVALID: "The act or the method is unknown",
  SENSITIVE_BATCH_AXIS_INVALID: "The selector names an axis this case cannot be selected by",
  SENSITIVE_BATCH_TARGET_UNKNOWN: "The selector names something this case does not have",
  SENSITIVE_BATCH_SELECTION_EMPTY: "The selector is well formed but no occurrence is at it",
  SENSITIVE_BATCH_MERGE_INCOMPLETE: "A merge needs two distinct entities and one shared token",
  SENSITIVE_BATCH_TOKEN_INVALID: "The replacement token is not a token",
  SENSITIVE_BATCH_UNPLACED_SELECTED: "An occurrence with no suggested token cannot be confirmed",
  SENSITIVE_BATCH_CONFLICT: "One entity may not carry two tokens, nor two entities share one",
  SENSITIVE_BATCH_NO_EFFECT: "Every selected occurrence already carries what the act would apply",
  SENSITIVE_BATCH_SCOPE_STALE: "The occurrences this act would change are not the ones that were shown",
  SENSITIVE_BATCH_JOURNAL_TAMPERED: "The ledger does not hold together, so nothing in it can be relied on"
});
const sensitiveBatchCodeSchema = _enum(
  Object.keys(sensitiveBatchMessages)
);
const sensitiveBatchDigestSchema = string().regex(/^[a-f0-9]{64}$/);
const sensitiveBatchActorSchema = string().min(1).max(SENSITIVE_BATCH_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
const sensitiveBatchAtSchema = string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const sensitiveBatchTokenSchema = string().min(3).max(40).regex(/^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/);
const sensitiveBatchIdSchema = string().regex(/^batch-\d{6}$/);
const sensitiveBatchValueSchema = string().min(1).max(SENSITIVE_BATCH_MAX_VALUE_LENGTH);
const sensitiveBatchRequestSchema = strictObject({
  kind: _enum(SENSITIVE_BATCH_KINDS),
  method: _enum(SENSITIVE_BATCH_METHODS),
  axis: _enum(SENSITIVE_BATCH_AXES),
  values: array(sensitiveBatchValueSchema).min(1).max(SENSITIVE_BATCH_MAX_VALUES),
  token: sensitiveBatchTokenSchema.nullable()
}).superRefine((request, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (new Set(request.values).size !== request.values.length)
    invalid("A repeated value is not a way of saying it once");
  if (request.method === "token" !== (request.token !== null))
    invalid("A named token is carried exactly by the method that names one");
  if (request.kind === SENSITIVE_BATCH_MERGE_KIND && (request.axis !== "entity" || request.values.length !== 2 || request.method !== "token"))
    invalid("A merge needs two distinct entities and one shared token");
});
const sensitiveBatchRecordSchema = strictObject({
  seq: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  batchId: sensitiveBatchIdSchema,
  kind: _enum(SENSITIVE_BATCH_KINDS),
  method: _enum(SENSITIVE_BATCH_METHODS),
  axis: _enum(SENSITIVE_BATCH_AXES),
  values: array(sensitiveBatchValueSchema).min(1).max(SENSITIVE_BATCH_MAX_VALUES),
  actor: sensitiveBatchActorSchema,
  at: sensitiveBatchAtSchema,
  // A recorded batch always changed something: an act that changed nothing is
  // refused when it is asked for, so a ledger entry claiming zero is a record of
  // something that could not have happened.
  affectedCount: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  scopeDigest: sensitiveBatchDigestSchema,
  token: sensitiveBatchTokenSchema.nullable(),
  decisionSeqFrom: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  decisionSeqTo: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  decisionDigest: sensitiveBatchDigestSchema,
  previousDigest: sensitiveBatchDigestSchema.nullable(),
  digest: sensitiveBatchDigestSchema
}).superRefine((record2, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (record2.method === "token" !== (record2.token !== null))
    invalid("A named token is carried exactly by the method that names one");
  if (new Set(record2.values).size !== record2.values.length)
    invalid("A repeated value is not a way of saying it once");
  if (record2.kind === SENSITIVE_BATCH_MERGE_KIND && (record2.axis !== "entity" || record2.values.length !== 2 || record2.method !== "token"))
    invalid("A merge needs two distinct entities and one shared token");
  if (record2.batchId !== `batch-${String(record2.seq).padStart(6, "0")}`)
    invalid("A batch is named by its place in the ledger");
  if (record2.decisionSeqTo !== record2.decisionSeqFrom + record2.affectedCount - 1)
    invalid("The decision window does not match the number of occurrences changed");
});
function batchLedgerStructureProblem(ledger) {
  if (typeof ledger !== "object" || ledger === null || Array.isArray(ledger)) return "The ledger is not a record";
  const entry = ledger;
  if (SENSITIVE_BATCH_JOURNAL_KEYS.some((key) => !(key in entry)) || Object.keys(entry).length !== SENSITIVE_BATCH_JOURNAL_KEYS.length)
    return "The ledger does not carry exactly its own keys";
  const records = entry.records;
  if (!Array.isArray(records)) return "The records are not a list";
  if (records.length > SENSITIVE_BATCH_MAX_BATCHES) return "The ledger is longer than a case may hold";
  let previous = null;
  for (let index = 0; index < records.length; index += 1) {
    const record2 = records[index];
    if (typeof record2 !== "object" || record2 === null || Array.isArray(record2))
      return `Batch ${index + 1} is not a record`;
    const item = record2;
    if (item.seq !== index + 1) return `Batch ${index + 1} is out of sequence`;
    if (item.previousDigest !== previous) return `Batch ${index + 1} does not link to the one before it`;
    previous = item.digest;
  }
  return null;
}
strictObject({
  batchVersion: literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: _enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveBatchDigestSchema,
  records: array(sensitiveBatchRecordSchema).max(SENSITIVE_BATCH_MAX_BATCHES)
}).superRefine((ledger, ctx) => {
  const problem = batchLedgerStructureProblem(ledger);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});
const sensitiveBatchItemSchema = strictObject({
  rowId: string().min(1).max(80),
  documentId: string().min(1).max(64),
  categoryId: string().min(1).max(32),
  entityId: string().min(1).max(64).nullable(),
  risk: _enum(SENSITIVE_REVIEW_RISKS),
  start: number().int().min(0),
  end: number().int().min(1),
  stateBefore: string().min(1).max(32),
  tokenBefore: sensitiveBatchTokenSchema.nullable(),
  nextKind: _enum(["confirm", "edit"]),
  nextToken: sensitiveBatchTokenSchema,
  valueDigest: sensitiveBatchDigestSchema,
  contextDigest: sensitiveBatchDigestSchema
});
const sensitiveBatchPlanSchema = strictObject({
  batchVersion: literal(SENSITIVE_BATCH_VERSION),
  kind: _enum(SENSITIVE_BATCH_KINDS),
  method: _enum(SENSITIVE_BATCH_METHODS),
  axis: _enum(SENSITIVE_BATCH_AXES),
  values: array(sensitiveBatchValueSchema).min(1),
  token: sensitiveBatchTokenSchema.nullable(),
  merges: record(string().min(1), string().min(1)),
  affected: array(sensitiveBatchItemSchema),
  unchanged: array(sensitiveBatchItemSchema.extend({ reason: literal("already-in-force") })),
  scopeDigest: sensitiveBatchDigestSchema,
  affectedCount: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  unchangedCount: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  selectedCount: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  documents: array(string().min(1)),
  categories: array(string().min(1)),
  entities: array(string().min(1)),
  spans: array(tuple([string().min(1), number().int(), number().int()])),
  stateBefore: _enum(["ready", "blocked"]),
  readyAfter: boolean(),
  undecidedBefore: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  undecidedAfter: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES)
}).superRefine((plan, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (plan.affectedCount !== plan.affected.length) invalid("The affected count disagrees with the enumeration");
  if (plan.unchangedCount !== plan.unchanged.length) invalid("The unchanged count disagrees with the enumeration");
  if (plan.selectedCount !== plan.affectedCount + plan.unchangedCount)
    invalid("What matched is what changes plus what is already in force");
  if (plan.undecidedAfter > plan.undecidedBefore || plan.readyAfter !== (plan.undecidedAfter === 0))
    invalid("A case is ready exactly when nothing is undecided, and a batch settles rows rather than opening them");
});
strictObject({
  schemaVersion: literal(1),
  batchVersion: literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  kinds: array(_enum(SENSITIVE_BATCH_KINDS)).min(1),
  methods: array(_enum(SENSITIVE_BATCH_METHODS)).min(1),
  axes: array(_enum(SENSITIVE_BATCH_AXES)).min(1),
  // The two acts are validated as an enum and then required to be *different
  // words* by the refinement below, rather than each by its own literal: a
  // literal pair makes the comparison unreachable at the type level, so the rule
  // would be a comment wearing a condition's clothes.  The accepted set is the
  // same either way - `merge` for one, `replace` for the other - but here the
  // "two words" rule is the thing that actually refuses it.
  mergeKind: _enum(SENSITIVE_BATCH_KINDS),
  replaceKind: _enum(SENSITIVE_BATCH_KINDS),
  confirmMethod: literal("confirm"),
  tokenMethod: literal("token"),
  requestKeys: array(string().min(1)).min(1),
  recordKeys: array(string().min(1)).min(1),
  journalKeys: array(string().min(1)).min(1),
  maxBatches: literal(SENSITIVE_BATCH_MAX_BATCHES),
  maxValues: literal(SENSITIVE_BATCH_MAX_VALUES),
  maxValueLength: literal(SENSITIVE_BATCH_MAX_VALUE_LENGTH),
  maxActor: literal(SENSITIVE_BATCH_MAX_ACTOR),
  maxSalt: literal(SENSITIVE_BATCH_MAX_SALT),
  // The patterns are pinned as literals rather than checked for non-emptiness: a
  // schema that only asked "is this a string" would let the pin and the
  // validators drift apart while both still parsed.
  tokenPattern: literal("^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$"),
  atPattern: literal("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$"),
  batchIdPattern: literal("^batch-\\d{6}$"),
  codes: array(sensitiveBatchCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.kinds, SENSITIVE_BATCH_KINDS)) invalid("The pin disagrees about the acts");
  if (!same(contract.methods, SENSITIVE_BATCH_METHODS)) invalid("The pin disagrees about the methods");
  if (!same(contract.axes, SENSITIVE_BATCH_AXES)) invalid("The pin disagrees about the axes");
  if (!same(contract.requestKeys, SENSITIVE_BATCH_REQUEST_KEYS)) invalid("The pin omits a request key");
  if (!same(contract.recordKeys, SENSITIVE_BATCH_RECORD_KEYS)) invalid("The pin omits a record key");
  if (!same(contract.journalKeys, SENSITIVE_BATCH_JOURNAL_KEYS)) invalid("The pin omits a ledger key");
  if (!same(contract.codes, sensitiveBatchCodeSchema.options)) invalid("The pin omits a refusal code");
  if (contract.mergeKind === contract.replaceKind) invalid("The two acts must be two words");
});
({
  kinds: [...SENSITIVE_BATCH_KINDS],
  methods: [...SENSITIVE_BATCH_METHODS],
  axes: [...SENSITIVE_BATCH_AXES],
  requestKeys: [...SENSITIVE_BATCH_REQUEST_KEYS],
  recordKeys: [...SENSITIVE_BATCH_RECORD_KEYS],
  journalKeys: [...SENSITIVE_BATCH_JOURNAL_KEYS]
});
const SENSITIVE_PREVIEW_VERSION = "sensitive-preview-v1";
const SENSITIVE_PREVIEW_AUDIENCES = ["internal", "agent"];
const SENSITIVE_PREVIEW_PANE_IDS = ["findings", "source", "redacted"];
const SENSITIVE_PREVIEW_PANE_AUDIENCES = {
  findings: "internal",
  source: "internal",
  redacted: "agent"
};
const SENSITIVE_PREVIEW_AGENT_PANE = "redacted";
const SENSITIVE_PREVIEW_READING_PANES = ["source", "redacted"];
const SENSITIVE_PREVIEW_LAYOUT_NAMES = ["full", "focused"];
const SENSITIVE_PREVIEW_LAYOUT_PANES = {
  full: ["findings", "source", "redacted"],
  focused: ["source", "redacted"]
};
const SENSITIVE_PREVIEW_DEFAULT_LAYOUT = "full";
const SENSITIVE_PREVIEW_MAX_DOCUMENTS = 64;
const SENSITIVE_PREVIEW_MAX_OCCURRENCES = 2e4;
const SENSITIVE_PREVIEW_MAX_TEXT = 1e6;
const sensitivePreviewMessages = Object.freeze({
  SENSITIVE_PREVIEW_INPUT_INVALID: "预览输入无效（回执不可读、原文与回执不符，或文本使用了本层不支持的字符），未生成预览。",
  SENSITIVE_PREVIEW_LAYOUT_INVALID: "预览版式无效（未知版式），未生成预览。",
  SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN: "预览指向本案不存在的材料，拒绝按残缺的材料作答。",
  SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE: "Agent 内容不可预览：本案仍有未定论的发现，发布稿会保留原文，因此该栏不显示任何内容。"
});
const sensitivePreviewCodeSchema = _enum(Object.keys(sensitivePreviewMessages));
const rowIdSchema$1 = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const mentionIdSchema = string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const documentIdSchema$1 = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/);
const tokenSchema$1 = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const offsetSchema$2 = number().int().min(0).max(SENSITIVE_PREVIEW_MAX_TEXT);
const sensitivePreviewLayoutSchema = _enum(SENSITIVE_PREVIEW_LAYOUT_NAMES);
const sensitivePreviewOccurrenceSchema = strictObject({
  rowId: rowIdSchema$1,
  mentionId: mentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  risk: sensitiveReviewRiskSchema,
  text: unicodeScalarTextSchema(1, SENSITIVE_PREVIEW_MAX_TEXT),
  // `null` while the engine has no token for this occurrence, which is exactly
  // what makes the Agent side unpublishable.
  token: tokenSchema$1.nullable(),
  start: offsetSchema$2,
  end: offsetSchema$2
}).superRefine((occurrence, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (occurrence.end <= occurrence.start) invalid("An occurrence span must be non-empty");
  if (occurrence.end - occurrence.start !== unicodeCodePointLength(occurrence.text))
    invalid("An occurrence span disagrees with the value it covers");
});
const sensitivePreviewSourceSchema = strictObject({
  text: unicodeScalarTextSchema(1, SENSITIVE_PREVIEW_MAX_TEXT),
  length: number().int().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  occurrences: array(sensitivePreviewOccurrenceSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES)
}).superRefine((source, ctx) => {
  if (source.length !== unicodeCodePointLength(source.text))
    ctx.addIssue({ code: "custom", message: "The source length disagrees with its text" });
});
const sensitivePreviewSpanSchema = strictObject({
  rowId: rowIdSchema$1,
  start: offsetSchema$2,
  end: offsetSchema$2
}).superRefine((span, ctx) => {
  if (span.end <= span.start)
    ctx.addIssue({ code: "custom", message: "An Agent span must be non-empty" });
});
const sensitivePreviewAgentSchema = strictObject({
  text: unicodeScalarTextSchema(1, SENSITIVE_PREVIEW_MAX_TEXT),
  length: number().int().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  spans: array(sensitivePreviewSpanSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES)
}).superRefine((agent, ctx) => {
  if (agent.length !== unicodeCodePointLength(agent.text))
    ctx.addIssue({ code: "custom", message: "The Agent length disagrees with its text" });
});
const sensitivePreviewDocumentSchema = strictObject({
  documentId: documentIdSchema$1,
  source: sensitivePreviewSourceSchema,
  agent: sensitivePreviewAgentSchema.nullable()
}).superRefine((document2, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const source = document2.source;
  const sourcePoints = unicodeCodePoints(source.text);
  const occurrences = source.occurrences;
  let previousEnd = 0;
  for (const occurrence of occurrences) {
    if (occurrence.start < previousEnd) invalid("Two occurrences overlap or are out of order");
    if (occurrence.end > source.length) invalid("An occurrence runs past the end of the source text");
    previousEnd = occurrence.end;
  }
  const agent = document2.agent;
  if (agent === null) return;
  const agentPoints = unicodeCodePoints(agent.text);
  if (agent.spans.length !== occurrences.length)
    invalid("The two panes do not describe the same number of occurrences");
  let sourceCursor = 0;
  let agentCursor = 0;
  for (let index = 0; index < occurrences.length; index += 1) {
    const occurrence = occurrences[index];
    const span = agent.spans[index];
    if (span === void 0) {
      invalid("The Agent side is missing an occurrence");
      return;
    }
    if (span.rowId !== occurrence.rowId) invalid("The two panes name different occurrences");
    if (occurrence.token === null) invalid("A published preview carries an occurrence with no token");
    else if (agentPoints.slice(span.start, span.end).join("") !== occurrence.token)
      invalid("An Agent span does not hold the token it claims to");
    if (sourcePoints.slice(sourceCursor, occurrence.start).join("") !== agentPoints.slice(agentCursor, span.start).join(""))
      invalid("The text the redaction did not touch differs between the two panes");
    sourceCursor = occurrence.end;
    agentCursor = span.end;
  }
  if (sourcePoints.slice(sourceCursor).join("") !== agentPoints.slice(agentCursor).join(""))
    invalid("The trailing text differs between the two panes");
});
const sensitivePreviewPaneSchema = strictObject({
  paneId: _enum(SENSITIVE_PREVIEW_PANE_IDS),
  audience: _enum(SENSITIVE_PREVIEW_AUDIENCES),
  title: string().min(1).max(64),
  state: _enum(["rendered", "refused"]),
  refusalCode: sensitivePreviewCodeSchema.nullable(),
  blockingRowIds: array(rowIdSchema$1).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES)
}).superRefine((pane, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (pane.audience !== SENSITIVE_PREVIEW_PANE_AUDIENCES[pane.paneId])
    invalid("A pane declares an audience its own identity does not have");
  if (pane.state === "refused" !== (pane.refusalCode !== null))
    invalid("A pane must either render or refuse by name, not both and not neither");
  if (pane.state === "refused" && pane.paneId !== SENSITIVE_PREVIEW_AGENT_PANE)
    invalid("Only the Agent pane may refuse: the internal side always renders");
  if (pane.state === "rendered" && pane.blockingRowIds.length)
    invalid("A rendered pane cannot be blocked by anything");
  if (pane.paneId !== SENSITIVE_PREVIEW_AGENT_PANE && pane.blockingRowIds.length)
    invalid("Only the Agent pane names the occurrences that block it");
});
const sensitivePreviewSchema = strictObject({
  previewVersion: literal(SENSITIVE_PREVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  layout: sensitivePreviewLayoutSchema,
  columns: number().int().min(2).max(3),
  publishable: boolean(),
  panes: array(sensitivePreviewPaneSchema).min(2).max(3),
  documents: array(sensitivePreviewDocumentSchema).min(1).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
  stats: strictObject({
    documentCount: number().int().min(1).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    documentWithOccurrencesCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    occurrenceCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    placedCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    blockingCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    agentDocumentCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    substitutedCharacterCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_TEXT)
  })
}).superRefine((preview, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const panes = preview.panes;
  const expected = SENSITIVE_PREVIEW_LAYOUT_PANES[preview.layout];
  if (panes.length !== expected.length || panes.some((pane, index) => pane.paneId !== expected[index]))
    invalid("The panes are not the layout that was asked for");
  if (preview.columns !== panes.length) invalid("The column count disagrees with the panes");
  const agents = panes.filter((pane) => pane.audience === "agent");
  if (agents.length !== 1 || panes[panes.length - 1] !== agents[0]) {
    invalid("There must be exactly one Agent pane, and it must be the last");
    return;
  }
  for (const pane of SENSITIVE_PREVIEW_READING_PANES)
    if (!panes.some((entry) => entry.paneId === pane)) invalid("A layout dropped a reading pane");
  const agentPane = agents[0];
  if (preview.publishable !== (agentPane.state === "rendered"))
    invalid("The Agent pane renders exactly when the case can be published");
  if (preview.documents.some((document2) => document2.agent !== null !== preview.publishable))
    invalid("A document carries an Agent side exactly when the case can be published");
  let occurrences = 0;
  let placed = 0;
  let substituted = 0;
  const blocking = [];
  for (const document2 of preview.documents) {
    occurrences += document2.source.occurrences.length;
    if (document2.source.occurrences.length) placed += 1;
    for (const occurrence of document2.source.occurrences) {
      if (occurrence.token === null) blocking.push(occurrence.rowId);
      else if (preview.publishable) substituted += unicodeCodePointLength(occurrence.text);
    }
  }
  const stats = preview.stats;
  if (stats.documentCount !== preview.documents.length) invalid("The document count disagrees with the documents");
  if (stats.documentWithOccurrencesCount !== placed)
    invalid("The count of documents with findings disagrees with the documents");
  if (stats.occurrenceCount !== occurrences) invalid("The occurrence count disagrees with the documents");
  if (stats.substitutedCharacterCount !== substituted)
    invalid("The substituted character count disagrees with the documents");
  if (!preview.publishable && stats.substitutedCharacterCount !== 0)
    invalid("A case with no Agent side cannot report substituted characters");
  if (stats.blockingCount !== blocking.length) invalid("The blocking count disagrees with the documents");
  if (stats.agentDocumentCount !== (preview.publishable ? preview.documents.length : 0))
    invalid("The Agent document count disagrees with the Agent side");
  if (stats.placedCount !== occurrences - blocking.length)
    invalid("The placed count disagrees with the documents");
  if (agentPane.state === "refused" && agentPane.blockingRowIds.join() !== blocking.join())
    invalid("The refused pane does not name the occurrences that block it");
  if (agentPane.state === "rendered" && blocking.length)
    invalid("A published preview has an occurrence with no token");
});
strictObject({
  schemaVersion: literal(1),
  previewVersion: literal(SENSITIVE_PREVIEW_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  audiences: array(_enum(SENSITIVE_PREVIEW_AUDIENCES)).min(1),
  paneIds: array(_enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  paneAudiences: array(strictObject({
    paneId: _enum(SENSITIVE_PREVIEW_PANE_IDS),
    audience: _enum(SENSITIVE_PREVIEW_AUDIENCES)
  })).min(1),
  layouts: array(strictObject({
    layout: sensitivePreviewLayoutSchema,
    paneIds: array(_enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1)
  })).min(1),
  defaultLayout: sensitivePreviewLayoutSchema,
  agentPaneId: _enum(SENSITIVE_PREVIEW_PANE_IDS),
  readingPaneIds: array(_enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  maxDocuments: literal(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
  maxOccurrences: literal(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
  codes: array(sensitivePreviewCodeSchema).min(1),
  categoryIds: array(sensitiveCategoryIdSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.audiences, SENSITIVE_PREVIEW_AUDIENCES)) invalid("The pin disagrees about the audiences");
  if (!same(contract.paneIds, SENSITIVE_PREVIEW_PANE_IDS)) invalid("The pin omits a pane");
  const declared = Object.fromEntries(contract.paneAudiences.map((entry) => [entry.paneId, entry.audience]));
  for (const paneId of SENSITIVE_PREVIEW_PANE_IDS)
    if (declared[paneId] !== SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId])
      invalid(`The pin misplaces the boundary on the ${paneId} pane`);
  if (contract.paneAudiences.length !== SENSITIVE_PREVIEW_PANE_IDS.length)
    invalid("The pin lists a pane audience twice");
  if (SENSITIVE_PREVIEW_PANE_AUDIENCES[contract.agentPaneId] !== "agent")
    invalid("The pin names a pane that is not the Agent one");
  for (const entry of contract.layouts) {
    if (!same(entry.paneIds, SENSITIVE_PREVIEW_LAYOUT_PANES[entry.layout]))
      invalid(`The pin disagrees about the ${entry.layout} layout`);
    for (const pane of SENSITIVE_PREVIEW_READING_PANES)
      if (!entry.paneIds.includes(pane)) invalid(`The pin drops a reading pane from ${entry.layout}`);
  }
  if (contract.layouts.length !== SENSITIVE_PREVIEW_LAYOUT_NAMES.length)
    invalid("The pin omits a layout");
  if (!SENSITIVE_PREVIEW_LAYOUT_NAMES.includes(contract.defaultLayout))
    invalid("The pin names a default layout that does not exist");
  if (!same(contract.readingPaneIds, SENSITIVE_PREVIEW_READING_PANES))
    invalid("The pin disagrees about the reading panes");
  if (!same(contract.codes, sensitivePreviewCodeSchema.options)) invalid("The pin omits a refusal code");
  if (contract.categoryIds.length === 0) invalid("The pin omits the categories");
});
({
  audiences: [...SENSITIVE_PREVIEW_AUDIENCES],
  paneIds: [...SENSITIVE_PREVIEW_PANE_IDS],
  paneAudiences: SENSITIVE_PREVIEW_PANE_IDS.map((paneId) => ({
    paneId,
    audience: SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId]
  })),
  layouts: SENSITIVE_PREVIEW_LAYOUT_NAMES.map((layout) => ({
    layout,
    paneIds: [...SENSITIVE_PREVIEW_LAYOUT_PANES[layout]]
  })),
  readingPaneIds: [...SENSITIVE_PREVIEW_READING_PANES],
  // The catalogue is read from the shared sensitive contract so this pin cannot
  // go stale about which categories a case can carry.
  categoryIds: [...sensitiveCategoryIdSchema.options]
});
const SENSITIVE_MANUAL_VERSION = "sensitive-manual-v1";
const SENSITIVE_MANUAL_SCOPES = ["this-occurrence", "from-here-on", "every-material"];
const SENSITIVE_MANUAL_SCOPE_LABELS = Object.freeze({ "this-occurrence": "仅本处", "from-here-on": "当前位置及后文", "every-material": "全部材料" });
const SENSITIVE_MANUAL_THIS_SCOPE = "this-occurrence";
const SENSITIVE_MANUAL_AFTER_SCOPE = "from-here-on";
const SENSITIVE_MANUAL_ALL_SCOPE = "every-material";
const SENSITIVE_MANUAL_RECORD_KINDS = ["add", "revoke"];
const SENSITIVE_MANUAL_ADD_KIND = "add";
const SENSITIVE_MANUAL_REVOKE_KIND = "revoke";
const SENSITIVE_MANUAL_MAX_RULES = 2e3;
const SENSITIVE_MANUAL_MAX_HITS_PER_RULE = 2e3;
const SENSITIVE_MANUAL_MAX_SELECTION_LENGTH = 200;
const SENSITIVE_MANUAL_MAX_DOCUMENTS = 64;
const SENSITIVE_MANUAL_MAX_ACTOR = 64;
const SENSITIVE_MANUAL_MAX_SALT = 256;
const SENSITIVE_MANUAL_MAX_TEXT = 1e6;
const SENSITIVE_MANUAL_TOKEN_PATTERN = "^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$";
const SENSITIVE_MANUAL_AT_PATTERN = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$";
const SENSITIVE_MANUAL_RULE_ID_PATTERN = "^rule-\\d{6}$";
const sensitiveManualMessages = Object.freeze({
  SENSITIVE_MANUAL_INPUT_INVALID: "手工选词请求的形状不对",
  SENSITIVE_MANUAL_SCOPE_INVALID: "作用范围不是三种之一",
  SENSITIVE_MANUAL_CATEGORY_INVALID: "这个类别没有对应的识别规则",
  SENSITIVE_MANUAL_DOCUMENT_UNKNOWN: "选区所在的材料不属于本案",
  SENSITIVE_MANUAL_SELECTION_INVALID: "选区为空、越界、过长，或起止落在换行上",
  SENSITIVE_MANUAL_TOKEN_INVALID: "代称不是「【标签＋序号】」的形状",
  SENSITIVE_MANUAL_TOKEN_TAKEN: "这个代称已经代表另一个值",
  SENSITIVE_MANUAL_ENTITY_PARTIAL: "命中只盖住了既有实体的一部分——只遮一半，剩下的仍是那个值",
  SENSITIVE_MANUAL_RULE_OVERLAP: "两条规则覆盖了同一段文字",
  SENSITIVE_MANUAL_HITS_OVERLAP: "同一条规则的命中互相重叠：这个词出现在它自己里面，先拼接哪一处不可发明",
  SENSITIVE_MANUAL_RULE_UNKNOWN: "规则点名的材料不属于本案",
  SENSITIVE_MANUAL_RULE_STALE: "规则记录的坐标或命中与现在的材料不符——这条规则被挪到了别的字上",
  SENSITIVE_MANUAL_REVOKE_STALE: "撤销的是一条已经不在效的规则",
  SENSITIVE_MANUAL_HIT_NOT_REPLACED: "命中说这些字没了，草稿里还看得见",
  SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED: "改动了两条命中之间的文字",
  SENSITIVE_MANUAL_JOURNAL_TAMPERED: "日记的结构或前后链接不成立"
});
const SENSITIVE_MANUAL_GUARD_CODES = [
  "SENSITIVE_MANUAL_HIT_NOT_REPLACED",
  "SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED"
];
const sensitiveManualCodeSchema = _enum(
  Object.keys(sensitiveManualMessages)
);
const sensitiveManualScopeSchema = _enum(SENSITIVE_MANUAL_SCOPES);
const sensitiveManualRecordKindSchema = _enum(SENSITIVE_MANUAL_RECORD_KINDS);
const shas = string().regex(/^[a-f0-9]{64}$/);
const textSchema = unicodeScalarTextSchema(1, SENSITIVE_MANUAL_MAX_TEXT);
const offsetSchema$1 = number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT);
const pageNumberSchema = number().int().min(1).max(20);
const rowIdSchema = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const documentIdSchema = string().min(1).max(64);
const tokenSchema = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const actorSchema = string().min(1).max(SENSITIVE_MANUAL_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]{1,64}$/);
const atSchema = string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const ruleIdSchema = string().regex(/^rule-\d{6}$/);
const categorySchema = sensitiveCategoryIdSchema;
const requestShape = {
  documentId: documentIdSchema,
  start: offsetSchema$1,
  end: offsetSchema$1,
  categoryId: categorySchema,
  scope: sensitiveManualScopeSchema,
  token: tokenSchema.nullable()
};
const SENSITIVE_MANUAL_REQUEST_KEYS = Object.keys(requestShape);
const sensitiveManualRequestSchema = strictObject(requestShape);
const paragraphShape = {
  index: number().int().min(0).max(2e4),
  textStart: offsetSchema$1,
  length: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_PARAGRAPH_KEYS = Object.keys(paragraphShape);
const sensitiveManualParagraphSchema = strictObject(paragraphShape);
const pageShape = { page: pageNumberSchema, start: offsetSchema$1, end: offsetSchema$1 };
const SENSITIVE_MANUAL_PAGE_KEYS = Object.keys(pageShape);
const sensitiveManualPageSchema = strictObject(pageShape);
const segmentShape = {
  paragraphIndex: number().int().min(0).max(2e4),
  start: offsetSchema$1,
  end: offsetSchema$1
};
const SENSITIVE_MANUAL_SEGMENT_KEYS = Object.keys(segmentShape);
const sensitiveManualSegmentSchema = strictObject(segmentShape);
const selectionShape = {
  documentId: documentIdSchema,
  start: offsetSchema$1,
  end: offsetSchema$1,
  text: textSchema,
  length: number().int().min(1).max(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  paragraphCount: number().int().min(1).max(2e4),
  pages: array(pageNumberSchema).max(20)
};
const SENSITIVE_MANUAL_SELECTION_KEYS = Object.keys(selectionShape);
const sensitiveManualSelectionSchema = strictObject(selectionShape);
const tokenFieldShape = {
  categoryId: categorySchema,
  suggested: tokenSchema,
  suggestedFrom: _enum(["existing", "minted"]),
  effective: tokenSchema,
  source: _enum(["existing", "minted", "lawyer"])
};
const SENSITIVE_MANUAL_TOKEN_KEYS = Object.keys(tokenFieldShape);
const sensitiveManualTokenFieldSchema = strictObject(tokenFieldShape).superRefine((token, ctx) => {
  if (token.source !== "lawyer" && token.source !== token.suggestedFrom)
    ctx.addIssue({ code: "custom", message: "A token is either the lawyer's or the one that was suggested" });
});
const hitShape = {
  documentId: documentIdSchema,
  start: offsetSchema$1,
  end: offsetSchema$1,
  text: textSchema,
  pages: array(pageNumberSchema).max(20),
  firstParagraph: number().int().min(0).max(2e4),
  lastParagraph: number().int().min(0).max(2e4),
  segments: array(sensitiveManualSegmentSchema).min(1).max(2e4)
};
const SENSITIVE_MANUAL_HIT_KEYS = Object.keys(hitShape);
const sensitiveManualHitSchema = strictObject(hitShape);
const subsumedShape = {
  documentId: documentIdSchema,
  rowId: rowIdSchema,
  start: offsetSchema$1,
  end: offsetSchema$1
};
const SENSITIVE_MANUAL_SUBSUMED_KEYS = Object.keys(subsumedShape);
const sensitiveManualSubsumedSchema = strictObject(subsumedShape);
const materialShape = {
  documentId: documentIdSchema,
  text: textSchema,
  paragraphs: array(sensitiveManualParagraphSchema).min(1).max(2e4),
  pages: array(sensitiveManualPageSchema).min(1).max(20).nullable(),
  hits: array(sensitiveManualHitSchema).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE)
};
const SENSITIVE_MANUAL_MATERIAL_KEYS = Object.keys(materialShape);
const sensitiveManualMaterialSchema = strictObject(materialShape);
const byMaterialShape = {
  documentId: documentIdSchema,
  hitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_BY_MATERIAL_KEYS = Object.keys(byMaterialShape);
const sensitiveManualByMaterialSchema = strictObject(byMaterialShape);
const planStatsShape = {
  caseMaterialCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  affectedMaterialCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  paragraphCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS * 2e4),
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  crossMaterial: boolean(),
  crossMaterialHitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  subsumedRowCount: number().int().min(0).max(2e4),
  selectionLength: number().int().min(1).max(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  redactedCharacterCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_PLAN_STATS_KEYS = Object.keys(planStatsShape);
const sensitiveManualPlanStatsSchema = strictObject(planStatsShape);
const planShape = {
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  scope: sensitiveManualScopeSchema,
  scopeLabel: string().min(2).max(12),
  selection: sensitiveManualSelectionSchema,
  token: sensitiveManualTokenFieldSchema,
  materials: array(sensitiveManualMaterialSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  byMaterial: array(sensitiveManualByMaterialSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  affectedMaterialCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  crossMaterialHitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  subsumed: array(sensitiveManualSubsumedSchema).max(2e4),
  planDigest: shas,
  stats: sensitiveManualPlanStatsSchema
};
const SENSITIVE_MANUAL_PLAN_KEYS = Object.keys(planShape);
const sensitiveManualPlanSchema = strictObject(planShape).superRefine((plan, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (plan.scopeLabel !== SENSITIVE_MANUAL_SCOPE_LABELS[plan.scope])
    invalid("A plan is labelled with the scope it was asked for");
  const documents = /* @__PURE__ */ new Map();
  for (const material2 of plan.materials) {
    const points = unicodeCodePoints(material2.text);
    if (documents.has(material2.documentId)) invalid("Two materials share one document id");
    documents.set(material2.documentId, material2);
    let cursor = 0;
    material2.paragraphs.forEach((paragraph, index) => {
      if (paragraph.index !== index) invalid("Paragraphs are numbered by their place in the material");
      if (paragraph.textStart !== cursor) invalid("A paragraph does not begin where the one before it ended");
      cursor = paragraph.textStart + paragraph.length + 1;
    });
    if (cursor - 1 !== points.length)
      invalid("The paragraphs are not the text split on its newlines");
    if (material2.pages !== null) {
      let pageCursor = 0;
      material2.pages.forEach((page2, index) => {
        if (page2.page !== index + 1) invalid("Pages are numbered by their place in the material");
        if (page2.start !== pageCursor || page2.end <= page2.start || page2.end > points.length)
          invalid("A page map that does not partition the text reports a hit on no page, or on two");
        pageCursor = page2.end;
      });
      if (pageCursor !== points.length) invalid("The page map does not reach the end of the text");
    }
    material2.hits.forEach((hit, index) => {
      if (hit.documentId !== material2.documentId) invalid("A hit is filed under a material it is not in");
      if (!(hit.start < hit.end) || hit.end > points.length)
        invalid("A hit that is empty or past the end of its material describes nothing");
      if (points.slice(hit.start, hit.end).join("") !== hit.text)
        invalid("A hit is not the material's words at the coordinates it reports");
      const segments = manualHitSegments(material2.paragraphs, hit.start, hit.end);
      if (JSON.stringify(segments) !== JSON.stringify(hit.segments))
        invalid("A hit's segments are not the pieces of it that lie inside a paragraph");
      if (hit.segments.length > 0) {
        if (hit.segments[0].paragraphIndex !== hit.firstParagraph || hit.segments.at(-1).paragraphIndex !== hit.lastParagraph)
          invalid("A hit says it begins and ends in paragraphs its segments do not name");
        if (hit.segments[0].start !== hit.start || hit.segments.at(-1).end !== hit.end)
          invalid("A hit's segments do not rejoin to the hit");
      }
      if (JSON.stringify(hit.pages) !== JSON.stringify(manualPagesOf(material2.pages, hit.start, hit.end)))
        invalid("A hit reports a page the material's own map does not put it on");
      if (index > 0 && material2.hits[index - 1].end > hit.start)
        invalid("Two hits of one rule overlap, so the draft would depend on the splice order");
    });
  }
  const selection = plan.selection;
  const chosen = documents.get(selection.documentId);
  if (chosen === void 0) invalid("The selection is in a material this plan does not carry");
  else {
    if (unicodeCodePoints(chosen.text).slice(selection.start, selection.end).join("") !== selection.text)
      invalid("The selection is not the material's words at the coordinates it reports");
    if (selection.end - selection.start !== selection.length)
      invalid("A selection's length is not the distance between its ends");
    const segments = manualHitSegments(chosen.paragraphs, selection.start, selection.end);
    if (segments.length !== selection.paragraphCount)
      invalid("A selection's paragraph count is not how many paragraphs its segments touch");
    if (segments.length === 0) invalid("A selection that touches no paragraph has nowhere to be shown");
    if (selection.start === selection.end) invalid("A selection of no characters selects nothing");
    if (JSON.stringify(selection.pages) !== JSON.stringify(manualPagesOf(chosen.pages, selection.start, selection.end)))
      invalid("A selection reports a page the material's own map does not put it on");
  }
  const listed = plan.materials.flatMap((material2) => material2.hits);
  const counted = plan.byMaterial.reduce((total, entry) => total + entry.hitCount, 0);
  if (plan.hitCount !== listed.length || plan.hitCount !== counted)
    invalid("The hit count is not the length of the enumeration it summarises");
  if (plan.crossMaterialHitCount !== listed.length) invalid("The cross-material count is not the enumeration either");
  if (plan.affectedMaterialCount !== plan.materials.length)
    invalid("A material with a hit is exactly one that appears in the materials list");
  if (plan.materials.some((material2) => material2.hits.length === 0))
    invalid("A plan that lists a material it did not reach reports a reach it does not have");
  if (plan.materials.length === 0) invalid("A plan that reached nothing is not a plan");
  for (const entry of plan.byMaterial) {
    const material2 = documents.get(entry.documentId);
    if (material2 === void 0) invalid("A per-material count names a material the plan does not carry");
    else {
      if (material2.hits.length !== entry.hitCount)
        invalid("A per-material count is not that material's hits");
      const characters2 = material2.hits.reduce((total, hit) => total + (hit.end - hit.start), 0);
      if (characters2 !== entry.redactedCharacterCount)
        invalid("A per-material character count is not the characters its hits cover");
    }
  }
  if (new Set(plan.byMaterial.map((entry) => entry.documentId)).size !== plan.byMaterial.length)
    invalid("A material is counted once");
  const rowIds = plan.subsumed.map((entry) => entry.rowId);
  if (new Set(rowIds).size !== rowIds.length) invalid("A row is reported once, however many hits swallowed it");
  for (const entry of plan.subsumed) {
    const material2 = documents.get(entry.documentId);
    const inside = material2 !== void 0 && material2.hits.some((hit) => hit.start <= entry.start && entry.end <= hit.end);
    if (!inside) invalid("A subsumed row is not wholly inside a hit of its own material");
  }
  if (plan.stats.subsumedRowCount !== plan.subsumed.length)
    invalid("The subsumed count is not the list of rows it summarises");
  const stats = plan.stats;
  if (stats.affectedMaterialCount !== plan.affectedMaterialCount) invalid("Two counts of the same thing disagree");
  if (stats.crossMaterial !== plan.affectedMaterialCount > 1)
    invalid("A plan crosses materials exactly when it reached more than one");
  if (stats.hitCount !== plan.hitCount || stats.crossMaterialHitCount !== plan.crossMaterialHitCount)
    invalid("The statistics are not the sums of what they summarise");
  if (stats.paragraphCount !== plan.materials.reduce((total, material2) => total + material2.paragraphs.length, 0))
    invalid("The paragraph count is not the paragraphs that were listed");
  if (stats.selectionLength !== selection.length) invalid("The two lengths of one selection disagree");
  const characters = listed.reduce((total, hit) => total + (hit.end - hit.start), 0);
  if (stats.redactedCharacterCount !== characters)
    invalid("The character count is not the characters the hits cover");
  if (stats.caseMaterialCount < plan.materials.length)
    invalid("A plan cannot reach more materials than the case has");
});
const recordShape = {
  seq: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES),
  ruleId: ruleIdSchema,
  kind: sensitiveManualRecordKindSchema,
  documentId: documentIdSchema.nullable(),
  start: offsetSchema$1.nullable(),
  end: offsetSchema$1.nullable(),
  categoryId: categorySchema.nullable(),
  scope: sensitiveManualScopeSchema.nullable(),
  token: tokenSchema.nullable(),
  actor: actorSchema,
  at: atSchema,
  valueDigest: shas,
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE).nullable(),
  hitDigest: shas.nullable(),
  revokes: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES).nullable(),
  previousDigest: shas.nullable(),
  digest: shas
};
const SENSITIVE_MANUAL_RECORD_KEYS = Object.keys(recordShape);
const sensitiveManualRecordSchema = strictObject(recordShape).superRefine((record2, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const payload = [
    record2.documentId,
    record2.start,
    record2.end,
    record2.categoryId,
    record2.scope,
    record2.token,
    record2.hitCount,
    record2.hitDigest
  ];
  if (record2.kind === SENSITIVE_MANUAL_ADD_KIND) {
    if (payload.some((value) => value === null)) invalid("An added rule with no selection is a rule with no content");
    if (record2.revokes !== null) invalid("An added rule that withdraws something is two records in one");
    if (record2.ruleId !== `rule-${String(record2.seq).padStart(6, "0")}`)
      invalid("A rule's name is a function of the place in the trail that created it");
  } else {
    if (payload.some((value) => value !== null)) invalid("A withdrawal carries no selection of its own");
    if (record2.revokes === null || record2.revokes >= record2.seq)
      invalid("A withdrawal reaches back no further than the record before it");
    if (record2.ruleId !== `rule-${String(record2.revokes).padStart(6, "0")}`)
      invalid("The two spellings of the rule a withdrawal names have to agree");
  }
});
const journalShape = {
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: shas,
  records: array(sensitiveManualRecordSchema).max(SENSITIVE_MANUAL_MAX_RULES)
};
const SENSITIVE_MANUAL_JOURNAL_KEYS = Object.keys(journalShape);
strictObject(journalShape).superRefine((journal, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  let previous = null;
  journal.records.forEach((record2, index) => {
    if (record2.seq !== index + 1) invalid("A trail whose sequence numbers have a gap is not a history");
    if (record2.previousDigest !== previous) invalid("A record does not link to the record before it");
    previous = record2.digest;
  });
});
const pieceShape = {
  kind: _enum(["plain", "token"]),
  ruleId: ruleIdSchema.nullable(),
  text: unicodeScalarTextSchema(0, SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_PIECE_KEYS = Object.keys(pieceShape);
const sensitiveManualPieceSchema = strictObject(pieceShape).superRefine((piece, ctx) => {
  if (piece.kind === "token" !== (piece.ruleId !== null))
    ctx.addIssue({ code: "custom", message: "A token piece names the rule that produced it, and a plain one names none" });
  if (piece.kind === "token" && unicodeCodePointLength(piece.text) === 0)
    ctx.addIssue({ code: "custom", message: "A token replaces words with something" });
});
const draftDocumentShape = {
  documentId: documentIdSchema,
  text: unicodeScalarTextSchema(0, SENSITIVE_MANUAL_MAX_TEXT),
  length: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  pieces: array(sensitiveManualPieceSchema).min(1).max(2 * SENSITIVE_MANUAL_MAX_HITS_PER_RULE + 1),
  replacedHitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  plainCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  tokenCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS = Object.keys(draftDocumentShape);
const sensitiveManualDraftDocumentSchema = strictObject(draftDocumentShape);
const draftRuleShape = {
  ruleId: ruleIdSchema,
  seq: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES),
  inForce: boolean(),
  documentId: documentIdSchema,
  start: offsetSchema$1,
  end: offsetSchema$1,
  categoryId: categorySchema,
  scope: sensitiveManualScopeSchema,
  token: tokenSchema,
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  valueDigest: shas,
  revokedBy: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES).nullable()
};
const SENSITIVE_MANUAL_DRAFT_RULE_KEYS = Object.keys(draftRuleShape);
const sensitiveManualDraftRuleSchema = strictObject(draftRuleShape).superRefine((rule, ctx) => {
  if (rule.inForce !== (rule.revokedBy === null))
    ctx.addIssue({ code: "custom", message: "A rule is in force exactly when nothing withdrew it" });
  if (!(rule.start < rule.end)) ctx.addIssue({ code: "custom", message: "A rule selects no characters" });
});
const draftHitShape = {
  ruleId: ruleIdSchema,
  documentId: documentIdSchema,
  start: offsetSchema$1,
  end: offsetSchema$1,
  text: textSchema
};
const SENSITIVE_MANUAL_DRAFT_HIT_KEYS = Object.keys(draftHitShape);
const sensitiveManualDraftHitSchema = strictObject(draftHitShape);
const draftStatsShape = {
  ruleCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  inForceCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  revokedCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  hitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  replacedHitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  replacedRuleCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  tokenCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  plainCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  draftLength: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  sourceLength: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  unplacedRowCount: number().int().min(0).max(2e4),
  affectedMaterialCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_DOCUMENTS)
};
const SENSITIVE_MANUAL_DRAFT_STATS_KEYS = Object.keys(draftStatsShape);
const sensitiveManualDraftStatsSchema = strictObject(draftStatsShape);
const draftShape = {
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  documents: array(sensitiveManualDraftDocumentSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  rules: array(sensitiveManualDraftRuleSchema).max(SENSITIVE_MANUAL_MAX_RULES),
  hits: array(sensitiveManualDraftHitSchema).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  byMaterial: array(sensitiveManualByMaterialSchema).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  stats: sensitiveManualDraftStatsSchema
};
const SENSITIVE_MANUAL_DRAFT_KEYS = Object.keys(draftShape);
const sensitiveManualDraftSchema = strictObject(draftShape).superRefine((draft, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const rules = /* @__PURE__ */ new Map();
  draft.rules.forEach((rule) => {
    if (rules.has(rule.ruleId)) invalid("Two rules share one id");
    rules.set(rule.ruleId, rule);
  });
  const inForce = new Set([...rules.values()].filter((rule) => rule.inForce).map((rule) => rule.ruleId));
  const documents = /* @__PURE__ */ new Map();
  for (const document2 of draft.documents) {
    if (documents.has(document2.documentId)) invalid("Two documents share one id");
    documents.set(document2.documentId, document2);
    if (document2.pieces.map((piece) => piece.text).join("") !== document2.text)
      invalid("A draft is not its pieces read in order");
    if (unicodeCodePointLength(document2.text) !== document2.length) invalid("A draft's length is not the length of its text");
    const mine = draft.hits.filter((hit) => hit.documentId === document2.documentId).slice().sort((left, right) => left.start - right.start);
    const pieces = document2.pieces.filter((piece) => piece.kind === "token");
    if (JSON.stringify(pieces.map((piece) => piece.ruleId)) !== JSON.stringify(mine.map((hit) => hit.ruleId)))
      invalid("The tokens in a draft are not the hits of that material, in order");
    pieces.forEach((piece, index) => {
      const rule = piece.ruleId === null ? void 0 : rules.get(piece.ruleId);
      if (rule === void 0) invalid("A token piece names a rule the draft does not carry");
      else if (piece.text !== rule.token) invalid("A token piece is not the token of the rule that produced it");
      if (index < mine.length && piece.text !== rules.get(mine[index].ruleId)?.token)
        invalid("A hit was replaced by a token belonging to another rule");
    });
    if (document2.replacedHitCount !== mine.length)
      invalid("A draft's replaced-hit count is not the hits of that material");
    const characters2 = mine.reduce((total, hit) => total + (hit.end - hit.start), 0);
    if (document2.redactedCharacterCount !== characters2)
      invalid("A draft's character count is not the characters its hits cover");
    const plain = document2.pieces.filter((piece) => piece.kind === "plain").reduce((total, piece) => total + unicodeCodePointLength(piece.text), 0);
    if (document2.plainCharacterCount !== plain) invalid("The plain pieces are not the characters they say they are");
    const tokens = pieces.reduce((total, piece) => total + unicodeCodePointLength(piece.text), 0);
    if (document2.tokenCharacterCount !== tokens) invalid("The token pieces are not the characters they say they are");
    if (document2.length !== document2.plainCharacterCount + document2.tokenCharacterCount)
      invalid("A draft is its plain characters and its tokens and nothing else");
    for (const hit of mine) {
      if (!inForce.has(hit.ruleId)) invalid("A draft redacts with a rule that is not in force");
      if (!(hit.start < hit.end)) invalid("A draft reports a hit that covers no characters");
    }
  }
  for (const hit of draft.hits) {
    if (!documents.has(hit.documentId)) invalid("A hit is filed under a document the draft does not carry");
    if (!inForce.has(hit.ruleId)) invalid("A draft carries a hit of a rule that is not in force");
  }
  const counted = /* @__PURE__ */ new Map();
  for (const entry of draft.byMaterial) {
    if (counted.has(entry.documentId)) invalid("A draft counts a material twice");
    counted.set(entry.documentId, entry);
    const document2 = documents.get(entry.documentId);
    if (document2 === void 0) invalid("A draft counts a material it does not carry");
    else {
      const mine = draft.hits.filter((hit) => hit.documentId === entry.documentId);
      if (entry.hitCount !== mine.length) invalid("A draft's per-material count is not that material's hits");
      const characters2 = mine.reduce((total, hit) => total + (hit.end - hit.start), 0);
      if (entry.redactedCharacterCount !== characters2)
        invalid("A draft's per-material character count is not what its hits cover");
    }
  }
  for (const document2 of draft.documents)
    if (!counted.has(document2.documentId))
      invalid("A draft that leaves a material out of its own account is a smaller case than it is");
  const stats = draft.stats;
  if (stats.ruleCount !== draft.rules.length) invalid("The rule count is not the rules that were listed");
  if (stats.inForceCount !== inForce.size) invalid("The in-force count is not the rules still standing");
  if (stats.revokedCount !== stats.ruleCount - stats.inForceCount)
    invalid("The withdrawn rules are the ones that are not in force, and there are no others");
  if (stats.replacedRuleCount !== stats.inForceCount) invalid("Only a rule in force replaces anything");
  if (stats.hitCount !== draft.hits.length) invalid("The hit count is not the hits that were listed");
  if (stats.replacedHitCount !== draft.hits.length) invalid("Every hit of a rule in force is replaced");
  if (stats.tokenCount !== draft.hits.length) invalid("One token per hit, and one hit per token");
  const characters = draft.hits.reduce((total, hit) => total + (hit.end - hit.start), 0);
  if (stats.redactedCharacterCount !== characters) invalid("The character count is not what the hits cover");
  if (stats.draftLength !== draft.documents.reduce((total, document2) => total + document2.length, 0))
    invalid("The draft length is not the lengths of the documents");
  if (stats.plainCharacterCount !== draft.documents.reduce((total, document2) => total + document2.plainCharacterCount, 0))
    invalid("The plain characters are not the documents' own");
  if (stats.affectedMaterialCount !== draft.documents.length)
    invalid("Every material of the case is in the draft, whether or not a rule reached it");
  if (stats.ruleCount !== rules.size) invalid("The count of rules is not the number of rules");
});
function manualHitSegments(paragraphs, start, end) {
  const segments = [];
  for (const paragraph of paragraphs) {
    const low = Math.max(start, paragraph.textStart);
    const high = Math.min(end, paragraph.textStart + paragraph.length);
    if (low < high) segments.push({ paragraphIndex: paragraph.index, start: low, end: high });
  }
  return segments;
}
function manualPagesOf(pages, start, end) {
  if (pages === null) return [];
  return pages.filter((page2) => page2.start < end && start < page2.end).map((page2) => page2.page);
}
function manualReachOf(plan) {
  const byMaterial = plan.materials.map((material2) => ({
    documentId: material2.documentId,
    characters: material2.hits.reduce((total, hit) => total + (hit.end - hit.start), 0)
  }));
  return { total: byMaterial.reduce((total, entry) => total + entry.characters, 0), byMaterial };
}
strictObject({
  schemaVersion: literal(1),
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  scopes: array(sensitiveManualScopeSchema).min(1),
  scopeLabels: array(string().min(2)).length(SENSITIVE_MANUAL_SCOPES.length),
  thisScope: literal(SENSITIVE_MANUAL_THIS_SCOPE),
  afterScope: literal(SENSITIVE_MANUAL_AFTER_SCOPE),
  allScope: literal(SENSITIVE_MANUAL_ALL_SCOPE),
  recordKinds: array(sensitiveManualRecordKindSchema).min(1),
  addKind: literal(SENSITIVE_MANUAL_ADD_KIND),
  revokeKind: literal(SENSITIVE_MANUAL_REVOKE_KIND),
  requestKeys: array(string().min(1)).min(1),
  planKeys: array(string().min(1)).min(1),
  selectionKeys: array(string().min(1)).min(1),
  tokenKeys: array(string().min(1)).min(1),
  materialKeys: array(string().min(1)).min(1),
  paragraphKeys: array(string().min(1)).min(1),
  pageKeys: array(string().min(1)).min(1),
  segmentKeys: array(string().min(1)).min(1),
  hitKeys: array(string().min(1)).min(1),
  subsumedKeys: array(string().min(1)).min(1),
  byMaterialKeys: array(string().min(1)).min(1),
  planStatsKeys: array(string().min(1)).min(1),
  recordKeys: array(string().min(1)).min(1),
  journalKeys: array(string().min(1)).min(1),
  draftKeys: array(string().min(1)).min(1),
  pieceKeys: array(string().min(1)).min(1),
  draftDocumentKeys: array(string().min(1)).min(1),
  draftRuleKeys: array(string().min(1)).min(1),
  draftHitKeys: array(string().min(1)).min(1),
  draftStatsKeys: array(string().min(1)).min(1),
  maxRules: literal(SENSITIVE_MANUAL_MAX_RULES),
  maxHitsPerRule: literal(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  maxSelectionLength: literal(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  maxDocuments: literal(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  maxActor: literal(SENSITIVE_MANUAL_MAX_ACTOR),
  maxSalt: literal(SENSITIVE_MANUAL_MAX_SALT),
  tokenPattern: literal(SENSITIVE_MANUAL_TOKEN_PATTERN),
  atPattern: literal(SENSITIVE_MANUAL_AT_PATTERN),
  ruleIdPattern: literal(SENSITIVE_MANUAL_RULE_ID_PATTERN),
  guardCodes: array(sensitiveManualCodeSchema).min(1),
  codes: array(sensitiveManualCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.scopes, SENSITIVE_MANUAL_SCOPES)) invalid("The pin omits a scope");
  if (!same(contract.scopeLabels, SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope])))
    invalid("The pin's labels are not the labels of the scopes it lists");
  if (!same(contract.recordKinds, SENSITIVE_MANUAL_RECORD_KINDS)) invalid("The pin omits a kind of record");
  if (!same(contract.codes, sensitiveManualCodeSchema.options)) invalid("The pin omits a refusal code");
  if (!same(contract.guardCodes, SENSITIVE_MANUAL_GUARD_CODES))
    invalid("The pin disagrees about which refusals are guards");
  if (!contract.guardCodes.every((code) => sensitiveManualCodeSchema.options.includes(code)))
    invalid("A guard that is not a code is not a guard");
  if (contract.guardCodes.length >= contract.codes.length)
    invalid('If every refusal were a guard, "no well-formed case raises one" would say nothing');
  const tuples = [
    [contract.requestKeys, SENSITIVE_MANUAL_REQUEST_KEYS],
    [contract.planKeys, SENSITIVE_MANUAL_PLAN_KEYS],
    [contract.selectionKeys, SENSITIVE_MANUAL_SELECTION_KEYS],
    [contract.tokenKeys, SENSITIVE_MANUAL_TOKEN_KEYS],
    [contract.materialKeys, SENSITIVE_MANUAL_MATERIAL_KEYS],
    [contract.paragraphKeys, SENSITIVE_MANUAL_PARAGRAPH_KEYS],
    [contract.pageKeys, SENSITIVE_MANUAL_PAGE_KEYS],
    [contract.segmentKeys, SENSITIVE_MANUAL_SEGMENT_KEYS],
    [contract.hitKeys, SENSITIVE_MANUAL_HIT_KEYS],
    [contract.subsumedKeys, SENSITIVE_MANUAL_SUBSUMED_KEYS],
    [contract.byMaterialKeys, SENSITIVE_MANUAL_BY_MATERIAL_KEYS],
    [contract.planStatsKeys, SENSITIVE_MANUAL_PLAN_STATS_KEYS],
    [contract.recordKeys, SENSITIVE_MANUAL_RECORD_KEYS],
    [contract.journalKeys, SENSITIVE_MANUAL_JOURNAL_KEYS],
    [contract.draftKeys, SENSITIVE_MANUAL_DRAFT_KEYS],
    [contract.pieceKeys, SENSITIVE_MANUAL_PIECE_KEYS],
    [contract.draftDocumentKeys, SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS],
    [contract.draftRuleKeys, SENSITIVE_MANUAL_DRAFT_RULE_KEYS],
    [contract.draftHitKeys, SENSITIVE_MANUAL_DRAFT_HIT_KEYS],
    [contract.draftStatsKeys, SENSITIVE_MANUAL_DRAFT_STATS_KEYS]
  ];
  if (!tuples.every(([pinned, declared]) => same(pinned, declared)))
    invalid("A key tuple in the pin is not the shape it describes");
});
({
  scopes: [...SENSITIVE_MANUAL_SCOPES],
  scopeLabels: SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope]),
  recordKinds: [...SENSITIVE_MANUAL_RECORD_KINDS],
  requestKeys: [...SENSITIVE_MANUAL_REQUEST_KEYS],
  planKeys: [...SENSITIVE_MANUAL_PLAN_KEYS],
  selectionKeys: [...SENSITIVE_MANUAL_SELECTION_KEYS],
  tokenKeys: [...SENSITIVE_MANUAL_TOKEN_KEYS],
  materialKeys: [...SENSITIVE_MANUAL_MATERIAL_KEYS],
  paragraphKeys: [...SENSITIVE_MANUAL_PARAGRAPH_KEYS],
  pageKeys: [...SENSITIVE_MANUAL_PAGE_KEYS],
  segmentKeys: [...SENSITIVE_MANUAL_SEGMENT_KEYS],
  hitKeys: [...SENSITIVE_MANUAL_HIT_KEYS],
  subsumedKeys: [...SENSITIVE_MANUAL_SUBSUMED_KEYS],
  byMaterialKeys: [...SENSITIVE_MANUAL_BY_MATERIAL_KEYS],
  planStatsKeys: [...SENSITIVE_MANUAL_PLAN_STATS_KEYS],
  recordKeys: [...SENSITIVE_MANUAL_RECORD_KEYS],
  journalKeys: [...SENSITIVE_MANUAL_JOURNAL_KEYS],
  draftKeys: [...SENSITIVE_MANUAL_DRAFT_KEYS],
  pieceKeys: [...SENSITIVE_MANUAL_PIECE_KEYS],
  draftDocumentKeys: [...SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS],
  draftRuleKeys: [...SENSITIVE_MANUAL_DRAFT_RULE_KEYS],
  draftHitKeys: [...SENSITIVE_MANUAL_DRAFT_HIT_KEYS],
  draftStatsKeys: [...SENSITIVE_MANUAL_DRAFT_STATS_KEYS],
  guardCodes: [...SENSITIVE_MANUAL_GUARD_CODES]
});
const SENSITIVE_REGIONS_VERSION = "sensitive-regions-v1";
const SENSITIVE_REGION_FILL = [0, 0, 0, 255];
const SENSITIVE_REGION_MAX_PAGES = 20;
const SENSITIVE_REGION_MAX_SIDE = 2400;
const SENSITIVE_REGION_MAX_PIXELS = 1e6;
const SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE = 2e3;
const SENSITIVE_REGION_MAX_DOCUMENTS = 64;
const SENSITIVE_REGION_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const SENSITIVE_REGION_MAX_TEXT = 1e6;
const SENSITIVE_REGION_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const SENSITIVE_REGION_BLOCK_ID_PATTERN = "p\\d{4}-b\\d{4}\\Z";
const sensitiveRegionMessages = Object.freeze({
  SENSITIVE_REGION_INPUT_INVALID: "图片区域输入无效（材料、页面、区块或图片不符合契约），未给出坐标。",
  SENSITIVE_REGION_DOCUMENT_UNKNOWN: "输入指向本案不存在的材料，拒绝按残缺的材料作答。",
  SENSITIVE_REGION_TEXT_MISMATCH: "识别文本与区块不一致，坐标会落在错误的位置，拒绝作答。",
  SENSITIVE_REGION_SPAN_SPLIT: "发现跨过了两个识别区块，一个矩形无法同时盖住两处，拒绝作答。",
  SENSITIVE_REGION_KEEP_MASK_CONFLICT: "同一识别区块既有明确保留的文字又有需要遮挡的内容；缺少词级坐标，拒绝遮住保留像素。",
  SENSITIVE_REGION_REGION_STALE: "遮框计划与当前图片或回执不符，拒绝按旧计划涂改这张图片。",
  SENSITIVE_REGION_AGENT_UNPUBLISHABLE: "本案仍有未定论的发现，发布稿会保留原文，因此不产出任何输出图片。",
  SENSITIVE_REGION_IMAGE_UNCHANGED: "遮框存在但没有任何像素被改变：文字已改而图片未改，属于本层必须拒绝的最严重情形。",
  SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED: "遮框之外的像素被改动，拒绝对未展示的区域动手。"
});
const SENSITIVE_REGION_GUARD_CODES = [
  "SENSITIVE_REGION_IMAGE_UNCHANGED",
  "SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED"
];
const sensitiveRegionCodeSchema = _enum(
  Object.keys(sensitiveRegionMessages)
);
const sha$3 = string().regex(/^[a-f0-9]{64}$/);
const coordinate$1 = number().int().min(0).max(SENSITIVE_REGION_MAX_SIDE);
const bboxSchema = tuple([coordinate$1, coordinate$1, coordinate$1, coordinate$1]);
const blockIdSchema = string().regex(/^p\d{4}-b\d{4}$/);
const sensitiveRegionRowIdSchema = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const sensitiveRegionMentionIdSchema = string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const sensitiveRegionDocumentIdSchema = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/);
const sensitiveRegionTokenSchema = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const sensitiveRegionFillSchema = array(number().int().min(0).max(255)).length(4);
const offsetSchema = number().int().min(0).max(SENSITIVE_REGION_MAX_TEXT);
const byteLengthSchema = number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES);
const imageBase64Schema = string().min(4).max(Math.ceil(SENSITIVE_REGION_MAX_OUTPUT_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/).startsWith("iVBORw0KGgo");
const sensitiveRegionBlockSchema = strictObject({
  blockId: blockIdSchema,
  bbox: bboxSchema,
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  textStart: offsetSchema,
  rowIds: array(sensitiveRegionRowIdSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
}).superRefine((block2, ctx) => {
  if (degenerate(block2.bbox))
    ctx.addIssue({ code: "custom", message: "A degenerate block describes no pixels" });
});
const sensitiveRegionBoxSchema = strictObject({
  blockId: blockIdSchema,
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  bbox: bboxSchema,
  fill: sensitiveRegionFillSchema,
  rowIds: array(sensitiveRegionRowIdSchema).min(1).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
}).superRefine((box2, ctx) => {
  if (degenerate(box2.bbox))
    ctx.addIssue({ code: "custom", message: "A degenerate box describes no pixels" });
});
const sensitiveRegionOccurrenceSchema = strictObject({
  rowId: sensitiveRegionRowIdSchema,
  mentionId: sensitiveRegionMentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  risk: _enum(SENSITIVE_REVIEW_RISKS),
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  token: sensitiveRegionTokenSchema.nullable(),
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  blockId: blockIdSchema,
  ocrStart: offsetSchema,
  ocrEnd: offsetSchema,
  bbox: bboxSchema,
  placed: boolean()
});
const sensitiveRegionOutputSchema = strictObject({
  outputSha256: sha$3,
  bytes: byteLengthSchema,
  image: imageBase64Schema,
  boxCount: number().int().min(0).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  boxPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  changedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  filledPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  outsideChangedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  inputPixelSha256: sha$3,
  outputPixelSha256: sha$3,
  reencoded: boolean()
});
const sensitiveRegionPageSchema = strictObject({
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  width: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  // 2 and 6 in PNG's own numbering: truecolour, with or without alpha.  A
  // palette or greyscale page is refused by the reader rather than converted, so
  // a four-byte fill is the widest thing this layer ever writes and a three-byte
  // one is the narrowest.
  channels: union([literal(3), literal(4)]),
  imageSha256: sha$3,
  blocks: array(sensitiveRegionBlockSchema).min(1).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  boxes: array(sensitiveRegionBoxSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  occurrences: array(sensitiveRegionOccurrenceSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  output: sensitiveRegionOutputSchema.nullable(),
  refusalCode: sensitiveRegionCodeSchema.nullable()
});
const sensitiveRegionMaterialSchema = strictObject({
  documentId: sensitiveRegionDocumentIdSchema,
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  pages: array(sensitiveRegionPageSchema).min(1).max(SENSITIVE_REGION_MAX_PAGES)
});
const sensitiveRegionStatsSchema = strictObject({
  materialCount: number().int().min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  pageCount: number().int().min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  blockCount: number().int().min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES * SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  occurrenceCount: number().int().min(0).max(2e4),
  placedOccurrenceCount: number().int().min(0).max(2e4),
  blockingCount: number().int().min(0).max(2e4),
  boxCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES * SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  coveredOccurrenceCount: number().int().min(0).max(2e4),
  plannedBoxPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  outputPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  paintedPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  unchangedPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  refusedPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  boxPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  changedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  filledPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  outsideChangedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS)
});
const regionPlanPageSchema = sensitiveRegionPageSchema.omit({ output: true, refusalCode: true });
const regionPlanMaterialSchema = strictObject({
  documentId: sensitiveRegionDocumentIdSchema,
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  pages: array(regionPlanPageSchema).min(1).max(SENSITIVE_REGION_MAX_PAGES)
});
const regionPlanStatsSchema = sensitiveRegionStatsSchema.pick({
  materialCount: true,
  pageCount: true,
  blockCount: true,
  occurrenceCount: true,
  placedOccurrenceCount: true,
  blockingCount: true,
  boxCount: true,
  coveredOccurrenceCount: true,
  plannedBoxPixelCount: true
});
const sensitiveRegionPlanSchema = strictObject({
  regionVersion: literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  publishable: boolean(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
  blockingRowIds: array(sensitiveRegionRowIdSchema).max(2e4),
  materials: array(regionPlanMaterialSchema).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  regionDigest: sha$3,
  stats: regionPlanStatsSchema
}).superRefine((plan, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (plan.publishable !== (plan.blockingRowIds.length === 0) || plan.publishable !== (plan.refusalCode === null)) invalid("The blocking rows decide publishability");
  const pages = plan.materials.flatMap((material2) => material2.pages);
  const blocks = pages.flatMap((page2) => page2.blocks);
  const boxes = pages.flatMap((page2) => page2.boxes);
  const occurrences = pages.flatMap((page2) => page2.occurrences);
  if (plan.stats.materialCount !== plan.materials.length || plan.stats.pageCount !== pages.length || plan.stats.blockCount !== blocks.length || plan.stats.boxCount !== boxes.length || plan.stats.occurrenceCount !== occurrences.length || plan.stats.placedOccurrenceCount !== occurrences.filter((row) => row.placed).length || plan.stats.blockingCount !== plan.blockingRowIds.length || plan.stats.coveredOccurrenceCount !== boxes.reduce((sum, box2) => sum + box2.rowIds.length, 0) || plan.stats.plannedBoxPixelCount !== boxes.reduce((sum, box2) => sum + (box2.bbox[2] - box2.bbox[0]) * (box2.bbox[3] - box2.bbox[1]), 0))
    invalid("The region counts must describe the boxes and occurrences returned");
  for (const page2 of pages) {
    const byId = new Map(page2.blocks.map((block2) => [block2.blockId, block2]));
    for (const box2 of page2.boxes) {
      const block2 = byId.get(box2.blockId);
      if (!block2 || box2.page !== page2.page || box2.bbox.join() !== block2.bbox.join() || box2.fill.join() !== plan.fill.join()) invalid("A box must cover its own recognised block");
    }
  }
});
function bboxArea(bbox2) {
  return (bbox2[2] - bbox2[0]) * (bbox2[3] - bbox2[1]);
}
function degenerate(bbox2) {
  return bbox2[0] >= bbox2[2] || bbox2[1] >= bbox2[3];
}
function overlaps(left, right) {
  return left[0] < right[2] && right[0] < left[2] && left[1] < right[3] && right[1] < left[3];
}
strictObject({
  regionVersion: literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  publishable: boolean(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
  blockingRowIds: array(sensitiveRegionRowIdSchema).max(2e4),
  materials: array(sensitiveRegionMaterialSchema).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  regionDigest: sha$3,
  stats: sensitiveRegionStatsSchema
}).superRefine((preview, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (preview.publishable !== (preview.refusalCode === null))
    invalid("A document that can be published carries no refusal, and one that cannot carries it");
  if (preview.publishable !== (preview.blockingRowIds.length === 0))
    invalid("A document is publishable exactly when nothing is blocking it");
  if (!preview.publishable && preview.refusalCode !== "SENSITIVE_REGION_AGENT_UNPUBLISHABLE")
    invalid("The only reason a page is withheld here is an unresolved case");
  if (new Set(preview.blockingRowIds).size !== preview.blockingRowIds.length)
    invalid("A row is named once, however often it was listed");
  if (preview.fill.join() !== SENSITIVE_REGION_FILL.join())
    invalid("The whole document is covered in the declared fill, not in a per-page colour");
  if (preview.fill[3] !== 255)
    invalid("A translucent fill leaves the value legible under the box");
  const totals = {
    boxCount: 0,
    covered: 0,
    occurrences: 0,
    placed: 0,
    blocks: 0,
    plannedBoxPixelCount: 0,
    outputPageCount: 0,
    paintedPageCount: 0,
    unchangedPageCount: 0,
    refusedPageCount: 0,
    boxPixelCount: 0,
    changedPixelCount: 0,
    filledPixelCount: 0,
    outsideChangedPixelCount: 0,
    pageCount: 0
  };
  const documents = /* @__PURE__ */ new Set();
  for (const material2 of preview.materials) {
    if (documents.has(material2.documentId)) invalid("Two materials share one document id");
    documents.add(material2.documentId);
    let cursor = 0;
    for (const page2 of material2.pages)
      for (const block2 of page2.blocks) {
        if (block2.textStart !== cursor)
          invalid("A block does not begin where the block before it ended");
        if (material2.text.slice(block2.textStart, block2.textStart + block2.text.length) !== block2.text)
          invalid("A block is not the recognised text at the place it says it is");
        cursor += block2.text.length + 1;
      }
    if (cursor - 1 !== material2.text.length)
      invalid("The recognised text is not its blocks read in order");
    if ([...material2.text].length !== material2.text.length)
      invalid("A character outside the basic plane has no single index in both languages");
    material2.pages.forEach((page2, index) => {
      totals.pageCount += 1;
      if (page2.page !== index + 1) invalid("Pages are numbered by their place in the material");
      if (page2.width * page2.height > SENSITIVE_REGION_MAX_PIXELS)
        invalid("A page larger than the pixel ceiling is not one this layer will decode");
      const blockIds = /* @__PURE__ */ new Map();
      const blocksById = /* @__PURE__ */ new Map();
      for (const block2 of page2.blocks) {
        totals.blocks += 1;
        if (blockIds.has(block2.blockId)) invalid("Two blocks on one page share an id");
        if (!block2.blockId.startsWith(`p${String(page2.page).padStart(4, "0")}-`))
          invalid("A block is not named after the page it is on");
        if (degenerate(block2.bbox)) invalid("A degenerate block describes no pixels");
        if (block2.bbox[2] > page2.width || block2.bbox[3] > page2.height)
          invalid("A block outside its own page describes a different picture");
        blockIds.set(block2.blockId, block2.bbox);
        blocksById.set(block2.blockId, block2);
      }
      for (const first of page2.blocks)
        for (const second of page2.blocks)
          if (first !== second && overlaps(first.bbox, second.bbox))
            invalid("Overlapping blocks make the painted area depend on the order they were painted");
      const boxes = /* @__PURE__ */ new Map();
      for (const box2 of page2.boxes) {
        totals.boxCount += 1;
        totals.plannedBoxPixelCount += bboxArea(box2.bbox);
        if (box2.page !== page2.page) invalid("A box is filed on a page it is not on");
        if (boxes.has(box2.blockId)) invalid("One block needs one box, not two");
        const blockBbox = blockIds.get(box2.blockId);
        if (blockBbox === void 0) invalid("A box must be a recognised block");
        else if (blockBbox.join() !== box2.bbox.join())
          invalid("The box is not the rectangle of the block it names");
        if (degenerate(box2.bbox)) invalid("A degenerate box would make the fill a claim about nothing");
        if (box2.bbox[2] > page2.width || box2.bbox[3] > page2.height)
          invalid("A box outside its own page cannot be painted");
        if (box2.fill.join() !== preview.fill.join())
          invalid("Every box is painted in the document fill");
        if (new Set(box2.rowIds).size !== box2.rowIds.length)
          invalid("A box names an occurrence once");
        boxes.set(box2.blockId, box2);
      }
      for (const first of page2.boxes)
        for (const second of page2.boxes)
          if (first !== second && overlaps(first.bbox, second.bbox))
            invalid("Two boxes over the same pixels are not two redactions");
      const named = /* @__PURE__ */ new Map();
      for (const occurrence of page2.occurrences) {
        totals.occurrences += 1;
        if (occurrence.placed) totals.placed += 1;
        if (occurrence.page !== page2.page) invalid("An occurrence is filed on a page it is not on");
        if (occurrence.placed !== (occurrence.token !== null))
          invalid("An occurrence with no proposed replacement cannot have been placed");
        if (material2.text.slice(occurrence.ocrStart, occurrence.ocrEnd) !== occurrence.text)
          invalid("The coordinates do not point at the value they claim to describe");
        const block2 = blockIds.get(occurrence.blockId);
        const owner = blocksById.get(occurrence.blockId);
        if (block2 === void 0 || owner === void 0)
          invalid("An occurrence must sit in a recognised block");
        else if (block2.join() !== occurrence.bbox.join())
          invalid("The occurrence claims a rectangle its block does not have");
        else if (occurrence.ocrStart < owner.textStart || occurrence.ocrEnd > owner.textStart + owner.text.length)
          invalid("An occurrence sits outside the block it is filed under");
        const box2 = boxes.get(occurrence.blockId);
        if (box2 === void 0) invalid("Every occurrence is covered by the box over its block");
        else if (!box2.rowIds.includes(occurrence.rowId))
          invalid("The box over the block does not name the occurrence it covers");
        else if (named.has(occurrence.rowId)) invalid("An occurrence is covered twice");
        else named.set(occurrence.rowId, occurrence.blockId);
        const elsewhere = [...boxes.values()].find((other) => other.rowIds.includes(occurrence.rowId));
        if (elsewhere !== void 0 && elsewhere.blockId !== occurrence.blockId)
          invalid("An occurrence is named by a box over another block");
      }
      for (const box2 of page2.boxes) totals.covered += box2.rowIds.length;
      const output = page2.output;
      if (output === null) {
        totals.refusedPageCount += 1;
        if (page2.refusalCode !== "SENSITIVE_REGION_AGENT_UNPUBLISHABLE")
          invalid("A page with no output is withheld for one reason only");
      } else {
        totals.outputPageCount += 1;
        if (page2.refusalCode !== null) invalid("A page with an output carries no refusal");
        if (output.boxCount !== page2.boxes.length)
          invalid("The render counted a different number of boxes than the page holds");
        if (output.boxCount > 0 !== (output.inputPixelSha256 !== output.outputPixelSha256))
          invalid("The pixels moved exactly when there was a box to paint");
        if (output.boxCount > 0 !== output.reencoded)
          invalid("A page is re-encoded exactly when it was painted");
        if (output.boxCount > 0 !== (output.outputSha256 !== page2.imageSha256))
          invalid("The file digest and the boxes disagree about whether the picture changed");
        if (output.filledPixelCount !== output.boxPixelCount)
          invalid("The fill did not cover every pixel of every box");
        if (output.changedPixelCount > output.boxPixelCount)
          invalid("More pixels changed than there were pixels inside the boxes");
        if (output.changedPixelCount > 0 !== output.boxCount > 0)
          invalid("A box that changed no pixel is a value the picture still shows");
        if (output.boxPixelCount !== page2.boxes.reduce((sum, box2) => sum + bboxArea(box2.bbox), 0))
          invalid("The painted area is the sum of the box areas");
        if (output.outsideChangedPixelCount !== 0)
          invalid("A box may not be a licence to touch the pixels around it");
        totals.paintedPageCount += output.boxCount > 0 ? 1 : 0;
        totals.unchangedPageCount += output.boxCount > 0 ? 0 : 1;
        totals.boxPixelCount += output.boxPixelCount;
        totals.changedPixelCount += output.changedPixelCount;
        totals.filledPixelCount += output.filledPixelCount;
        totals.outsideChangedPixelCount += output.outsideChangedPixelCount;
      }
    });
  }
  const stats = preview.stats;
  for (const [key, value] of [
    ["materialCount", preview.materials.length],
    ["pageCount", totals.pageCount],
    ["blockCount", totals.blocks],
    ["occurrenceCount", totals.occurrences],
    ["placedOccurrenceCount", totals.placed],
    ["blockingCount", preview.blockingRowIds.length],
    ["boxCount", totals.boxCount],
    ["coveredOccurrenceCount", totals.covered],
    ["plannedBoxPixelCount", totals.plannedBoxPixelCount],
    ["outputPageCount", totals.outputPageCount],
    ["paintedPageCount", totals.paintedPageCount],
    ["unchangedPageCount", totals.unchangedPageCount],
    ["refusedPageCount", totals.refusedPageCount],
    ["boxPixelCount", totals.boxPixelCount],
    ["changedPixelCount", totals.changedPixelCount],
    ["filledPixelCount", totals.filledPixelCount],
    ["outsideChangedPixelCount", totals.outsideChangedPixelCount]
  ])
    if (stats[key] !== value) invalid(`The statistic ${key} disagrees with the contents it counts`);
  if (stats.coveredOccurrenceCount !== stats.occurrenceCount)
    invalid("An occurrence with no box is a value the picture still shows");
  if (totals.outputPageCount + totals.refusedPageCount !== totals.pageCount)
    invalid("Every page is either produced or withheld");
  if (totals.paintedPageCount + totals.unchangedPageCount !== totals.outputPageCount)
    invalid("Every produced page either was painted or was handed back untouched");
  if (!preview.publishable && stats.outputPageCount !== 0)
    invalid("A case that cannot be published produces no page");
  const wantedArea = preview.materials.reduce((sum, material2) => sum + material2.pages.reduce((pageSum, page2) => pageSum + page2.boxes.reduce((boxSum, box2) => boxSum + bboxArea(box2.bbox), 0), 0), 0);
  if (stats.plannedBoxPixelCount !== wantedArea)
    invalid("The planned area is not the area of the boxes that were planned");
  if (stats.plannedBoxPixelCount < stats.boxPixelCount)
    invalid("More pixels were painted than were planned to be painted");
  if (preview.publishable && stats.plannedBoxPixelCount !== stats.boxPixelCount)
    invalid("A publishable document paints every box it planned");
  if (preview.publishable && stats.refusedPageCount !== 0)
    invalid("A publishable document withholds no page");
});
function regionBoxRect(bbox2, width, height) {
  if (!(width > 0) || !(height > 0) || bbox2.length !== 4 || degenerate(bbox2))
    throw new SensitiveRegionError();
  const permille = (value, span) => Math.round(1e3 * value / span);
  return {
    leftPermille: permille(bbox2[0], width),
    topPermille: permille(bbox2[1], height),
    widthPermille: permille(bbox2[2] - bbox2[0], width),
    heightPermille: permille(bbox2[3] - bbox2[1], height)
  };
}
strictObject({
  schemaVersion: literal(1),
  regionVersion: literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  codes: array(sensitiveRegionCodeSchema).min(1),
  guardCodes: array(sensitiveRegionCodeSchema).min(1),
  maxPages: literal(SENSITIVE_REGION_MAX_PAGES),
  maxSide: literal(SENSITIVE_REGION_MAX_SIDE),
  maxPixels: literal(SENSITIVE_REGION_MAX_PIXELS),
  maxBlocksPerPage: literal(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  maxDocuments: literal(SENSITIVE_REGION_MAX_DOCUMENTS),
  maxImageBytes: literal(SENSITIVE_REGION_MAX_IMAGE_BYTES),
  maxText: literal(SENSITIVE_REGION_MAX_TEXT),
  // Pinned as a literal rather than checked for being a string: a pin that only
  // asked "is this text" would let the engine's pattern and the validator's drift
  // apart while both still parsed.
  blockIdPattern: literal(SENSITIVE_REGION_BLOCK_ID_PATTERN),
  categoryIds: array(sensitiveCategoryIdSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.codes, sensitiveRegionCodeSchema.options))
    invalid("The pin omits a refusal code");
  if (!same(contract.guardCodes, SENSITIVE_REGION_GUARD_CODES))
    invalid("The pin disagrees about which refusals are guards");
  if (!same(contract.categoryIds, sensitiveCategoryIdSchema.options))
    invalid("The pin omits a category, or names one resolution does not know");
  if (!contract.guardCodes.every((code) => sensitiveRegionCodeSchema.options.includes(code)))
    invalid("A guard that is not a code is not a guard");
  if (contract.guardCodes.length >= contract.codes.length)
    invalid('If every refusal were a guard, "no well-formed case raises one" would say nothing');
  if (contract.fill.join() !== SENSITIVE_REGION_FILL.join())
    invalid("The fill is not the declared one");
});
({
  guardCodes: [...SENSITIVE_REGION_GUARD_CODES],
  categoryIds: [...sensitiveCategoryIdSchema.options]
});
class SensitiveRegionError extends Error {
  constructor(code = "SENSITIVE_REGION_INPUT_INVALID") {
    super(sensitiveRegionMessages[code]);
    this.name = "SensitiveRegionError";
    this.code = code;
  }
}
const FINAL_REGIONS_VERSION = "sensitive-final-regions-v1";
const sha$2 = string().regex(/^[0-9a-f]{64}$/);
const docId = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const rowId = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const ruleId = string().regex(/^rule-\d{6}$/);
const blockId = string().regex(/^p\d{4}-b\d{4}$/);
const coordinate = number().int().min(0).max(SENSITIVE_REGION_MAX_SIDE);
const bbox = tuple([coordinate, coordinate, coordinate, coordinate]);
const fill = tuple([literal(0), literal(0), literal(0), literal(255)]);
const box = strictObject({
  blockId,
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  bbox,
  fill,
  rowIds: array(rowId).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  ruleIds: array(ruleId).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
}).refine(
  (value) => value.rowIds.length + value.ruleIds.length > 0,
  "A final box must name a standing decision or manual rule"
);
const page$1 = strictObject({
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  width: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  imageSha256: sha$2,
  boxes: array(box).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
});
const material = strictObject({
  documentId: docId,
  pages: array(page$1).min(1).max(SENSITIVE_REGION_MAX_PAGES)
});
const finalRegionPlanSchema = strictObject({
  finalRegionVersion: literal(FINAL_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  sourceDigest: sha$2,
  resolutionDigest: sha$2,
  decisionDigest: sha$2,
  manualDigest: sha$2,
  contextDigest: sha$2,
  planDigest: sha$2,
  fill,
  publishable: boolean(),
  blockers: array(_enum(["UNRESOLVED_CONFLICT", "UNDECIDED"])).max(2),
  materials: array(material).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS)
}).superRefine((value, ctx) => {
  const issue = (message) => ctx.addIssue({ code: "custom", message });
  if (value.publishable !== (value.blockers.length === 0) || new Set(value.blockers).size !== value.blockers.length)
    issue("Blockers and publishability disagree");
  const documents = /* @__PURE__ */ new Set();
  for (const item of value.materials) {
    if (documents.has(item.documentId)) issue("Duplicate document");
    documents.add(item.documentId);
    for (const [index, onePage] of item.pages.entries()) {
      if (onePage.page !== index + 1 || onePage.width * onePage.height > SENSITIVE_REGION_MAX_PIXELS)
        issue("Invalid page sequence or geometry");
      const blocks = /* @__PURE__ */ new Set();
      for (const oneBox of onePage.boxes) {
        const [left, top, right, bottom] = oneBox.bbox;
        if (oneBox.page !== onePage.page || !oneBox.blockId.startsWith(`p${String(onePage.page).padStart(4, "0")}-`) || left >= right || top >= bottom || right > onePage.width || bottom > onePage.height)
          issue("Box is outside its OCR page");
        if (blocks.has(oneBox.blockId)) issue("Duplicate OCR block box");
        blocks.add(oneBox.blockId);
        if (new Set(oneBox.rowIds).size !== oneBox.rowIds.length || new Set(oneBox.ruleIds).size !== oneBox.ruleIds.length)
          issue("Duplicate box origin");
      }
    }
  }
});
const sha$1 = string().regex(/^[0-9a-f]{64}$/);
const documentId = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const page = number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES);
const count = number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS * 2e3);
const workerPageBase = strictObject({
  documentId,
  page,
  name: string().regex(/^page-\d{4}-\d{4}\.png$/),
  bytes: number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES),
  sha256: sha$1,
  boxCount: number().int().min(0).max(2e3),
  boxPixelCount: count,
  changedPixelCount: count,
  filledPixelCount: count,
  outsideChangedPixelCount: literal(0),
  inputPixelSha256: sha$1,
  outputPixelSha256: sha$1,
  reencoded: boolean()
});
const checkPaintStats = (value, context) => {
  if (value.boxCount > 0 !== value.reencoded || value.boxCount > 0 !== value.changedPixelCount > 0 || value.changedPixelCount > value.boxPixelCount || value.filledPixelCount !== value.boxPixelCount || value.boxCount === 0 && value.inputPixelSha256 !== value.outputPixelSha256 || value.boxCount > 0 && value.inputPixelSha256 === value.outputPixelSha256)
    context.addIssue({ code: "custom", message: "Paint statistics disagree" });
};
const workerPage = workerPageBase.superRefine(checkPaintStats);
strictObject({
  planDigest: sha$1,
  contextDigest: sha$1,
  pages: array(workerPage).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES)
});
const manifestPage = workerPageBase.omit({ name: true }).extend({
  width: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  sourceSha256: sha$1
}).superRefine(checkPaintStats);
const regionManifestSchema = strictObject({
  version: literal("region-manifest-v1"),
  workspaceId: uuidSchema,
  planDigest: sha$1,
  contextDigest: sha$1,
  pages: array(manifestPage).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  renderDigest: sha$1
});
const regionRenderResultSchema = regionManifestSchema.omit({ version: true, workspaceId: true });
const regionPageResultSchema = strictObject({
  documentId,
  page,
  renderDigest: sha$1,
  sha256: sha$1,
  bytes: number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES),
  image: string().min(1).max(Math.ceil(SENSITIVE_REGION_MAX_OUTPUT_BYTES / 3) * 4)
});
const REVIEW_READINESS_BLOCKERS = [
  "POLICY_SCAN_STALE",
  "SCAN_RESOLUTION_STALE",
  "OCR_SOURCE_CHANGED",
  "MANUAL_SPAN_SPLIT",
  "UNRESOLVED_CONFLICT",
  "UNDECIDED",
  "PREVIEW_NOT_CONFIRMED",
  "PREVIEW_STALE",
  "IMAGE_NOT_RENDERED",
  "IMAGE_STALE"
];
const reviewReadinessBlockerSchema = _enum(REVIEW_READINESS_BLOCKERS);
const sha = string().regex(/^[a-f0-9]{64}$/);
const reviewReadinessSchema = strictObject({
  ready: boolean(),
  contextDigest: sha,
  previewDigest: sha,
  renderDigest: sha.nullable(),
  blockers: array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length)
}).superRefine((view, ctx) => {
  if (view.ready !== (view.blockers.length === 0) || view.blockers.some((blocker, index) => index > 0 && REVIEW_READINESS_BLOCKERS.indexOf(blocker) <= REVIEW_READINESS_BLOCKERS.indexOf(view.blockers[index - 1])))
    ctx.addIssue({ code: "custom", message: "Readiness and ordered blockers disagree" });
});
const previewConfirmationSchema = strictObject({
  previewDigest: sha,
  contextDigest: sha,
  renderDigest: sha
});
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record2 = value;
    return `{${Object.keys(record2).sort().map((key) => `${JSON.stringify(key)}:${canonical(record2[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
async function digest(value) {
  const bytes = new TextEncoder().encode(canonical(value));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function readinessPreviewDigest(preview, finalContextDigest) {
  return await digest({
    preview: sensitivePreviewSchema.parse(preview),
    contextDigest: sha.parse(finalContextDigest)
  });
}
const CASE_CHANNEL_ACTIONS = [
  "policy.catalog",
  "policy.get",
  "policy.set",
  "scan.run",
  "scan.receipt",
  "resolve.run",
  "resolve.receipt",
  "resolve.decide",
  "vault.seal",
  "vault.status",
  "vault.verify",
  "review.list",
  "review.preview",
  "review.decide",
  "decisions.state",
  "review.snapshot",
  "batch.plan",
  "batch.apply",
  "manual.plan",
  "manual.apply",
  "manual.revoke",
  "manual.state",
  "region.plan",
  "region.final-plan",
  "region.render",
  "region.page",
  "review.readiness",
  "review.confirm-preview",
  "task.status"
];
_enum(CASE_CHANNEL_ACTIONS);
const clientTokenSchema = uuidSchema;
const digestSchema = string().regex(/^[0-9a-f]{64}$/);
const caseWorkspaceIdSchema = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const CASE_NEW_ERROR_MESSAGES = Object.freeze({
  SENSITIVE_POLICY_STALE: "脱敏类别设置已被改动，请重新读取后再提交。",
  SENSITIVE_SCAN_STALE: "扫描回执与提交时读到的不一致，请重新扫描后再提交。",
  SENSITIVE_RESOLUTION_STALE: "跨文件解析回执已被改动，请重新解析后再提交。",
  SENSITIVE_VAULT_KEY_UNAVAILABLE: "案件主秘密当前在应用内不可得，未封存映射——这是具名拒绝，不是空回执。",
  SENSITIVE_DECISION_STALE: "复核决定已被改动，请重新读取后再提交。",
  SENSITIVE_REVIEW_CONTEXT_STALE: "复核清单或替换结果已变化，请重新读取全案后再提交。",
  SENSITIVE_MANUAL_RULE_UNKNOWN: "要撤销的人工规则不在生效列表中。",
  SENSITIVE_REGION_STALE: "图片区域计划已被改动，请重新生成计划后再出图。",
  DUPLICATE_IN_FLIGHT: "同一次确认正在处理中，请等待它结束而不是重新提交。",
  IDEMPOTENCY_TOKEN_REUSED: "此确认标识已用于另一次内容不同的操作，请重新发起一次新的确认。",
  IDEMPOTENCY_DIVERGENCE: "保存的处理结果与它的摘要不一致，已停止返回结果。",
  IDEMPOTENCY_ABANDONED: "上一次受理并未施加到案件上，可以用同一次确认重新提交。",
  IDEMPOTENCY_INDETERMINATE: "上一次受理是否已经施加无法判定，已阻止此操作的后续请求，需人工确认后处理。",
  IDEMPOTENCY_RESULT_UNAVAILABLE: "此次确认已判定为已施加，但保存的结果不可用，不能按当前产物重算后顶替。",
  IDEMPOTENCY_LIMIT: "本案的确认记录已达上限，需人工处理后才能继续提交写操作。",
  IDEMPOTENCY_LEDGER_INVALID: "确认台账不可解析或最后一行不完整，已停止此操作的读写，不做自动截断。",
  SENSITIVE_SIGN_LEDGER_TRUNCATED: "签署台账最后一行不完整（崩溃留下的半行），需先按恢复流程处置。",
  WORKSPACE_DRAINING: "正在切换案件，暂不接受新的写请求。"
});
Object.freeze(Object.keys(CASE_NEW_ERROR_MESSAGES));
const REUSED_FROM_IPC = [
  "INVALID_REQUEST",
  "UNSUPPORTED_VERSION",
  "UNKNOWN_METHOD",
  "FORBIDDEN",
  "INVALID_RESPONSE",
  "INTERNAL_ERROR",
  "CANCELLED",
  "TIMEOUT",
  "DUPLICATE_REQUEST",
  "RESOURCE_LIMIT",
  "ISOLATION_REQUIRED"
];
const caseErrorMessages = Object.freeze({
  ...Object.fromEntries(REUSED_FROM_IPC.map((code) => [code, ERROR_MESSAGES[code]])),
  // The whole workspace family, not two of its members.  `handle`'s catch returns
  // `error.code` for a `WorkspaceError`, so *any* code that vocabulary carries can leave
  // through this channel - and the two that were listed here were the two somebody had
  // already met.  Measured 2026-09-22: twenty-four of the thirty-eight workspace codes were
  // not admitted, `BUSY` among them, so a busy write answered by Main came back to the
  // lawyer as INVALID_RESPONSE ("响应格式不符合约定") instead of "工作区正在处理另一项操作".
  // Spreading the map keeps each code's own sentence and its own owner: this is the reuse
  // the two entries above were already doing, extended to the rest of its family.
  ...workspaceMessages,
  ...sensitivePolicyMessages,
  ...sensitiveResolutionMessages,
  ...sensitiveVaultMessages,
  // The passphrase record's six names.  They are here rather than in
  // `casePassthroughCodeSchema` because in this step Main is the party that owns
  // the record (§3.4.2.1), so "the record is missing", "the record is unsupported"
  // and "the record is damaged" are refusals this channel raises itself - and a
  // refusal with no message would reach the lawyer as a bare identifier.
  ...sensitivePassphraseMessages,
  ...CASE_NEW_ERROR_MESSAGES,
  // WB-03's three domains.  The codes are in `casePassthroughCodeSchema`
  // (they are not new), but this table is what turns a code into the sentence a
  // lawyer reads, and a refusal with no message reaches them as a bare
  // identifier.  Listing them here does not make them "new": this map is
  // `Object.keys`-derived and its own set is not the thing §4.3.1 pins.
  ...sensitiveReviewMessages,
  ...sensitivePreviewMessages,
  ...sensitiveDecisionMessages,
  ...sensitiveBatchMessages,
  ...sensitiveManualMessages,
  ...sensitiveRegionMessages,
  SENSITIVE_REGION_EXPORT_UNAVAILABLE: "图片安全导出尚未接通，不能生成或发布图片材料。",
  SENSITIVE_REGION_SOURCE_UNAVAILABLE: "本案缺少可与解析回执核对的 OCR 页图来源，不能规划图片区域。",
  SENSITIVE_REGION_OUTPUT_INVALID: "安全图片产物与计划或收据不符，拒绝提交。",
  SENSITIVE_REGION_MANIFEST_TAMPERED: "安全图片清单或页面损坏，拒绝读取或复核。"
});
const caseOwnedCodeSchema = _enum(Object.keys(caseErrorMessages));
const casePassthroughCodeSchema = union([
  sensitiveScanCodeSchema,
  sensitivePolicyCodeSchema,
  sensitiveResolutionCodeSchema,
  sensitiveVaultCodeSchema,
  sensitiveReviewCodeSchema,
  sensitivePreviewCodeSchema,
  sensitiveDecisionCodeSchema,
  sensitiveBatchCodeSchema,
  sensitiveManualCodeSchema.exclude(["SENSITIVE_MANUAL_RULE_UNKNOWN"]),
  sensitiveRegionCodeSchema
]);
const caseErrorCodeSchema = union([caseOwnedCodeSchema, casePassthroughCodeSchema]);
const caseErrorSchema = strictObject({
  code: caseErrorCodeSchema,
  message: string().min(1).max(200),
  operationId: uuidSchema.optional()
});
const caseTaskStateSchema = _enum(["queued", "running", "succeeded", "failed", "cancelled", "unknown"]);
const caseTaskStageSchema = _enum([
  "starting",
  "checking",
  "converting",
  "sampling",
  "loading-model",
  "ready",
  "rendering",
  "recognizing",
  "writing",
  "complete"
]);
const caseTaskRecordSchema = strictObject({
  requestId: uuidSchema,
  action: string().min(1).max(64),
  workspaceId: caseWorkspaceIdSchema.nullable(),
  state: caseTaskStateSchema,
  stage: caseTaskStageSchema.nullable(),
  percent: number().int().min(0).max(100),
  startedAt: number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  endedAt: number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  code: string().min(1).max(64).nullable(),
  operationId: uuidSchema.optional()
});
const CASE_SCAN_TIMEOUT_MAX_MS = 18e5;
const base = { protocolVersion: literal(1), requestId: uuidSchema };
discriminatedUnion("action", [
  // 1. policy.catalog - no workspaceId: the catalogue is static.
  strictObject({ ...base, action: literal("policy.catalog") }),
  // 2. policy.get
  strictObject({ ...base, action: literal("policy.get"), workspaceId: caseWorkspaceIdSchema }),
  // 3. policy.set - writes, so it carries what it read and its intent token.
  strictObject({
    ...base,
    action: literal("policy.set"),
    workspaceId: caseWorkspaceIdSchema,
    policy: sensitivePolicySchema,
    expectedPolicyDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 4. scan.run
  strictObject({
    ...base,
    action: literal("scan.run"),
    workspaceId: caseWorkspaceIdSchema,
    policyDigest: digestSchema,
    materialIds: array(uuidSchema).min(1).max(1e4).optional(),
    timeoutMs: number().int().min(1).max(CASE_SCAN_TIMEOUT_MAX_MS),
    clientToken: clientTokenSchema
  }),
  // 5. scan.receipt - "not scanned yet" is not an error, so no failure branch.
  strictObject({ ...base, action: literal("scan.receipt"), workspaceId: caseWorkspaceIdSchema }),
  // 6. resolve.run
  strictObject({
    ...base,
    action: literal("resolve.run"),
    workspaceId: caseWorkspaceIdSchema,
    scanReceiptDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // Read the committed grouping after a process restart. Re-running resolve.run
  // would replace a lawyer's newer resolve.decide receipt in the same slot.
  strictObject({ ...base, action: literal("resolve.receipt"), workspaceId: caseWorkspaceIdSchema }),
  // 7. vault.seal
  strictObject({
    ...base,
    action: literal("vault.seal"),
    workspaceId: caseWorkspaceIdSchema,
    resolutionDigest: digestSchema,
    clientToken: clientTokenSchema,
    createOnly: literal(true).optional()
  }),
  strictObject({ ...base, action: literal("vault.status"), workspaceId: caseWorkspaceIdSchema }),
  // 8. task.status - the queried action's id is `targetRequestId`.  The envelope's
  //    `requestId` is this query's own id; the two must not share a name, or
  //    "poll a task" and "replay a request" become indistinguishable.
  strictObject({
    ...base,
    action: literal("task.status"),
    workspaceId: caseWorkspaceIdSchema.nullable(),
    targetRequestId: uuidSchema
  }),
  // ---- WB-03: the review family's reads -------------------------------------
  // 9. review.list - the filtered occurrence list.  The selector is absent or
  //    present; an absent axis means unconstrained and a present one must name at
  //    least one value, which is the selector contract's own rule rather than a
  //    second one stated here.
  strictObject({
    ...base,
    action: literal("review.list"),
    workspaceId: caseWorkspaceIdSchema,
    selector: sensitiveReviewSelectorSchema.optional()
  }),
  // 10. review.preview - the two-pane (or three-pane) comparison of the case's
  //     own text against the receipt's occurrences.
  //
  //     The request carries no `documentId`, and that is a correction rather than
  //     an omission: §4.2.1's row for this action lists one, and the projection
  //     cannot honour it.  `buildSensitivePreview` refuses when *any* row's
  //     document is missing from the documents it is handed, so narrowing the
  //     list would refuse every case that has more than one document - and
  //     §4.2.4's premise is that no response shape is rewritten for a request's
  //     convenience.  Accepting the field and answering about the whole case would
  //     be worse than refusing it: the lawyer would have asked about one document
  //     and been shown another.  Which document a reader is looking at is a
  //     renderer concern, and the response carries them all.
  strictObject({
    ...base,
    action: literal("review.preview"),
    workspaceId: caseWorkspaceIdSchema,
    layout: sensitivePreviewLayoutSchema.default(SENSITIVE_PREVIEW_DEFAULT_LAYOUT)
  }),
  // 11. decisions.state - the trail folded into a state.  No arguments: the
  //     response carries `readyToPublish`, which is the reading that makes
  //     "unresolved conflicts block publication" checkable without a second rule.
  strictObject({ ...base, action: literal("decisions.state"), workspaceId: caseWorkspaceIdSchema }),
  // 15a. review.snapshot - the same two readings as `decisions.state` and `review.list`,
  //      but taken inside **one** case lock so that they describe one moment.  Two requests
  //      cannot be made to agree by comparing their answers: a regrouping can leave row ids,
  //      entity ids and risk untouched while the substitution changes, and a decision can
  //      change while all three stay the same.
  strictObject({ ...base, action: literal("review.snapshot"), workspaceId: caseWorkspaceIdSchema }),
  // 12. review.decide - one act on one occurrence.
  //
  //     Two of §4.2.1's request fields are not here, and both omissions are
  //     corrections with a reason rather than trimming:
  //       * `valueDigest` is a reading the case's salt produces, and the salt may
  //         not enter the renderer (D8) - so the only legitimate caller could not
  //         fill it.  The binding it was meant to give is already enforced where
  //         it can be: every record carries the value digest Main computed, and
  //         `replayDecisions` re-derives it from the row on every read.
  //       * `revokes` *is* here, and §4.2.1's row omits it: `appendDecision`
  //         requires the sequence number a revoke withdraws, and a revoke that
  //         could not name it would be unexpressible rather than merely unchecked.
  //     `actor` is here too: it is the one thing about a decision this layer cannot
  //     derive, and the trail records who made it.  `at` is not, because Main owns
  //     the clock that stamps the record.
  strictObject({
    ...base,
    action: literal("review.decide"),
    workspaceId: caseWorkspaceIdSchema,
    kind: _enum(SENSITIVE_DECISION_KINDS),
    rowId: sensitiveDecisionRowIdSchema,
    token: sensitiveDecisionTokenSchema.nullable().optional(),
    revokes: number().int().min(1).max(2e4).nullable().optional(),
    actor: sensitiveDecisionActorSchema,
    expectedDecisionDigest: digestSchema,
    reviewContextDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 13. batch.plan - what the act would change, enumerated, writing nothing.  Its
  //     request is the batch contract's own, spread rather than restated.
  strictObject({
    ...base,
    action: literal("batch.plan"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveBatchRequestSchema.shape
  }),
  // 14. batch.apply - the same act, confirmed against the digest of the plan that
  //     was read.
  strictObject({
    ...base,
    action: literal("batch.apply"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveBatchRequestSchema.shape,
    scopeDigest: digestSchema,
    actor: sensitiveDecisionActorSchema,
    expectedDecisionDigest: digestSchema,
    reviewContextDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base,
    action: literal("manual.plan"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveManualRequestSchema.shape
  }),
  strictObject({
    ...base,
    action: literal("manual.apply"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveManualRequestSchema.shape,
    scopeDigest: digestSchema,
    actor: sensitiveDecisionActorSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base,
    action: literal("manual.revoke"),
    workspaceId: caseWorkspaceIdSchema,
    ruleId: string().regex(/^rule-\d{6}$/),
    actor: sensitiveDecisionActorSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({ ...base, action: literal("manual.state"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({ ...base, action: literal("region.plan"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({ ...base, action: literal("region.final-plan"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({
    ...base,
    action: literal("region.render"),
    workspaceId: caseWorkspaceIdSchema,
    planDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base,
    action: literal("region.page"),
    workspaceId: caseWorkspaceIdSchema,
    renderDigest: digestSchema,
    documentId: sensitiveRegionDocumentIdSchema,
    page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES)
  }),
  strictObject({
    ...base,
    action: literal("review.readiness"),
    workspaceId: caseWorkspaceIdSchema,
    expectedPreviewDigest: digestSchema.nullable()
  }),
  strictObject({
    ...base,
    action: literal("review.confirm-preview"),
    workspaceId: caseWorkspaceIdSchema,
    expectedPreviewDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 15. resolve.decide - the lawyer's own partition, run through the engine and
  //     committed as the case's new resolution receipt.
  //
  //     §4.2.1's row describes the request as "one `partition` per category", and
  //     the field is an *array* of them: the category is not named here because
  //     `decideSensitiveDecisions` derives it from the mentions a cluster lists,
  //     and a request that also named it could name a category its own clusters do
  //     not belong to - two answers to one question, with nothing to say which was
  //     meant.  The decision shape is the resolution contract's own, imported
  //     rather than restated for the same reason every other shape is.
  //
  //     `expectedResolutionDigest` is the grouping this re-groups.  It is not
  //     decoration: a decision placed against a superseded receipt would land on
  //     rows that no longer hold what the lawyer saw, which is exactly what §4.9.1
  //     forbids.
  strictObject({
    ...base,
    action: literal("resolve.decide"),
    workspaceId: caseWorkspaceIdSchema,
    decisions: array(sensitiveResolutionDecisionSchema).max(512),
    expectedResolutionDigest: digestSchema,
    clientToken: clientTokenSchema
  })
]);
const casePolicyViewSchema = strictObject({
  policy: sensitivePolicySchema,
  revision: number().int().min(1).max(99999999),
  policyDigest: digestSchema
});
const casePolicyWriteSchema = strictObject({
  revision: number().int().min(1).max(99999999),
  policyDigest: digestSchema
});
const caseScanRunResultSchema = strictObject({ ...caseScanReceiptFields, policyDigest: digestSchema });
const caseScanReceiptViewSchema = strictObject({
  receipt: caseScanReceiptSchema.nullable(),
  stale: boolean()
});
const caseVaultStatusSchema = strictObject({
  state: _enum(["missing", "ready", "invalid"]),
  resolutionDigest: digestSchema.nullable()
});
const caseReviewSnapshotSchema = strictObject({
  decision: sensitiveDecisionViewSchema,
  listing: sensitiveReviewViewSchema
});
const caseResultSchema = union([
  sensitiveCategoryCatalogSchema,
  casePolicyViewSchema,
  casePolicyWriteSchema,
  caseScanRunResultSchema,
  caseScanReceiptViewSchema,
  sensitiveResolutionReceiptSchema,
  sensitiveVaultReceiptSchema,
  caseVaultStatusSchema,
  caseTaskRecordSchema,
  // WB-03 adds no shape: each of these three is the review family's own contract,
  // imported and handed on unchanged (§4.2.4 - "do not rewrite any response
  // shape" is this design's premise, not a preference).
  sensitiveReviewViewSchema,
  sensitivePreviewSchema,
  sensitiveDecisionViewSchema,
  // The snapshot answers with both readings at once; each member is the shape its own
  // action already answers with, imported rather than restated.
  caseReviewSnapshotSchema,
  // The write pair answers with the folded state and, for a plan, the plan's own
  // shape.  `batch.plan` writes nothing, so its answer is the plan the caller will
  // hand back to `batch.apply` - including the `scopeDigest` that names it.
  sensitiveBatchPlanSchema,
  sensitiveManualPlanSchema,
  sensitiveManualDraftSchema,
  sensitiveRegionPlanSchema,
  finalRegionPlanSchema,
  regionRenderResultSchema,
  regionPageResultSchema,
  reviewReadinessSchema,
  previewConfirmationSchema
]);
const caseResponseSchema = discriminatedUnion("ok", [
  strictObject({ ...base, ok: literal(true), result: caseResultSchema }),
  strictObject({
    protocolVersion: literal(1),
    requestId: uuidSchema.nullable(),
    ok: literal(false),
    error: caseErrorSchema
  })
]);
function matchesCaseResponse(input, response) {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  const result = response.result;
  switch (input.action) {
    case "policy.catalog":
      return sensitiveCategoryCatalogSchema.safeParse(result).success;
    case "policy.get":
      return casePolicyViewSchema.safeParse(result).success;
    case "policy.set":
      return casePolicyWriteSchema.safeParse(result).success;
    case "scan.run":
      return caseScanRunResultSchema.safeParse(result).success;
    case "scan.receipt":
      return caseScanReceiptViewSchema.safeParse(result).success;
    case "resolve.run":
      return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case "resolve.receipt":
      return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case "resolve.decide":
      return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case "vault.seal":
      return sensitiveVaultReceiptSchema.safeParse(result).success;
    case "vault.status":
      return caseVaultStatusSchema.safeParse(result).success;
    case "task.status": {
      const record2 = caseTaskRecordSchema.safeParse(result);
      if (!record2.success) return false;
      return record2.data.requestId === input.targetRequestId && (input.workspaceId === null || record2.data.workspaceId === input.workspaceId);
    }
    // WB-03.  The same one-line rule as the rest: the payload has to be the
    // shape *this* action answers with, so a decision view arriving for a
    // `review.list` is refused in both directions.
    case "review.list":
      return sensitiveReviewViewSchema.safeParse(result).success;
    case "review.preview":
      return sensitivePreviewSchema.safeParse(result).success;
    case "decisions.state":
      return sensitiveDecisionViewSchema.safeParse(result).success;
    case "review.snapshot":
      return caseReviewSnapshotSchema.safeParse(result).success;
    case "review.decide":
      return sensitiveDecisionViewSchema.safeParse(result).success;
    case "batch.plan":
      return sensitiveBatchPlanSchema.safeParse(result).success;
    case "batch.apply":
      return sensitiveDecisionViewSchema.safeParse(result).success;
    case "manual.plan":
      return sensitiveManualPlanSchema.safeParse(result).success;
    case "manual.apply":
    case "manual.revoke":
    case "manual.state":
      return sensitiveManualDraftSchema.safeParse(result).success;
    case "region.plan":
      return sensitiveRegionPlanSchema.safeParse(result).success;
    case "region.final-plan":
      return finalRegionPlanSchema.safeParse(result).success;
    case "region.render":
      return regionRenderResultSchema.safeParse(result).success;
    case "region.page":
      return regionPageResultSchema.safeParse(result).success;
    case "review.readiness":
      return reviewReadinessSchema.safeParse(result).success;
    case "review.confirm-preview": {
      const confirmed = previewConfirmationSchema.safeParse(result);
      return confirmed.success && confirmed.data.previewDigest === input.expectedPreviewDigest;
    }
  }
}
function caseFailure(requestId, code, message, operationId) {
  return {
    protocolVersion: 1,
    requestId,
    ok: false,
    error: {
      code,
      message: message ?? caseErrorMessages[code] ?? code,
      ...{}
    }
  };
}
const envelope$4 = (workspaceId) => ({
  protocolVersion: 1,
  requestId: crypto.randomUUID(),
  workspaceId
});
async function ask$3(request, schema) {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer)) throw new Error("应答与请求不一致（INVALID_RESPONSE）");
  return schema.parse(answer.result);
}
function CaseRecognitionPanel({ workspace, disabled, onBusyChange }) {
  const [catalog, setCatalog] = reactExports.useState(null);
  const [policy, setPolicy] = reactExports.useState(null);
  const [scan, setScan] = reactExports.useState(null);
  const [selected, setSelected] = reactExports.useState([]);
  const [busy, setBusy] = reactExports.useState(false);
  const [error, setError] = reactExports.useState("");
  const workspaceId = workspace?.workspaceId;
  const currentId = reactExports.useRef(workspaceId);
  currentId.current = workspaceId;
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  reactExports.useEffect(() => {
    setCatalog(null);
    setPolicy(null);
    setScan(null);
    setSelected([]);
    setError("");
  }, [workspaceId]);
  const locked = busy || disabled || !workspaceId;
  const policyChanged = !!policy && JSON.stringify(selected) !== JSON.stringify(policy.policy.enabled);
  async function perform(work) {
    if (locked || !workspaceId) return;
    setBusy(true);
    setError("");
    try {
      await work(workspaceId);
    } catch (cause) {
      if (currentId.current === workspaceId)
        setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  const load = () => perform(async (id) => {
    const categories = await ask$3({
      protocolVersion: 1,
      requestId: crypto.randomUUID(),
      action: "policy.catalog"
    }, sensitiveCategoryCatalogSchema);
    const currentPolicy = await ask$3({ ...envelope$4(id), action: "policy.get" }, casePolicyViewSchema);
    const currentScan = await ask$3({ ...envelope$4(id), action: "scan.receipt" }, caseScanReceiptViewSchema);
    if (currentId.current === id) {
      setCatalog(categories);
      setPolicy(currentPolicy);
      setScan(currentScan);
      setSelected(currentPolicy.policy.enabled);
    }
  });
  const savePolicy = () => perform(async (id) => {
    if (!policy || !catalog || selected.length === 0) return;
    const enabled = catalog.categories.map((item) => item.id).filter((item) => selected.includes(item));
    await ask$3(
      {
        ...envelope$4(id),
        action: "policy.set",
        expectedPolicyDigest: policy.policyDigest,
        policy: { policyVersion: catalog.policyVersion, enabled },
        clientToken: crypto.randomUUID()
      },
      casePolicyWriteSchema
    );
    const next = await ask$3({ ...envelope$4(id), action: "policy.get" }, casePolicyViewSchema);
    const currentScan = await ask$3({ ...envelope$4(id), action: "scan.receipt" }, caseScanReceiptViewSchema);
    if (currentId.current === id) {
      setPolicy(next);
      setScan(currentScan);
      setSelected(next.policy.enabled);
    }
  });
  const runScan = () => perform(async (id) => {
    if (!policy || policyChanged) return;
    await ask$3(
      {
        ...envelope$4(id),
        action: "scan.run",
        policyDigest: policy.policyDigest,
        // Main's path grant lasts timeout + 60 seconds and is capped at 900 seconds.
        timeoutMs: 6e5,
        clientToken: crypto.randomUUID()
      },
      { parse: (value) => value }
    );
    const currentScan = await ask$3({ ...envelope$4(id), action: "scan.receipt" }, caseScanReceiptViewSchema);
    if (currentId.current === id) setScan(currentScan);
  });
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "import-card", "data-case-recognition": true, "aria-labelledby": "case-recognition-title", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "敏感信息识别" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "case-recognition-title", children: "选择类别并查看识别建议" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "类别由律师选择。扫描只处理当前案件的内部材料；结果仍需逐项复核。" })
    ] }),
    error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", className: "workspace-error", children: error }) : null,
    !workspaceId ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "请先打开案件。" }) : !catalog || !policy ? /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: load, "data-case-recognition-load": true, children: "读取类别与本案识别状态" }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("fieldset", { disabled: locked, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("legend", { children: "选择要识别的类别" }),
        catalog.categories.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "case-choice", "data-category-id": item.id, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("input", { type: "checkbox", checked: selected.includes(item.id), onChange: () => setSelected((before) => before.includes(item.id) ? before.filter((id) => id !== item.id) : catalog.categories.map((entry) => entry.id).filter((id) => before.includes(id) || id === item.id)) }),
          item.label,
          /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: item.description })
        ] }, item.id))
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "case-actions", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "button",
            disabled: locked || !policyChanged || selected.length === 0,
            onClick: savePolicy,
            "data-case-policy-save": true,
            children: "保存类别选择"
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "button",
            disabled: locked || policyChanged,
            onClick: runScan,
            "data-case-scan-run": true,
            children: "运行本案识别"
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: load, children: "重新读取" })
      ] }),
      policyChanged ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "类别已改动，请先保存后再运行识别。" }) : null,
      scan?.receipt ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-scan-state": scan.stale ? "stale" : "current", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: scan.stale ? "识别回执已失效，请重新运行识别。" : `当前识别：${scan.receipt.documents.length} 份材料，${scan.receipt.documents.flatMap((document2) => document2.findings).length} 处建议。` }),
        !scan.stale ? /* @__PURE__ */ jsxRuntimeExports.jsxs("table", { "aria-label": "识别建议", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("thead", { children: /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "材料" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "类别" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "原文" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "建议代称" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "证据" })
          ] }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("tbody", { children: scan.receipt.documents.flatMap((document2) => document2.findings.map((finding) => /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: document2.documentId }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: finding.categoryId }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: finding.text }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: finding.suggestedToken }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: finding.verified ? "已校验" : "待人工核对" })
          ] }, `${document2.documentId}-${finding.start}`))) })
        ] }) : null
      ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "本案还没有识别回执。" })
    ] })
  ] });
}
const VIEW_ONLY_NOTICE = "当前仅供查看：复核有效性校验尚未完成，暂不能据此发布。";
const REVIEW_BUSY_RETRIES = 3;
const REVIEW_BUSY_RETRY_MS = 250;
const DECISION_COLUMN_LABEL = "当前记录的决定（效力待校验）";
const READ_BLOCKED_BY_BUSY = "其他步骤正在运行，本页暂停读取；等它结束后再回来查看。";
const READ_BLOCKED_NO_CASE = "尚未打开案件，本页没有可读取的内容。";
function reviewReadGate({ workspace, disabled }) {
  if (!workspace) return { read: false, reason: READ_BLOCKED_NO_CASE };
  if (disabled) return { read: false, reason: READ_BLOCKED_BY_BUSY };
  return { read: true, reason: "" };
}
async function readReview(input) {
  const interval = input.retryMs ?? REVIEW_BUSY_RETRY_MS;
  let extra = 0;
  for (; ; ) {
    if (!input.isCurrent()) return { kind: "abandoned" };
    const answer = await input.request({
      protocolVersion: 1,
      requestId: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      action: "review.snapshot"
    });
    if (!input.isCurrent()) return { kind: "abandoned" };
    if (answer.ok) {
      const snapshot = caseReviewSnapshotSchema.safeParse(answer.result);
      if (!snapshot.success) return { kind: "refused", message: "本次读取的应答不符合约定（INVALID_RESPONSE）" };
      return { kind: "read", view: snapshot.data.decision, listing: snapshot.data.listing };
    }
    const refusal = { kind: "refused", message: `${answer.error.message}（${answer.error.code}）` };
    if (!refusal.message.includes("BUSY") || extra >= REVIEW_BUSY_RETRIES) return refusal;
    extra += 1;
    if (!input.isCurrent()) return { kind: "abandoned" };
    await new Promise((done) => setTimeout(done, interval));
  }
}
const stateLabels = {
  undecided: "待复核",
  confirm: "已确认",
  keep: "保留原文",
  edit: "改为指定代称",
  revoke: "已撤销"
};
function ReviewView({ read, blocked, notice = VIEW_ONLY_NOTICE }) {
  const frame = (heading, body) => /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "import-card", "aria-labelledby": "review-title", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "律师复核" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "review-title", children: heading }),
      body
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "review-note", children: notice })
  ] });
  if (blocked) return frame("本页暂停读取", /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: blocked }));
  if (!read) return frame("正在读取本案件的复核状态", /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "读取不会改动任何内容。" }));
  if (read.kind === "abandoned") return frame("本页暂停读取", /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: READ_BLOCKED_BY_BUSY }));
  if (read.kind === "refused") {
    return frame("这一步读不出结果", /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "workspace-error", role: "alert", children: read.message }));
  }
  return frame("复核进度", /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
      "共 ",
      read.view.stats.rowCount,
      " 处发现、已作决定 ",
      read.view.stats.recordCount,
      " 条、仍未决 ",
      read.view.stats.undecidedCount,
      " 处。 本页只呈现当前记录的内容，不判断这些记录是否仍然适用。"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", "data-review-history": true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "查看逐项记录（只读）" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("table", { "aria-label": "逐行复核状态", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("caption", { children: [
          '每一行是一处发现。"',
          DECISION_COLUMN_LABEL,
          '"是该处目前记着的决定，是否仍然适用尚未校验。'
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("thead", { children: /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { scope: "col", children: "行" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { scope: "col", children: "类别" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { scope: "col", children: DECISION_COLUMN_LABEL }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("th", { scope: "col", children: "记录的代称" })
        ] }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("tbody", { children: read.view.entries.map((entry, index) => /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { "data-row": entry.rowId, "data-state": entry.state, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("td", { title: entry.rowId, children: [
            "第 ",
            index + 1,
            " 处"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: sensitiveCategoryCatalog.categories.find((category) => category.id === entry.categoryId)?.label ?? entry.categoryId }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: stateLabels[entry.state] ?? entry.state }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: entry.token ?? "—" })
        ] }, entry.rowId)) })
      ] })
    ] })
  ] }));
}
function ReviewPanel({ workspace, disabled, onBusyChange }) {
  const [read, setRead] = reactExports.useState(null);
  const [busy, setBusy] = reactExports.useState(false);
  const lifecycle = reactExports.useRef({ live: false });
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  const gate = reviewReadGate({ workspace, disabled });
  reactExports.useEffect(() => {
    const token = { live: true };
    lifecycle.current = token;
    setRead(null);
    if (!gate.read || !workspace) {
      setBusy(false);
      return () => {
        token.live = false;
      };
    }
    const workspaceId = workspace.workspaceId;
    setBusy(true);
    void readReview({
      request: async (input) => {
        try {
          const answer = await window.caseActions.request(input);
          return matchesCaseResponse(input, answer) ? answer : caseFailure(input.requestId, "INVALID_RESPONSE");
        } catch {
          return caseFailure(input.requestId, "INTERNAL_ERROR");
        }
      },
      workspaceId,
      isCurrent: () => token.live && lifecycle.current === token
    }).then((result) => {
      if (token.live) setRead(result);
    }).finally(() => {
      if (token.live) setBusy(false);
    });
    return () => {
      token.live = false;
    };
  }, [workspace?.workspaceId, disabled]);
  return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { "data-panel": "review", "data-read-only": "true", "data-busy": busy ? "true" : "false", children: /* @__PURE__ */ jsxRuntimeExports.jsx(ReviewView, { read, blocked: gate.read ? "" : gate.reason }) });
}
async function reviewContextDigest(listing) {
  const full = sensitiveReviewListSchema.safeParse(listing);
  let view = null;
  if (!full.success) {
    view = sensitiveReviewViewSchema.parse(listing);
    if (!view.unconstrained || view.rows.length !== view.stats.rowCount)
      throw new Error("A selected review view is not a full-case context");
  }
  const source = full.success ? full.data : view;
  const canonical2 = JSON.stringify({
    reviewVersion: source.reviewVersion,
    resolutionVersion: source.resolutionVersion,
    rows: source.rows
  }, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)) : item);
  const bytes = new TextEncoder().encode(canonical2);
  const digest2 = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest2), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function casePayloadDigest(payload) {
  const canonical2 = JSON.stringify(payload, (_key, value) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)) : value);
  const bytes = new TextEncoder().encode(canonical2);
  const digest2 = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest2), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function resolutionRestatement(source, categoryId, assigned) {
  const findings = source.documents.flatMap((document2) => document2.findings);
  const byId = new Map(findings.map((finding) => [finding.mentionId, finding]));
  const choice = findings.filter((finding) => finding.categoryId === categoryId);
  if (!choice.length || choice.some((finding) => !assigned[finding.mentionId]) || Object.keys(assigned).some((id) => !choice.some((finding) => finding.mentionId === id)))
    throw new Error("请为所选类别的每一处识别结果指定分组。");
  const group = (items, label) => {
    const buckets = /* @__PURE__ */ new Map();
    for (const id of items) {
      const key = label(id);
      const bucket = buckets.get(key) ?? [];
      bucket.push(id);
      buckets.set(key, bucket);
    }
    return [...buckets.values()];
  };
  const decisions = [{
    kind: "partition",
    clusters: group(choice.map((finding) => finding.mentionId), (id) => assigned[id])
  }];
  for (const prior of source.decisions) {
    if (prior.categoryId === categoryId) continue;
    if (prior.mentionIds.some((id) => !byId.get(id)?.entityId))
      throw new Error("旧分组决定不能完整重述，请重新读取案件。");
    decisions.push({ kind: "partition", clusters: group(
      prior.mentionIds,
      (id) => byId.get(id).entityId
    ) });
  }
  return decisions;
}
async function readCaseAction(request, send, options = {}) {
  const retries = options.retries ?? 6;
  const retryMs = options.retryMs ?? 250;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (options.isCurrent && !options.isCurrent()) throw new Error("案件已切换，请重新读取。");
    const current = attempt ? { ...request, requestId: crypto.randomUUID() } : request;
    const answer = await send(current);
    if (options.isCurrent && !options.isCurrent()) throw new Error("案件已切换，请重新读取。");
    if (!matchesCaseResponse(current, answer)) return caseFailure(current.requestId, "INVALID_RESPONSE");
    if (answer.ok || answer.error.code !== "BUSY" || attempt === retries) return answer;
    await new Promise((done) => setTimeout(done, retryMs * (attempt + 1)));
  }
  throw new Error("不可达的读取状态");
}
const categoryLabel = (id) => sensitiveCategoryCatalog.categories.find((item) => item.id === id)?.label ?? id;
const riskLabel = (risk) => ({ "pending-decision": "待确定归属", unverified: "待人工核验", verified: "规则校验通过" })[risk] ?? risk;
const decisionLabel = (state) => ({ undecided: "尚未决定", confirmed: "已确认替换", kept: "已保留原文", edited: "已指定代称", confirm: "确认替换", keep: "保留原文", edit: "指定代称" })[state] ?? state;
const envelope$3 = (workspaceId) => ({
  protocolVersion: 1,
  requestId: crypto.randomUUID(),
  workspaceId
});
async function ask$2(request, schema) {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer)) throw new Error("应答与请求不一致（INVALID_RESPONSE）");
  return schema.parse(answer.result);
}
function CaseReviewActionsPanel({ workspace, disabled, onBusyChange }) {
  const workspaceId = workspace?.workspaceId;
  const currentId = reactExports.useRef(workspaceId);
  currentId.current = workspaceId;
  const [scan, setScan] = reactExports.useState(null);
  const [resolution, setResolution] = reactExports.useState(null);
  const [snapshot, setSnapshot] = reactExports.useState(null);
  const [categoryId, setCategoryId] = reactExports.useState(SENSITIVE_AMBIGUOUS_CATEGORY_IDS[0]);
  const [assigned, setAssigned] = reactExports.useState({});
  const [rowId2, setRowId] = reactExports.useState("");
  const [kind, setKind] = reactExports.useState("confirm");
  const [token, setToken] = reactExports.useState("");
  const [actor, setActor] = reactExports.useState("");
  const [batchKind, setBatchKind] = reactExports.useState("replace");
  const [batchMethod, setBatchMethod] = reactExports.useState("confirm");
  const [axis, setAxis] = reactExports.useState("category");
  const [values, setValues] = reactExports.useState([]);
  const [batchToken, setBatchToken] = reactExports.useState("");
  const [pendingBatch, setPendingBatch] = reactExports.useState(null);
  const [batchOpen, setBatchOpen] = reactExports.useState(false);
  const [busy, setBusy] = reactExports.useState(false);
  const [error, setError] = reactExports.useState("");
  const [message, setMessage] = reactExports.useState("");
  const locked = busy || disabled || !workspaceId;
  reactExports.useEffect(() => {
    if (pendingBatch) setBatchOpen(true);
  }, [pendingBatch]);
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  reactExports.useEffect(() => {
    setScan(null);
    setResolution(null);
    setSnapshot(null);
    setAssigned({});
    setRowId("");
    setPendingBatch(null);
    setError("");
    setMessage("");
  }, [workspaceId]);
  async function fetchCase(id) {
    const read = async (request2, schema) => {
      const answer = await readCaseAction(
        request2,
        (input) => window.caseActions.request(input),
        { isCurrent: () => currentId.current === id }
      );
      if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
      return schema.parse(answer.result);
    };
    const currentScan = await read({ ...envelope$3(id), action: "scan.receipt" }, caseScanReceiptViewSchema);
    if (currentScan.stale || !currentScan.receipt) return { scan: currentScan, resolution: null, snapshot: null };
    const request = { ...envelope$3(id), action: "resolve.receipt" };
    const response = await readCaseAction(
      request,
      (input) => window.caseActions.request(input),
      { isCurrent: () => currentId.current === id }
    );
    if (!response.ok && response.error.code === "SENSITIVE_RESOLUTION_STALE")
      return { scan: currentScan, resolution: null, snapshot: null };
    if (!response.ok) throw new Error(`${response.error.message}（${response.error.code}）`);
    if (!matchesCaseResponse(request, response)) throw new Error("应答与请求不一致（INVALID_RESPONSE）");
    const currentResolution = sensitiveResolutionReceiptSchema.parse(response.result);
    const currentSnapshot = await read({ ...envelope$3(id), action: "review.snapshot" }, caseReviewSnapshotSchema);
    return { scan: currentScan, resolution: currentResolution, snapshot: currentSnapshot };
  }
  function showCase(id, data) {
    if (currentId.current !== id) return;
    setScan(data.scan);
    setResolution(data.resolution);
    setSnapshot(data.snapshot);
    setPendingBatch(null);
    setRowId(data.snapshot?.listing.rows[0]?.rowId ?? "");
    if (data.resolution) {
      const initial = {};
      for (const finding of data.resolution.documents.flatMap((document2) => document2.findings).filter((item) => item.categoryId === categoryId))
        initial[finding.mentionId] = finding.entityId ?? `待定-${finding.mentionId}`;
      setAssigned(initial);
    } else setAssigned({});
  }
  async function perform(work) {
    if (locked || !workspaceId) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work(workspaceId);
    } catch (cause) {
      if (currentId.current === workspaceId)
        setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  const load = () => perform(async (id) => showCase(id, await fetchCase(id)));
  const runResolve = () => perform(async (id) => {
    if (!scan?.receipt || scan.stale || resolution) return;
    await ask$2(
      {
        ...envelope$3(id),
        action: "resolve.run",
        scanReceiptDigest: await casePayloadDigest(scan.receipt),
        clientToken: crypto.randomUUID()
      },
      sensitiveResolutionReceiptSchema
    );
    showCase(id, await fetchCase(id));
  });
  const decideGrouping = () => perform(async (id) => {
    if (!resolution) return;
    const decisions = resolutionRestatement(resolution, categoryId, assigned);
    await ask$2({
      ...envelope$3(id),
      action: "resolve.decide",
      decisions,
      expectedResolutionDigest: await casePayloadDigest(resolution),
      clientToken: crypto.randomUUID()
    }, sensitiveResolutionReceiptSchema);
    showCase(id, await fetchCase(id));
  });
  const row = snapshot?.listing.rows.find((item) => item.rowId === rowId2);
  const entry = snapshot?.decision.entries.find((item) => item.rowId === rowId2);
  const decideRow = () => perform(async (id) => {
    if (!snapshot || !entry || !actor.trim()) return;
    await ask$2({
      ...envelope$3(id),
      action: "review.decide",
      rowId: rowId2,
      kind,
      token: kind === "edit" ? token.trim() : null,
      revokes: kind === "revoke" ? entry.seq : null,
      actor: actor.trim(),
      expectedDecisionDigest: decisionTrailDigest(snapshot.decision),
      reviewContextDigest: await reviewContextDigest(snapshot.listing),
      clientToken: crypto.randomUUID()
    }, { parse: (value) => value });
    showCase(id, await fetchCase(id));
  });
  const batchOptions = !snapshot ? [] : [...new Set(snapshot.listing.rows.map((item) => axis === "category" ? item.categoryId : axis === "document" ? item.documentId : axis === "entity" ? item.entityId : axis === "row" ? item.rowId : item.risk).filter((item) => item !== null))];
  const planBatch = () => perform(async (id) => {
    if (!snapshot) return;
    const request = sensitiveBatchRequestSchema.parse({
      kind: batchKind,
      method: batchMethod,
      axis,
      values,
      token: batchMethod === "token" ? batchToken.trim() : null
    });
    const plan = await ask$2({ ...envelope$3(id), action: "batch.plan", ...request }, sensitiveBatchPlanSchema);
    if (currentId.current === id) setPendingBatch({
      request,
      plan,
      expectedDecisionDigest: decisionTrailDigest(snapshot.decision),
      reviewContextDigest: await reviewContextDigest(snapshot.listing)
    });
  });
  const applyBatch = () => perform(async (id) => {
    if (!pendingBatch || !actor.trim()) return;
    await ask$2({
      ...envelope$3(id),
      action: "batch.apply",
      ...pendingBatch.request,
      scopeDigest: pendingBatch.plan.scopeDigest,
      actor: actor.trim(),
      expectedDecisionDigest: pendingBatch.expectedDecisionDigest,
      reviewContextDigest: pendingBatch.reviewContextDigest,
      clientToken: crypto.randomUUID()
    }, { parse: (value) => value });
    showCase(id, await fetchCase(id));
  });
  const grouped = resolution?.documents.flatMap((document2) => document2.findings.map((finding) => ({ ...finding, documentId: document2.documentId }))).filter((finding) => finding.categoryId === categoryId) ?? [];
  const changeBatch = () => setPendingBatch(null);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "section",
    {
      className: "import-card",
      "data-case-review-actions": true,
      "data-decision-record-count": snapshot?.decision.stats.recordCount ?? -1,
      "data-scan-read": scan ? "true" : "false",
      "aria-labelledby": "case-review-actions-title",
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "律师决定" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "case-review-actions-title", children: "逐项核对替换建议" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "选择一处建议，确认替换或保留原文。完成后继续核对下方最终预览。" })
        ] }),
        error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", className: "workspace-error", children: error }) : null,
        message ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: message }) : null,
        busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "正在处理复核操作，请稍候…" }) : null,
        !workspaceId ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "请先打开案件。" }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", "data-review-actions-load": true, disabled: locked, onClick: load, children: "读取本案复核数据" }),
          scan?.receipt && !scan.stale && !resolution ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "识别已有结果，尚无可读取的分组回执。" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: runResolve, "data-resolve-run": true, children: "生成初始跨文件分组" })
          ] }) : null,
          scan?.stale ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", children: "识别回执已失效，请返回解析与识别重新运行。" }) : null,
          resolution ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-resolution-state": resolution.resolved ? "resolved" : "conflict", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "跨文件分组与冲突" }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
                resolution.stats.entityCount,
                " 个实体，",
                resolution.stats.conflictCount,
                " 处冲突；",
                resolution.resolved ? "分组已完成" : "仍需人工分组",
                "。"
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", "data-grouping-tools": true, open: !resolution.resolved, children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: resolution.resolved ? "调整跨文件分组（按需操作）" : "处理分组冲突（需完成）" }),
                resolution.conflicts.map((conflict) => /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { role: "status", children: [
                  conflict.conflictId,
                  " · ",
                  categoryLabel(conflict.categoryId),
                  " · 涉及 ",
                  conflict.mentionIds.join("、")
                ] }, conflict.conflictId)),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "待编辑类别 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsx("select", { value: categoryId, disabled: locked, onChange: (event) => {
                    const next = event.target.value;
                    setCategoryId(next);
                    const initial = {};
                    for (const finding of resolution.documents.flatMap((document2) => document2.findings).filter((item) => item.categoryId === next))
                      initial[finding.mentionId] = finding.entityId ?? `待定-${finding.mentionId}`;
                    setAssigned(initial);
                  }, children: SENSITIVE_AMBIGUOUS_CATEGORY_IDS.map((id) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: id, children: categoryLabel(id) }, id)) })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("table", { "aria-label": "跨文件实体分组", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("thead", { children: /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "材料" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "原文" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "当前实体" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "指定分组" })
                  ] }) }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("tbody", { children: grouped.map((finding) => /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("td", { title: finding.documentId, children: materialLabel(finding.documentId) }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: finding.text }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: finding.entityId ?? "待定" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "input",
                      {
                        "aria-label": `${finding.mentionId} 分组`,
                        value: assigned[finding.mentionId] ?? "",
                        disabled: locked,
                        onChange: (event) => setAssigned((before) => ({ ...before, [finding.mentionId]: event.target.value }))
                      }
                    ) })
                  ] }, finding.mentionId)) })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "填写相同分组名表示同一实体；每处都要有分组名。写入会重新计算建议代称。" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "button",
                  {
                    type: "button",
                    disabled: locked || grouped.length === 0 || grouped.some((item) => !assigned[item.mentionId]),
                    onClick: decideGrouping,
                    "data-resolve-decide": true,
                    children: "确认并重新绑定分组"
                  }
                )
              ] })
            ] }),
            snapshot ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "确认替换或保留原文" }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "复核行 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsx("select", { "data-review-row-select": true, value: rowId2, disabled: locked, onChange: (event) => setRowId(event.target.value), children: snapshot.listing.rows.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsxs("option", { value: item.rowId, children: [
                    materialLabel(item.documentId),
                    " · ",
                    categoryLabel(item.categoryId),
                    " · ",
                    item.text,
                    " · ",
                    riskLabel(item.risk)
                  ] }, item.rowId)) })
                ] }),
                row && entry ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
                  "原文：",
                  row.contextBefore,
                  /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: row.text }),
                  row.contextAfter,
                  "； 建议：",
                  row.suggestedToken ?? "无",
                  "；当前决定：",
                  decisionLabel(entry.state)
                ] }) : null,
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "review-quick-actions", role: "group", "aria-label": "选择复核决定", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "button",
                    {
                      type: "button",
                      "data-review-quick-kind": "confirm",
                      "aria-pressed": kind === "confirm",
                      disabled: locked || !row?.suggestedToken,
                      onClick: () => setKind("confirm"),
                      children: "确认建议替换"
                    }
                  ),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "button",
                    {
                      type: "button",
                      "data-review-quick-kind": "keep",
                      "aria-pressed": kind === "keep",
                      disabled: locked,
                      onClick: () => setKind("keep"),
                      children: "保留原文"
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", open: kind === "edit" || kind === "revoke", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "指定代称或撤销已有决定" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                    "操作 ",
                    /* @__PURE__ */ jsxRuntimeExports.jsxs("select", { "data-review-kind": true, value: kind, disabled: locked, onChange: (event) => setKind(event.target.value), children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "confirm", children: "确认建议" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "keep", children: "保留原文" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "edit", children: "指定代称" }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "revoke", children: "撤销当前决定" })
                    ] })
                  ] }),
                  kind === "edit" ? /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                    "指定代称 ",
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "input",
                      {
                        "data-review-edit-token": true,
                        value: token,
                        disabled: locked,
                        onChange: (event) => setToken(event.target.value)
                      }
                    )
                  ] }) : null
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
                  "本次选择：",
                  kind === "confirm" ? "确认建议替换" : kind === "keep" ? "保留原文" : kind === "edit" ? "指定代称" : "撤销当前决定",
                  "；点击下方按钮后保存。"
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "操作人标识 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "input",
                    {
                      value: actor,
                      disabled: locked,
                      onChange: (event) => setActor(event.target.value)
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || !row || !entry || !actor.trim() || kind === "confirm" && !row.suggestedToken || kind === "revoke" && entry.seq === null || kind === "edit" && !token.trim(), onClick: decideRow, "data-review-decide": true, children: "确认并写入这处决定" })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", "data-batch-tools": true, open: batchOpen, onToggle: (event) => {
                if (busy && !event.currentTarget.open) event.currentTarget.open = true;
                setBatchOpen(event.currentTarget.open);
              }, children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "批量复核（可选，先查看影响范围）" }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "操作 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("select", { value: batchKind, disabled: locked, onChange: (event) => {
                    setBatchKind(event.target.value);
                    changeBatch();
                  }, children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "replace", children: "批量替换" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "merge", children: "合并两个实体" })
                  ] })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "方式 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("select", { value: batchMethod, disabled: locked, onChange: (event) => {
                    setBatchMethod(event.target.value);
                    changeBatch();
                  }, children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "confirm", children: "接受建议代称" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "token", children: "使用指定代称" })
                  ] })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "范围轴 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("select", { value: axis, disabled: locked, onChange: (event) => {
                    setAxis(event.target.value);
                    setValues([]);
                    changeBatch();
                  }, children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "category", children: "类别" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "document", children: "材料" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "entity", children: "实体" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "row", children: "复核行" }),
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "risk", children: "风险" })
                  ] })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("fieldset", { disabled: locked, children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("legend", { children: "选择影响范围" }),
                  batchOptions.map((value) => /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { className: "case-choice", children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(
                      "input",
                      {
                        type: "checkbox",
                        checked: values.includes(value),
                        onChange: () => {
                          setValues((before) => before.includes(value) ? before.filter((item) => item !== value) : [...before, value]);
                          changeBatch();
                        }
                      }
                    ),
                    axis === "category" ? categoryLabel(value) : axis === "risk" ? riskLabel(value) : axis === "document" ? materialLabel(value) : value
                  ] }, value))
                ] }),
                batchMethod === "token" ? /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                  "指定代称 ",
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "input",
                    {
                      value: batchToken,
                      disabled: locked,
                      onChange: (event) => {
                        setBatchToken(event.target.value);
                        changeBatch();
                      }
                    }
                  )
                ] }) : null,
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "button",
                  {
                    type: "button",
                    disabled: locked || values.length === 0,
                    onClick: planBatch,
                    "data-batch-plan-button": true,
                    children: "查看批量影响计划"
                  }
                ),
                pendingBatch ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-batch-plan": true, children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
                    "计划影响 ",
                    pendingBatch.plan.affectedCount,
                    " 处， 已生效 ",
                    pendingBatch.plan.unchangedCount,
                    " 处。"
                  ] }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: pendingBatch.plan.affected.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { children: [
                    item.rowId,
                    "：",
                    item.stateBefore,
                    " → ",
                    item.nextKind,
                    " ",
                    item.nextToken
                  ] }, item.rowId)) }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx(
                    "button",
                    {
                      type: "button",
                      disabled: locked || !actor.trim(),
                      onClick: applyBatch,
                      "data-batch-apply": true,
                      children: "确认并写入批量决定"
                    }
                  )
                ] }) : null
              ] })
            ] }) : null
          ] }) : null
        ] })
      ]
    }
  );
}
const categoryLabels = Object.fromEntries(
  sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.label])
);
const scopeHints = {
  "this-occurrence": "只改选中的这一处。",
  "from-here-on": "这份材料里，从选区起点起的每一处同文都改；选区之前的同文不动。",
  "every-material": "每一份材料里的全部同文都改，包括选区之前的。"
};
const scopeLabelOf = (scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope] ?? scope;
const categoryLabelOf = (categoryId) => categoryLabels[categoryId] ?? categoryId;
const rank = { selection: 0, hit: 1 };
function drawRuns(text, from, to, marks, paragraphIndex, keyBase, points = unicodeCodePoints(text)) {
  const nodes = [];
  let cursor = from;
  let index = 0;
  while (index < marks.length) {
    const mark = marks[index];
    index += 1;
    if (mark.start >= to) break;
    const start = Math.max(mark.start, from);
    const end = Math.min(mark.end, to);
    if (end <= cursor) continue;
    if (start > cursor) nodes.push(points.slice(cursor, start).join(""));
    const inside = marks.filter((other) => other !== mark && other.start >= mark.start && other.end <= mark.end);
    nodes.push(
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        "mark",
        {
          "data-mark-kind": mark.kind,
          "data-mark-rule": mark.ruleId ?? "",
          "data-mark-span": mark.span,
          "data-segment-paragraph": paragraphIndex,
          "data-segment-span": `${start}-${end}`,
          children: drawRuns(text, start, end, inside, paragraphIndex, `${keyBase}:${mark.key}`, points)
        },
        `${keyBase}:${mark.key}`
      )
    );
    cursor = end;
  }
  if (cursor < to) nodes.push(points.slice(cursor, to).join(""));
  return nodes;
}
function ParagraphPane({ text, paragraphs, marks, label }) {
  const points = unicodeCodePoints(text);
  return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "manual-text", "data-manual-text": label, children: paragraphs.map((paragraph) => {
    const low = paragraph.textStart;
    const high = paragraph.textStart + paragraph.length;
    const mine = marks.filter((mark) => mark.start < high && low < mark.end).sort((left, right) => left.start - right.start || right.end - left.end || rank[left.kind] - rank[right.kind]);
    return /* @__PURE__ */ jsxRuntimeExports.jsx(
      "p",
      {
        className: "manual-paragraph",
        "data-paragraph": paragraph.index,
        "data-paragraph-span": `${low}-${high}`,
        "data-paragraph-length": paragraph.length,
        "data-paragraph-marks": mine.length,
        children: paragraph.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-empty", "data-paragraph-empty": "true", children: "（空段落）" }) : drawRuns(text, low, high, mine, paragraph.index, `p${paragraph.index}`, points)
      },
      paragraph.index
    );
  }) });
}
function SelectionBlock({ plan }) {
  const selection = plan.selection;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "dl",
    {
      className: "manual-selection",
      "data-manual-selection": true,
      "data-selection-document": selection.documentId,
      "data-selection-span": `${selection.start}-${selection.end}`,
      "data-selection-length": selection.length,
      "data-selection-paragraphs": selection.paragraphCount,
      "data-selection-pages": selection.pages.join(","),
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "材料" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: selection.documentId })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "坐标" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { "data-selection-coordinates": true, children: `[${selection.start}, ${selection.end})` })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "长度" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: `${selection.length} 字` })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "落在" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { "data-selection-lands": true, children: `${selection.paragraphCount} 个段落` + (selection.pages.length ? `、第 ${selection.pages.join("、")} 页` : "、未声明页码") })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "选中的字" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { className: "manual-selection-text", "data-selection-text": true, children: selection.text })
        ] })
      ]
    }
  );
}
function PlanBlock({ plan, labels: labels2 }) {
  const selection = plan.selection;
  const anchor = plan.materials.find((material2) => material2.documentId === selection.documentId);
  const segments = anchor === void 0 ? [] : manualHitSegments(anchor.paragraphs, selection.start, selection.end);
  const marks = segments.map((segment) => ({
    key: `selection:${segment.start}`,
    start: segment.start,
    end: segment.end,
    kind: "selection",
    ruleId: null,
    span: `${selection.start}-${selection.end}`
  }));
  const reach = manualReachOf(plan);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "section",
    {
      className: "manual-plan",
      "data-manual-plan": "selection",
      "data-plan-scope": plan.scope,
      "data-plan-scope-label": plan.scopeLabel,
      "data-plan-digest": plan.planDigest,
      "data-plan-hits": plan.hitCount,
      "data-plan-materials": plan.affectedMaterialCount,
      "data-plan-cross-material": plan.stats.crossMaterial ? "true" : "false",
      "data-plan-cross-material-hits": plan.crossMaterialHitCount,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "这一次选词会做什么" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(SelectionBlock, { plan }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { className: "manual-scopes", "data-manual-scopes": plan.scope, children: SENSITIVE_MANUAL_SCOPES.map((scope) => /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "li",
          {
            "data-scope-option": scope,
            "data-scope-active": scope === plan.scope ? "true" : "false",
            children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-scope-name", children: SENSITIVE_MANUAL_SCOPE_LABELS[scope] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-scope-hint", children: scopeHints[scope] })
            ]
          },
          scope
        )) }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "p",
          {
            className: "manual-token",
            "data-manual-token": true,
            "data-token-suggested": plan.token.suggested,
            "data-token-from": plan.token.suggestedFrom,
            "data-token-effective": plan.token.effective,
            "data-token-source": plan.token.source,
            "data-token-category": plan.token.categoryId,
            children: [
              `代称 ${plan.token.effective}（${categoryLabelOf(plan.token.categoryId)}）：` + (plan.token.suggestedFrom === "existing" ? `这些字在本案已有代称，沿用它而不是另起一个名字；` : `本案没有同文的代称，按类别标签铸造了最低未占用的序号；`),
              plan.token.source === "lawyer" ? `当前用的是律师填写的代称 ${plan.token.effective}（建议值 ${plan.token.suggested}）。` : "律师没有改动建议，用的就是建议本身。"
            ]
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "p",
          {
            className: "manual-reach",
            "data-manual-reach": true,
            "data-reach-hits": plan.hitCount,
            "data-reach-materials": plan.affectedMaterialCount,
            "data-reach-characters": reach.total,
            "data-reach-characters-engine": plan.stats.redactedCharacterCount,
            children: `影响 ${plan.affectedMaterialCount} 份材料、${plan.hitCount} 处、共 ${reach.total} 字` + (plan.stats.crossMaterial ? `——跨材料命中 ${plan.crossMaterialHitCount} 处，所以这一条规则会同时改动别份材料。` : "——只落在一份材料里。") + `（枚举自身求和 ${reach.total} 字，引擎统计 ${plan.stats.redactedCharacterCount} 字。）`
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { className: "manual-by-material", "data-manual-by-material": true, children: plan.byMaterial.map((entry) => /* @__PURE__ */ jsxRuntimeExports.jsx(
          "li",
          {
            "data-plan-material": entry.documentId,
            "data-plan-material-hits": entry.hitCount,
            "data-plan-material-characters": entry.redactedCharacterCount,
            children: `${labels2?.[entry.documentId] ?? entry.documentId}：${entry.hitCount} 处、${entry.redactedCharacterCount} 字`
          },
          entry.documentId
        )) }),
        plan.subsumed.length ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "manual-subsumed", "data-manual-subsumed": plan.subsumed.length, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("h4", { children: [
            "被整段盖住的既有实体（",
            plan.subsumed.length,
            "）"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "这些是引擎已经找到的值，整段落在命中里。只盖住一半的不在这个名单上—— 那样的选区会被拒掉，因为剩下的半截还是那个值。" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: plan.subsumed.map((entry) => /* @__PURE__ */ jsxRuntimeExports.jsx(
            "li",
            {
              "data-subsumed-row": entry.rowId,
              "data-subsumed-document": entry.documentId,
              "data-subsumed-span": `${entry.start}-${entry.end}`,
              children: `${entry.rowId} · ${entry.documentId} [${entry.start}, ${entry.end})`
            },
            `${entry.rowId}:${entry.start}`
          )) })
        ] }) : null,
        plan.materials.map((material2) => {
          const materialMarks = (material2.documentId === selection.documentId ? marks : []).concat(material2.hits.map((hit) => ({
            key: `hit:${hit.start}`,
            start: hit.start,
            end: hit.end,
            kind: "hit",
            ruleId: null,
            span: `${hit.start}-${hit.end}`
          })));
          return /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "article",
            {
              className: "manual-material",
              "data-plan-material-block": material2.documentId,
              "data-material-text-length": unicodeCodePointLength(material2.text),
              "data-material-paragraphs": material2.paragraphs.length,
              "data-material-pages": material2.pages === null ? "" : material2.pages.length,
              "data-material-hits": material2.hits.length,
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("h4", { children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: labels2?.[material2.documentId] ?? material2.documentId }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-material-facts", children: `原文 ${unicodeCodePointLength(material2.text)} 字 · ${material2.paragraphs.length} 个段落 · ` + (material2.pages === null ? "未声明页码" : `${material2.pages.length} 页`) })
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  ParagraphPane,
                  {
                    text: material2.text,
                    paragraphs: material2.paragraphs,
                    marks: materialMarks,
                    label: material2.documentId
                  }
                ),
                /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { className: "manual-hits", "data-hits-of": material2.documentId, children: material2.hits.map((hit) => /* @__PURE__ */ jsxRuntimeExports.jsxs(
                  "li",
                  {
                    "data-hit-document": hit.documentId,
                    "data-hit-span": `${hit.start}-${hit.end}`,
                    "data-hit-paragraphs": `${hit.firstParagraph}-${hit.lastParagraph}`,
                    "data-hit-segments": hit.segments.length,
                    "data-hit-pages": hit.pages.join(","),
                    children: [
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-hit-span", children: `[${hit.start}, ${hit.end})` }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-hit-word", children: hit.text }),
                      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-hit-where", children: `第 ${hit.firstParagraph}–${hit.lastParagraph} 段 · ${hit.segments.length} 个分段` + (hit.pages.length ? ` · 第 ${hit.pages.join("、")} 页` : " · 未声明页码") })
                    ]
                  },
                  `${hit.documentId}:${hit.start}`
                )) })
              ]
            },
            material2.documentId
          );
        })
      ]
    }
  );
}
function RulesBlock({ draft, onRevoke, disabled }) {
  const ordered = [...draft.rules].sort((left, right) => left.seq - right.seq);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "manual-rules", "data-manual-rules": ordered.length, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("h3", { children: [
      "规则（",
      ordered.length,
      " 条，在效 ",
      draft.stats.inForceCount,
      " 条）"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-rules-note", "data-manual-rules-note": true, children: "规则清单里只有坐标与摘要：被选中的字不进日记，值的身份由摘要具名。 撤销是追加一条记录，不是删掉一条——所以已撤销的规则仍然列在这里。" }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: ordered.map((rule) => /* @__PURE__ */ jsxRuntimeExports.jsxs(
      "li",
      {
        className: "manual-rule",
        "data-manual-rule": rule.ruleId,
        "data-rule-seq": rule.seq,
        "data-rule-in-force": rule.inForce ? "true" : "false",
        "data-rule-revoked-by": rule.revokedBy ?? "",
        "data-rule-scope": rule.scope,
        "data-rule-token": rule.token,
        "data-rule-category": rule.categoryId,
        "data-rule-hits": rule.hitCount,
        "data-rule-document": rule.documentId,
        "data-rule-span": `${rule.start}-${rule.end}`,
        "data-rule-value-digest": rule.valueDigest,
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-rule-id", children: rule.ruleId }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-rule-facts", children: `${scopeLabelOf(rule.scope)} · ${rule.documentId} [${rule.start}, ${rule.end}) · ${rule.hitCount} 处 · 代称 ${rule.token}` }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-rule-digest", "data-rule-digest-short": rule.valueDigest.slice(0, 12), children: `摘要 ${rule.valueDigest.slice(0, 12)}…` }),
          rule.inForce ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              className: "manual-revoke",
              "data-revoke-rule": rule.ruleId,
              disabled,
              onClick: () => onRevoke?.(rule.ruleId),
              children: "撤销这一条"
            }
          ) : /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-revoked", "data-rule-withdrawn": rule.ruleId, children: `已撤销（第 ${rule.revokedBy} 条记录）` })
        ]
      },
      rule.ruleId
    )) })
  ] });
}
function DraftDocument({ document: document2, labels: labels2 }) {
  let index = 0;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "article",
    {
      className: "manual-draft-document",
      "data-draft-document": document2.documentId,
      "data-draft-length": document2.length,
      "data-draft-hits": document2.replacedHitCount,
      "data-draft-redacted": document2.redactedCharacterCount,
      "data-draft-plain": document2.plainCharacterCount,
      "data-draft-token": document2.tokenCharacterCount,
      "data-draft-pieces": document2.pieces.length,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("h4", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: labels2?.[document2.documentId] ?? document2.documentId }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-material-facts", children: `草稿 ${document2.length} 字 · ${document2.replacedHitCount} 处被替换、共 ${document2.redactedCharacterCount} 字 · 未动的 ${document2.plainCharacterCount} 字 + 代称 ${document2.tokenCharacterCount} 字` })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-draft-text", "data-draft-text": document2.documentId, children: document2.pieces.map((piece) => {
          index += 1;
          return piece.kind === "token" ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            "mark",
            {
              "data-piece-kind": "token",
              "data-piece-rule": piece.ruleId,
              "data-piece-index": index,
              children: piece.text
            },
            `${piece.ruleId}:${index}`
          ) : /* @__PURE__ */ jsxRuntimeExports.jsx("span", { "data-piece-kind": "plain", "data-piece-index": index, children: piece.text }, `plain:${index}`);
        }) })
      ]
    }
  );
}
function ManualRulePanel({ plan, draft, documentLabels, state, onRevoke, disabled }) {
  const refused = reactExports.useRef(null);
  const refusedPlan = reactExports.useRef(null);
  const built = reactExports.useMemo(() => {
    const parsed = sensitiveManualDraftSchema.safeParse(draft);
    return parsed.success ? { document: parsed.data, code: null } : { document: null, code: "SENSITIVE_MANUAL_INPUT_INVALID" };
  }, [draft]);
  const builtPlan = reactExports.useMemo(() => {
    if (plan === null || plan === void 0) return { document: null, code: null, absent: true };
    const parsed = sensitiveManualPlanSchema.safeParse(plan);
    return parsed.success ? {
      document: parsed.data,
      code: null,
      absent: false
    } : {
      document: null,
      code: "SENSITIVE_MANUAL_INPUT_INVALID",
      absent: false
    };
  }, [plan]);
  const document2 = built.document;
  const planValue = builtPlan.document;
  const code = built.code ?? "SENSITIVE_MANUAL_INPUT_INVALID";
  const planCode = builtPlan.code ?? "SENSITIVE_MANUAL_INPUT_INVALID";
  reactExports.useEffect(() => {
    if (!document2) refused.current?.focus();
    else if (planCode !== null && !builtPlan.absent) refusedPlan.current?.focus();
  }, [document2, planCode, builtPlan.absent]);
  if (!document2) {
    return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "manual-panel", "data-manual-panel": "refused", children: /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-refusal", role: "alert", tabIndex: -1, ref: refused, "data-manual-refusal": code, children: `${code}：${sensitiveManualMessages[code]}` }) });
  }
  const stats = document2.stats;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    "div",
    {
      className: "manual-panel",
      "data-manual-panel": "draft",
      "data-manual-version": document2.manualVersion,
      "data-manual-rule-count": stats.ruleCount,
      "data-manual-in-force": stats.inForceCount,
      "data-manual-revoked": stats.revokedCount,
      "data-manual-hits": stats.hitCount,
      "data-manual-tokens": stats.tokenCount,
      "data-manual-draft-length": stats.draftLength,
      "data-manual-source-length": stats.sourceLength,
      "data-manual-affected-materials": stats.affectedMaterialCount,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("header", { className: "manual-head", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { children: "人工选词规则" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-summary", "data-manual-summary": true, children: `${document2.documents.length} 份材料 · ${stats.ruleCount} 条规则（在效 ${stats.inForceCount}、已撤销 ${stats.revokedCount}）· ${stats.hitCount} 处命中 · 替换掉 ${stats.redactedCharacterCount} 字 · 草稿 ${stats.draftLength} 字（原文 ${stats.sourceLength} 字）` }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { className: "manual-legend", "data-manual-legend": true, children: SENSITIVE_MANUAL_SCOPES.map((scope) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { "data-legend-scope": scope, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-scope-name", children: SENSITIVE_MANUAL_SCOPE_LABELS[scope] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "manual-scope-hint", children: scopeHints[scope] })
          ] }, scope)) }),
          stats.unplacedRowCount ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-unplaced", role: "status", "data-manual-unplaced": stats.unplacedRowCount, children: `本案仍有 ${stats.unplacedRowCount} 行没有被引擎落位。规则照样生效，但这不等于本案已经处理完——还剩多少、算不算干净，是决定层的问题，不由本面板下结论。` }) : null,
          state === null || state === void 0 ? null : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-state", "data-manual-state": state.length, children: `整批规则的状态是这一个字符串（${state.length} 字节），读回来就是这一屏的输入；本面板自己不留状态，所以换一步再回来没有可丢的东西。` })
        ] }),
        builtPlan.absent ? /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "manual-plan", "data-manual-plan": "none", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "还没有选区" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-noplan", children: "在材料里框选一段文字，这里会先给出它落在哪几个段落、叫什么、会改到几处，再决定要不要落成规则。" })
        ] }) : planValue === null ? /* @__PURE__ */ jsxRuntimeExports.jsx("section", { className: "manual-plan", "data-manual-plan": "refused", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
          "p",
          {
            className: "manual-refusal",
            role: "alert",
            tabIndex: -1,
            ref: refusedPlan,
            "data-manual-plan-refusal": planCode,
            children: `${planCode}：${sensitiveManualMessages[planCode]}`
          }
        ) }) : /* @__PURE__ */ jsxRuntimeExports.jsx(PlanBlock, { plan: planValue, labels: documentLabels }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(RulesBlock, { draft: document2, onRevoke, disabled }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "manual-draft", "data-manual-draft": true, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "组合后的草稿" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "manual-draft-note", "data-manual-draft-note": true, children: "草稿是从原文与在效规则重算出来的，不是上一份草稿改出来的； 所以撤销一条规则时，别条规则已经盖住的字不会跟着回来。" }),
          document2.documents.map((entry) => /* @__PURE__ */ jsxRuntimeExports.jsx(DraftDocument, { document: entry, labels: documentLabels }, entry.documentId))
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("footer", { className: "manual-footer", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "撤销是追加一条记录：被撤销的规则不再参与拼接，但它在日记里仍然可查， 「谁在什么时候撤掉了哪一条」有答案。本面板只把这条意图交给调用者。" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "这一层不做决定：某一处保不保留属于逐条复核，批量范围属于批量复核。 本层未接工作台入口，也不改动任何原文。" })
        ] })
      ]
    }
  );
}
function manualSelectionOffsets(text, start, end) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) throw new Error("Invalid text selection");
  const before = text.slice(0, start);
  const selected = text.slice(start, end);
  if (before.endsWith("\uD800") || /[\uD800-\uDBFF]$/u.test(before) || /^[\uDC00-\uDFFF]/u.test(selected) || /[\uD800-\uDBFF]$/u.test(selected)) throw new Error("Selection splits a Unicode character");
  return { start: Array.from(before).length, end: Array.from(text.slice(0, end)).length };
}
const envelope$2 = (workspaceId) => ({
  protocolVersion: 1,
  requestId: crypto.randomUUID(),
  workspaceId
});
async function ask$1(request, parse) {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer))
    throw new Error("应答与请求不一致（INVALID_RESPONSE）");
  return parse.parse(answer.result);
}
function ManualWorkbenchPanel({ workspace, disabled, onBusyChange }) {
  const [preview, setPreview] = reactExports.useState(null);
  const [draft, setDraft] = reactExports.useState(null);
  const [plan, setPlan] = reactExports.useState(null);
  const [selection, setSelection] = reactExports.useState(null);
  const [documentId2, setDocumentId] = reactExports.useState("");
  const [categoryId, setCategoryId] = reactExports.useState(sensitiveCategoryIdSchema.options[0]);
  const [scope, setScope] = reactExports.useState(SENSITIVE_MANUAL_SCOPES[0]);
  const [token, setToken] = reactExports.useState("");
  const [actor, setActor] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState(false);
  const [error, setError] = reactExports.useState("");
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  const workspaceId = workspace?.workspaceId;
  const currentWorkspaceId = reactExports.useRef(workspaceId);
  currentWorkspaceId.current = workspaceId;
  reactExports.useEffect(() => {
    setPreview(null);
    setDraft(null);
    setPlan(null);
    setSelection(null);
    setDocumentId("");
    setError("");
  }, [workspaceId]);
  const current = preview?.documents.find((document2) => document2.documentId === documentId2);
  const invalidSelection = !selection || selection.documentId !== documentId2 || selection.end <= selection.start;
  const locked = busy || disabled || !workspaceId;
  const requestFields = () => ({
    documentId: documentId2,
    start: selection.start,
    end: selection.end,
    categoryId,
    scope,
    token: token || null
  });
  async function perform(work) {
    if (locked) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure2) {
      setError(failure2 instanceof Error ? failure2.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  const load = () => perform(async () => {
    if (!workspaceId) return;
    const currentDraft = await ask$1({ ...envelope$2(workspaceId), action: "manual.state" }, sensitiveManualDraftSchema);
    const currentPreview = await ask$1(
      { ...envelope$2(workspaceId), action: "review.preview", layout: "full" },
      sensitivePreviewSchema
    );
    if (currentWorkspaceId.current === workspaceId) {
      setDraft(currentDraft);
      setPreview(currentPreview);
      setDocumentId(currentPreview.documents[0]?.documentId ?? "");
    }
  });
  const planSelection = () => perform(async () => {
    if (!workspaceId || invalidSelection) return;
    setPlan(await ask$1(
      { ...envelope$2(workspaceId), action: "manual.plan", ...requestFields() },
      sensitiveManualPlanSchema
    ));
  });
  const apply = () => perform(async () => {
    if (!workspaceId || !plan || !actor.trim()) return;
    setDraft(await ask$1(
      {
        ...envelope$2(workspaceId),
        action: "manual.apply",
        ...requestFields(),
        scopeDigest: plan.planDigest,
        actor: actor.trim(),
        clientToken: crypto.randomUUID()
      },
      sensitiveManualDraftSchema
    ));
    setPlan(null);
    setSelection(null);
  });
  const revoke = (ruleId2) => perform(async () => {
    if (!workspaceId || !actor.trim()) return;
    setDraft(await ask$1({
      ...envelope$2(workspaceId),
      action: "manual.revoke",
      ruleId: ruleId2,
      actor: actor.trim(),
      clientToken: crypto.randomUUID()
    }, sensitiveManualDraftSchema));
    setPlan(null);
  });
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "import-card", "aria-labelledby": "manual-workbench-title", "data-manual-workbench": true, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "人工选词" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "manual-workbench-title", children: "选择原文并先看影响范围" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "规则会写入本案件的审计日记。发布仍需完成全部复核与安全检查。" })
    ] }),
    error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", className: "workspace-error", children: error }) : null,
    preview && draft ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "材料 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("select", { value: documentId2, disabled: locked, onChange: (event) => {
          setDocumentId(event.target.value);
          setSelection(null);
          setPlan(null);
        }, children: preview.documents.map((document2) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: document2.documentId, children: document2.documentId }, document2.documentId)) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "原文选区 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "textarea",
          {
            readOnly: true,
            value: current?.source.text ?? "",
            disabled: locked,
            onSelect: (event) => {
              const field = event.currentTarget;
              try {
                setSelection({
                  documentId: documentId2,
                  ...manualSelectionOffsets(field.value, field.selectionStart, field.selectionEnd)
                });
                setError("");
              } catch {
                setSelection(null);
                setError("选区边界不能落在 Unicode 字符内部。");
              }
              setPlan(null);
            }
          }
        )
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: selection && selection.documentId === documentId2 ? `已选 ${selection.start}–${selection.end}` : "请在原文框中选中要替换的文字。" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "类别 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("select", { value: categoryId, disabled: locked, onChange: (event) => {
          setCategoryId(event.target.value);
          setPlan(null);
        }, children: sensitiveCategoryIdSchema.options.map((id) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: id, children: id }, id)) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "范围 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("select", { value: scope, disabled: locked, onChange: (event) => {
          setScope(event.target.value);
          setPlan(null);
        }, children: SENSITIVE_MANUAL_SCOPES.map((value) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value, children: SENSITIVE_MANUAL_SCOPE_LABELS[value] }, value)) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "指定代称（可留空使用建议）",
        /* @__PURE__ */ jsxRuntimeExports.jsx("input", { value: token, disabled: locked, onChange: (event) => {
          setToken(event.target.value);
          setPlan(null);
        } })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
        "操作人标识 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("input", { value: actor, disabled: locked, onChange: (event) => setActor(event.target.value) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || invalidSelection, onClick: planSelection, children: "查看影响范围" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || !plan || !actor.trim(), onClick: apply, children: "确认并写入规则" })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(ManualRulePanel, { plan, draft, disabled: locked || !actor.trim(), onRevoke: revoke })
    ] }) : workspaceId ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { children: /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", "data-manual-load": true, disabled: locked, onClick: load, children: busy ? "正在读取本案材料与规则…" : "读取人工规则与原文" }) }) : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "请先打开案件。" })
  ] });
}
Object.fromEntries(
  sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.label])
);
new Set(Object.keys(sensitiveRegionMessages));
const permilleToPercent = (permille) => `${permille / 10}%`;
function VerifiedSafePage({ page: page2, output, image }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "region-page", "data-verified-safe-page": page2.page, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx("h4", { children: `安全衍生页 ${page2.page} · ${page2.width}×${page2.height}` }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "region-overlay", style: { aspectRatio: `${page2.width} / ${page2.height}` }, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        "img",
        {
          className: "region-picture",
          "data-safe-picture": page2.page,
          src: `data:image/png;base64,${image}`,
          width: page2.width,
          height: page2.height,
          alt: `第 ${page2.page} 页已核验的安全衍生图片`
        }
      ),
      page2.boxes.map((box2) => {
        const rect = regionBoxRect(box2.bbox, page2.width, page2.height);
        return /* @__PURE__ */ jsxRuntimeExports.jsx(
          "span",
          {
            className: "region-box",
            "data-safe-box": box2.blockId,
            "data-box-bbox": box2.bbox.join(","),
            style: {
              left: permilleToPercent(rect.leftPermille),
              top: permilleToPercent(rect.topPermille),
              width: permilleToPercent(rect.widthPermille),
              height: permilleToPercent(rect.heightPermille)
            },
            title: `${box2.blockId} · 行 ${box2.rowIds.join("、")} · 人工规则 ${box2.ruleIds.join("、")}`
          },
          box2.blockId
        );
      })
    ] }),
    output ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { "data-safe-pixels": true, children: `遮框 ${output.boxCount} 个 · 框内 ${output.boxPixelCount} 像素 · 实际改变 ${output.changedPixelCount} 像素 · 填充色 ${output.filledPixelCount} 像素 · 框外变化 ${output.outsideChangedPixelCount} 像素` }) : /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "重启后按当前清单与来源重新核验此页。" }),
    output ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: `图片摘要 ${output.sha256.slice(0, 16)}…` }) : null
  ] });
}
const blockerLabels = {
  POLICY_SCAN_STALE: "策略与扫描不一致",
  SCAN_RESOLUTION_STALE: "扫描与分组不一致",
  OCR_SOURCE_CHANGED: "OCR 来源已变化或不可用",
  MANUAL_SPAN_SPLIT: "人工选词跨越识别区块",
  UNRESOLVED_CONFLICT: "仍有未解决的分组冲突",
  UNDECIDED: "仍有未完成的律师决定",
  PREVIEW_NOT_CONFIRMED: "尚未核对当前文本预览",
  PREVIEW_STALE: "文本预览已变化",
  IMAGE_NOT_RENDERED: "尚无安全图片",
  IMAGE_STALE: "安全图片与当前决定不一致"
};
function RegionPlanPanel({ workspace, disabled, onBusyChange }) {
  const [suggestion, setSuggestion] = reactExports.useState(null);
  const [finalPlan, setFinalPlan] = reactExports.useState(null);
  const [render, setRender] = reactExports.useState(null);
  const [safePage, setSafePage] = reactExports.useState(null);
  const [preview, setPreview] = reactExports.useState(null);
  const [previewDigest, setPreviewDigest] = reactExports.useState(null);
  const [confirmedPreviewDigest, setConfirmedPreviewDigest] = reactExports.useState(null);
  const [readiness, setReadiness] = reactExports.useState(null);
  const [error, setError] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState(false);
  const workspaceId = workspace?.workspaceId;
  const currentWorkspaceId = reactExports.useRef(workspaceId);
  const renderToken = reactExports.useRef(null);
  const confirmToken = reactExports.useRef(null);
  currentWorkspaceId.current = workspaceId;
  reactExports.useEffect(() => {
    setSuggestion(null);
    setFinalPlan(null);
    setRender(null);
    setSafePage(null);
    setPreview(null);
    setPreviewDigest(null);
    setConfirmedPreviewDigest(null);
    setReadiness(null);
    setError("");
    setBusy(false);
    renderToken.current = null;
    confirmToken.current = null;
  }, [workspaceId]);
  reactExports.useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  reactExports.useEffect(() => () => onBusyChange(false), [onBusyChange]);
  const current = (id) => currentWorkspaceId.current === id;
  async function ask2(input) {
    const readOnly = input.action === "region.plan" || input.action === "region.final-plan" || input.action === "region.page" || input.action === "review.preview" || input.action === "review.readiness";
    const answer = readOnly ? await readCaseAction(
      input,
      (request2) => window.caseActions.request(request2),
      { retries: 12, retryMs: 1e3, isCurrent: () => current(input.workspaceId) }
    ) : await window.caseActions.request(input);
    if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
    if (!readOnly && !matchesCaseResponse(input, answer))
      throw new Error("案件应答无效（INVALID_RESPONSE）");
    return answer.result;
  }
  async function perform(action) {
    if (!workspaceId || disabled || busy) return;
    setBusy(true);
    setError("");
    try {
      await action(workspaceId);
    } catch (failure2) {
      if (current(workspaceId)) setError(failure2 instanceof Error ? failure2.message : "图片复核失败");
    } finally {
      if (current(workspaceId)) setBusy(false);
    }
  }
  const request = (id, action, extra = {}) => ({
    protocolVersion: 1,
    requestId: crypto.randomUUID(),
    workspaceId: id,
    action,
    ...extra
  });
  const inspect = () => perform(async (id) => {
    const result = sensitiveRegionPlanSchema.parse(await ask2(request(id, "region.plan")));
    if (current(id)) setSuggestion(result);
  });
  const planFinal = () => perform(async (id) => {
    setFinalPlan(null);
    setRender(null);
    setSafePage(null);
    setPreview(null);
    setPreviewDigest(null);
    setConfirmedPreviewDigest(null);
    setReadiness(null);
    renderToken.current = null;
    confirmToken.current = null;
    const result = finalRegionPlanSchema.parse(await ask2(request(id, "region.final-plan")));
    if (current(id)) setFinalPlan(result);
  });
  const renderFinal = () => perform(async (id) => {
    if (!finalPlan?.publishable) return;
    setRender(null);
    setSafePage(null);
    setReadiness(null);
    renderToken.current ??= crypto.randomUUID();
    const result = regionRenderResultSchema.parse(await ask2(request(id, "region.render", {
      planDigest: finalPlan.planDigest,
      clientToken: renderToken.current
    })));
    if (current(id)) setRender({ ...result, version: "region-manifest-v1", workspaceId: id });
  });
  const showPage = (documentId2, page2) => perform(async (id) => {
    const renderDigest = render?.renderDigest ?? readiness?.renderDigest;
    if (!renderDigest) return;
    setSafePage(null);
    const result = regionPageResultSchema.parse(await ask2(request(id, "region.page", {
      renderDigest,
      documentId: documentId2,
      page: page2
    })));
    const metadata = render?.pages.find((item) => item.documentId === documentId2 && item.page === page2);
    if (result.renderDigest !== renderDigest || render && (!metadata || result.sha256 !== metadata.sha256))
      throw new Error("安全页与清单不一致（SENSITIVE_REGION_MANIFEST_TAMPERED）");
    if (current(id)) setSafePage(result);
  });
  const inspectPreview = () => perform(async (id) => {
    if (!finalPlan) return;
    setPreview(null);
    setPreviewDigest(null);
    setConfirmedPreviewDigest(null);
    setReadiness(null);
    confirmToken.current = null;
    const result = sensitivePreviewSchema.parse(await ask2(request(id, "review.preview")));
    const digest2 = await readinessPreviewDigest(result, finalPlan.contextDigest);
    if (current(id)) {
      setPreview(result);
      setPreviewDigest(digest2);
    }
  });
  const confirmPreview = () => perform(async (id) => {
    if (!preview || !previewDigest) return;
    confirmToken.current ??= crypto.randomUUID();
    const result = previewConfirmationSchema.parse(await ask2(request(
      id,
      "review.confirm-preview",
      {
        expectedPreviewDigest: previewDigest,
        clientToken: confirmToken.current
      }
    )));
    if (result.previewDigest !== previewDigest)
      throw new Error("预览确认应答与当前预览不一致（INVALID_RESPONSE）");
    if (current(id)) setConfirmedPreviewDigest(result.previewDigest);
  });
  const checkReadiness = () => perform(async (id) => {
    const result = reviewReadinessSchema.parse(await ask2(request(id, "review.readiness", {
      expectedPreviewDigest: previewDigest
    })));
    if (current(id)) setReadiness(result);
  });
  const pagePlan = finalPlan?.materials.find((material2) => material2.documentId === safePage?.documentId)?.pages.find((page2) => page2.page === safePage?.page);
  const pageOutput = render?.pages.find((page2) => page2.documentId === safePage?.documentId && page2.page === safePage?.page);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "import-card", "aria-labelledby": "region-plan-title", "data-region-plan": true, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "复核最后一步" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { id: "region-plan-title", children: "核对最终结果与预览" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "生成最终计划，核对文本和安全图片，再明确确认当前预览。发布前还会重新检查。" })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "region-actions", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", onClick: planFinal, disabled: disabled || busy || !workspaceId, children: "重算最终遮挡计划" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", onClick: renderFinal, disabled: disabled || busy || !finalPlan?.publishable, children: "生成安全图片" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", onClick: inspectPreview, disabled: disabled || busy || !finalPlan, children: "核对当前文本预览" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "button",
          onClick: confirmPreview,
          disabled: disabled || busy || !preview || !previewDigest,
          children: "确认当前文本预览"
        }
      ),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", onClick: checkReadiness, disabled: disabled || busy || !workspaceId, children: "复核就绪检查" })
    ] }),
    busy ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "正在核对案件盘上状态…" }) : null,
    error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "alert", className: "workspace-error", children: error }) : null,
    /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", "data-coordinate-tools": true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "图片坐标建议与区块明细（按需查看）" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", onClick: inspect, disabled: disabled || busy || !workspaceId, children: "生成 OCR 坐标建议" }),
      suggestion ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-region-suggestion": true, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: `OCR 建议：${suggestion.stats.materialCount} 份材料、${suggestion.stats.pageCount} 页，${suggestion.stats.boxCount} 个建议框；${suggestion.stats.blockingCount} 行尚需复核。` }),
        suggestion.materials.map((material2) => /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { title: material2.documentId, children: materialLabel(material2.documentId) }),
          material2.pages.map((page2) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("h4", { children: `第 ${page2.page} 页 · ${page2.width}×${page2.height}` }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: `OCR 页图摘要 ${page2.imageSha256.slice(0, 16)}…` }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("table", { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("caption", { children: "OCR 区块与建议坐标" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("thead", { children: /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "区块" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "识别文字" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("th", { children: "坐标" })
              ] }) }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("tbody", { children: page2.boxes.map((box2) => {
                const block2 = page2.blocks.find((item) => item.blockId === box2.blockId);
                return /* @__PURE__ */ jsxRuntimeExports.jsxs("tr", { children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: box2.blockId }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: block2?.text ?? "" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("td", { children: box2.bbox.join(", ") })
                ] }, box2.blockId);
              }) })
            ] })
          ] }, page2.page))
        ] }, material2.documentId))
      ] }) : null
    ] }),
    finalPlan ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-final-region-plan": true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: `最终计划：${finalPlan.materials.length} 份材料，${finalPlan.materials.flatMap((m) => m.pages).length} 页；` + (finalPlan.publishable ? "可生成安全衍生页。" : `仍阻断：${finalPlan.blockers.join("、")}。`) }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "查看最终遮挡坐标明细" }),
        finalPlan.materials.map((material2) => /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { title: material2.documentId, children: materialLabel(material2.documentId) }),
          material2.pages.map((page2) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("h4", { children: `第 ${page2.page} 页：${page2.boxes.length} 个最终遮框` }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: page2.boxes.map((box2) => /* @__PURE__ */ jsxRuntimeExports.jsx("li", { children: `${box2.blockId} [${box2.bbox.join(", ")}] · 决定 ${box2.rowIds.join("、") || "无"} · 人工规则 ${box2.ruleIds.join("、") || "无"}` }, box2.blockId)) })
          ] }, page2.page))
        ] }, material2.documentId))
      ] })
    ] }) : null,
    render ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-safe-render": true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: `已提交安全图片清单 ${render.renderDigest.slice(0, 16)}…；展示前逐页复核来源和文件。` }),
      render.pages.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "button",
          disabled: disabled || busy,
          onClick: () => showPage(item.documentId, item.page),
          children: `查看 ${materialLabel(item.documentId)} 第 ${item.page} 页安全图片`
        },
        `${item.documentId}-${item.page}`
      ))
    ] }) : null,
    !render && readiness?.renderDigest && finalPlan ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-safe-render": true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: `当前安全图片清单 ${readiness.renderDigest.slice(0, 16)}…；重启后每次展示仍重新核验。` }),
      finalPlan.materials.flatMap((material2) => material2.pages.map((page2) => /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "button",
          disabled: disabled || busy,
          onClick: () => showPage(material2.documentId, page2.page),
          children: `查看 ${materialLabel(material2.documentId)} 第 ${page2.page} 页安全图片`
        },
        `${material2.documentId}-${page2.page}`
      )))
    ] }) : null,
    safePage && pagePlan ? /* @__PURE__ */ jsxRuntimeExports.jsx(VerifiedSafePage, { page: pagePlan, output: pageOutput ?? null, image: safePage.image }) : null,
    preview ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-review-preview": true, children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "当前文本预览" }),
      preview.documents.map((document2) => /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h4", { title: document2.documentId, children: materialLabel(document2.documentId) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("pre", { children: document2.agent?.text ?? "当前分组尚不能生成 Agent 文本" })
      ] }, document2.documentId)),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: `预览摘要 ${previewDigest?.slice(0, 16)}…；复核检查会重新计算。` }),
      confirmedPreviewDigest === previewDigest ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "已记录这版文本预览的人工确认；发布前仍会核验案件变化。" }) : null
    ] }) : null,
    readiness ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { "data-review-readiness": true, "data-ready": readiness.ready ? "true" : "false", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: readiness.ready ? "当前案件复核检查通过" : "仍有复核阻断" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "该结果只说明当前案件条件；发布前仍会重新校验。" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: readiness.blockers.map((blocker) => /* @__PURE__ */ jsxRuntimeExports.jsx("li", { "data-blocker": blocker, children: `${blocker}：${blockerLabels[blocker]}` }, blocker)) })
    ] }) : null
  ] });
}
async function publishedMaterialPath(releaseId, sourceId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(releaseId))
    throw new Error("发布版本标识不符合约定");
  const encode = new TextEncoder();
  const prefix = encode.encode(`WB04a-safe-document-v1\0${releaseId}`);
  const source = encode.encode(sourceId);
  const input = new Uint8Array(prefix.length + 4 + source.length);
  input.set(prefix);
  new DataView(input.buffer).setUint32(prefix.length, source.length, false);
  input.set(source, prefix.length + 4);
  const digest2 = new Uint8Array(await crypto.subtle.digest("SHA-256", input)).slice(0, 16);
  digest2[6] = digest2[6] & 15 | 64;
  digest2[8] = digest2[8] & 63 | 128;
  const hex = Array.from(digest2, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return `versions/${releaseId}/documents/${id}.md`;
}
function publicationStatusLabel(status, observation) {
  if (observation === "uncertain") return "当前发布状态待核对";
  if (observation !== "observed" || status === null) return "尚未读取发布状态";
  return status.current?.releaseId ?? "尚未发布";
}
const mappingStatusView = strictObject({
  state: _enum(["missing", "ready", "invalid"]),
  resolutionDigest: string().regex(/^[0-9a-f]{64}$/).nullable()
});
const envelope$1 = (workspaceId) => ({
  protocolVersion: 1,
  requestId: crypto.randomUUID(),
  workspaceId
});
async function askMapping(request, schema) {
  let raw;
  try {
    raw = await window.caseActions.request(request);
  } catch {
    throw new Error("未收到有效应答，请重新读取映射状态（TRANSPORT_ERROR）。");
  }
  const parsed = caseResponseSchema.safeParse(raw);
  if (!parsed.success || !matchesCaseResponse(request, parsed.data))
    throw new Error("映射应答与请求不一致（INVALID_RESPONSE）。");
  const answer = parsed.data;
  if (!answer.ok) throw new Error(`映射操作未完成（${answer.error.code}），请重新读取映射状态。`);
  const result = schema.safeParse(answer.result);
  if (!result.success) throw new Error("映射应答内容无效（INVALID_RESPONSE）。");
  return result.data;
}
function MappingVaultPanel({ workspaceId, disabled, onBusyChange }) {
  const current = reactExports.useRef({ workspaceId });
  if (current.current.workspaceId !== workspaceId) current.current = { workspaceId };
  const scope = current.current;
  const mounted = reactExports.useRef(false);
  const running = reactExports.useRef(null);
  const busyChange = reactExports.useRef(onBusyChange);
  busyChange.current = onBusyChange;
  const intent = reactExports.useRef(null);
  const [busyScope, setBusyScope] = reactExports.useState(null);
  const [view, setView] = reactExports.useState({ scope, status: null, error: "", message: "" });
  const status = view.scope === scope ? view.status : null;
  const busy = busyScope === scope;
  const locked = disabled || busy || !workspaceId;
  reactExports.useEffect(() => {
    mounted.current = true;
    intent.current = null;
    setBusyScope(null);
    setView({ scope, status: null, error: "", message: "" });
    return () => {
      mounted.current = false;
      if (running.current?.scope === scope) {
        running.current = null;
        busyChange.current(false);
      }
    };
  }, [scope]);
  const isCurrent = (operation) => mounted.current && current.current === operation.scope && running.current === operation;
  async function perform(kind, work) {
    if (locked || !workspaceId || !mounted.current || running.current) return;
    const operation = { scope };
    running.current = operation;
    setBusyScope(scope);
    busyChange.current(true);
    setView({ scope, status: kind === "read" ? null : status, error: "", message: "" });
    try {
      await work(operation, workspaceId);
    } catch (cause) {
      if (isCurrent(operation)) setView((previous) => ({
        ...previous,
        error: cause instanceof Error ? cause.message : "映射操作未完成，请重新读取状态。",
        message: kind === "create" ? "未确认创建成功。请读取映射状态；若仍未创建，可重试同一次操作。" : ""
      }));
    } finally {
      if (isCurrent(operation)) {
        running.current = null;
        setBusyScope(null);
        busyChange.current(false);
      }
    }
  }
  const readStatus = () => perform("read", async (operation, id) => {
    const next = await askMapping({ ...envelope$1(id), action: "vault.status" }, mappingStatusView);
    if (!isCurrent(operation)) return;
    if (intent.current?.resolutionDigest !== next.resolutionDigest || next.state !== "missing")
      intent.current = null;
    setView({ scope, status: next, error: "", message: "已读取映射状态。" });
  });
  const create = () => {
    if (status?.state !== "missing" || !status.resolutionDigest) return;
    const resolutionDigest = status.resolutionDigest;
    return perform("create", async (operation, id) => {
      if (intent.current?.scope !== scope || intent.current.resolutionDigest !== resolutionDigest)
        intent.current = { scope, resolutionDigest, clientToken: crypto.randomUUID() };
      const receipt = await askMapping({
        ...envelope$1(id),
        action: "vault.seal",
        createOnly: true,
        resolutionDigest,
        clientToken: intent.current.clientToken
      }, sensitiveVaultReceiptSchema);
      if (!isCurrent(operation)) return;
      if (receipt.caseId !== id) throw new Error("映射应答与当前案件不一致（INVALID_RESPONSE）。");
      intent.current = null;
      setView({
        scope,
        status: { state: "ready", resolutionDigest },
        error: "",
        message: "加密映射已创建。可继续主动校验映射完整性。"
      });
    });
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { "data-mapping-vault-panel": true, "aria-label": "加密映射首次创建", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "创建加密映射" }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
      "映射状态：",
      status?.state === "missing" ? "尚未创建" : status?.state === "ready" ? "已创建" : status?.state === "invalid" ? "异常，请检查案件与恢复流程后再处理" : "尚未读取"
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "首次创建会打开两次本机口令窗口，用于设置口令和再次确认。请自行设置并记住口令，应用不提供默认口令。" }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-actions", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: readStatus, children: "读取映射状态" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "button",
          disabled: locked || status?.state !== "missing" || !status.resolutionDigest,
          onClick: create,
          children: "创建加密映射"
        }
      )
    ] }),
    status?.state === "missing" && !status.resolutionDigest ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "请先在律师复核步骤读取并完成全案分组，再读取映射状态。" }) : null,
    status?.state === "ready" ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "已有加密映射，可继续校验或按恢复警示操作。" }) : null,
    status?.state === "invalid" ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "请检查现有映射与案件恢复记录，确认异常原因后再处理。" }) : null,
    view.scope === scope && view.error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "release-error", role: "alert", children: view.error }) : null,
    view.scope === scope && view.message ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: view.message }) : null
  ] });
}
const pointer = object({ releaseId: string().uuid(), manifestSha256: string() });
const planView = object({
  publishable: boolean(),
  releaseId: string().uuid().nullable(),
  planDigest: string().nullable(),
  blockers: array(string())
});
const statusView = object({
  current: pointer.nullable(),
  versions: array(string().uuid()),
  signing: object({
    releaseId: string().uuid(),
    manifestSha256: string(),
    safetyReportDigest: string()
  }).nullable().optional(),
  unclaimed: array(string().uuid()),
  issues: array(string())
});
const signedView = object({
  releaseId: string().uuid(),
  manifestSha256: string(),
  safetyReportDigest: string(),
  reviewer: string(),
  signedAt: string(),
  recordDigest: string()
});
const publishedView = object({ current: pointer });
const rollbackView = object({ current: pointer, previousReleaseId: string().uuid().nullable() });
const recoverView = object({ pointerRepaired: boolean() });
const grantView = object({
  grantId: string().uuid(),
  releaseId: string().uuid(),
  ttlMs: number().int().positive()
});
const readView = union([object({ text: string() }), object({
  material: object({ heading: string().nullable(), paragraphs: array(string()) }),
  headingOrigin: _enum(["markdown", "first-paragraph", "none"])
}).refine(({ material: material2, headingOrigin }) => headingOrigin === "first-paragraph" ? material2.paragraphs.length > 0 && material2.heading === material2.paragraphs[0] : headingOrigin === "none" ? material2.heading === null && material2.paragraphs.length === 0 : material2.heading !== null)]);
const revokeView = object({ revoked: literal(true) });
const recoveryWarningView = object({
  warningSha256: string(),
  warningText: string(),
  facts: array(string()).length(5),
  recordCount: number(),
  valueCount: number()
});
const recoveryGrantView = object({ grantId: string(), warningSha256: string() });
const recoveryRunView = object({
  recordCount: number(),
  valueCount: number(),
  target: string(),
  operationId: string().uuid(),
  containerSha256: string()
});
const auditReadView = object({
  entries: array(object({
    occurredAt: string(),
    actor: string(),
    action: string(),
    outcome: string(),
    recordCount: number().nullable(),
    entryDigest: string()
  })),
  total: number(),
  truncated: boolean()
});
const auditVerifyView = object({ ok: boolean(), claims: object({
  tokens: boolean().nullable(),
  envelope: boolean().nullable(),
  binding: boolean().nullable()
}), issues: array(string()) });
const responseView = discriminatedUnion("ok", [
  object({ requestId: string().uuid(), ok: literal(true), result: unknown() }),
  object({
    requestId: string().uuid(),
    ok: literal(false),
    operationId: string().uuid().optional(),
    error: object({
      code: string(),
      message: string(),
      blockers: array(string()).optional()
    })
  })
]);
const envelope = (workspaceId) => ({
  protocolVersion: 1,
  requestId: crypto.randomUUID(),
  workspaceId
});
async function ask(request, schema) {
  const retryable = request.action === "release.plan" || request.action === "release.status";
  for (let attempt = 0; attempt < (retryable ? 4 : 1); attempt += 1) {
    const current = attempt ? { ...request, requestId: crypto.randomUUID() } : request;
    const answer = responseView.parse(await window.caseRelease.request(current));
    if (answer.requestId !== current.requestId)
      throw new Error("应答与请求不一致（INVALID_RESPONSE）");
    if (answer.ok) return schema.parse(answer.result);
    if (!retryable || answer.error.code !== "BUSY" || attempt === 3)
      throw Object.assign(new Error(`${answer.error.message}（${answer.error.code}）${answer.error.blockers?.length ? `；阻断项：${answer.error.blockers.join("、")}` : ""}${answer.operationId ? `；操作编号：${answer.operationId}` : ""}`), { code: answer.error.code });
    await new Promise((done) => setTimeout(done, 500 * (attempt + 1)));
  }
  throw new Error("不可达的发布读取状态");
}
async function readReadiness(workspaceId) {
  const request = {
    ...envelope(workspaceId),
    action: "review.readiness",
    expectedPreviewDigest: null
  };
  const answer = await readCaseAction(request, (input) => window.caseActions.request(input));
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  return reviewReadinessSchema.parse(answer.result);
}
function ReleasePanel({ workspace, disabled, onBusyChange }) {
  const workspaceId = workspace?.workspaceId;
  const current = reactExports.useRef(workspaceId);
  current.current = workspaceId;
  const running = reactExports.useRef(false);
  const readEpoch = reactExports.useRef(0);
  const [busy, setBusy] = reactExports.useState(false);
  const [mappingBusy, setMappingBusy] = reactExports.useState(false);
  const [tab, setTab] = reactExports.useState("publish");
  const [status, setStatus] = reactExports.useState(null);
  const [observation, setObservation] = reactExports.useState("unread");
  const [readiness, setReadiness] = reactExports.useState(null);
  const [plan, setPlan] = reactExports.useState(null);
  const [grant, setGrant] = reactExports.useState(null);
  const activeGrant = reactExports.useRef(null);
  activeGrant.current = grant?.grantId ?? null;
  const [materials, setMaterials] = reactExports.useState([]);
  const [readPath, setReadPath] = reactExports.useState("AGENTS.md");
  const [readResult, setReadResult] = reactExports.useState(null);
  const [selectedVersion, setSelectedVersion] = reactExports.useState("");
  const [reviewer, setReviewer] = reactExports.useState("");
  const signIntent = reactExports.useRef(null);
  const [recoveryWarning, setRecoveryWarning] = reactExports.useState(null);
  const [recoveryGrant, setRecoveryGrant] = reactExports.useState(null);
  const [warningChecks, setWarningChecks] = reactExports.useState([false, false, false, false, false]);
  const recoveryIntent = reactExports.useRef(null);
  const [auditReading, setAuditReading] = reactExports.useState(null);
  const [auditVerification, setAuditVerification] = reactExports.useState(null);
  const [error, setError] = reactExports.useState("");
  const [message, setMessage] = reactExports.useState("");
  const locked = busy || mappingBusy || disabled || !workspaceId;
  function clearRead() {
    readEpoch.current += 1;
    setReadResult(null);
  }
  function clearAccess() {
    activeGrant.current = null;
    clearRead();
    setGrant(null);
    setMaterials([]);
  }
  function accessInvalid(cause) {
    return cause !== null && typeof cause === "object" && "code" in cause && ["PATH_EXPIRED", "PATH_REVOKED", "PATH_CHANGED", "PUBLICATION_CHANGED", "PATH_DENIED"].includes(String(cause.code));
  }
  reactExports.useEffect(() => () => {
    current.current = void 0;
    readEpoch.current += 1;
  }, []);
  reactExports.useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => {
      activeGrant.current = null;
      readEpoch.current += 1;
      setGrant(null);
      setReadResult(null);
      setMaterials([]);
      setMessage("本次授权已到期，已清除显示内容；请重新授权后读取。");
    }, Math.max(0, grant.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [grant]);
  reactExports.useEffect(() => {
    readEpoch.current += 1;
    signIntent.current = null;
    recoveryIntent.current = null;
    setRecoveryWarning(null);
    setRecoveryGrant(null);
    setAuditReading(null);
    setAuditVerification(null);
    setWarningChecks([false, false, false, false, false]);
    setStatus(null);
    setObservation("unread");
    setReadiness(null);
    setPlan(null);
    setGrant(null);
    setReadResult(null);
    setMaterials([]);
    setSelectedVersion("");
    setMessage("");
    setError("");
  }, [workspaceId]);
  async function perform(work) {
    if (locked || !workspaceId || running.current) return;
    running.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    setMessage("");
    try {
      await work(workspaceId);
    } catch (cause) {
      if (current.current === workspaceId)
        setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      running.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }
  function beginPointerWrite() {
    setStatus(null);
    setObservation("uncertain");
    setGrant(null);
    setReadResult(null);
    setMaterials([]);
  }
  const refresh = () => perform(async (id) => {
    const next = await ask({ ...envelope(id), action: "release.status" }, statusView);
    if (current.current === id) {
      if (grant && grant.releaseId !== next.current?.releaseId) clearAccess();
      setStatus(next);
      setObservation("observed");
      setSelectedVersion(next.unclaimed[0] ?? "");
      setMessage("已读取当前发布状态。");
    }
  });
  const inspectPlan = () => perform(async (id) => {
    setPlan(null);
    const fresh = await readReadiness(id);
    const next = await ask({
      ...envelope(id),
      action: "release.plan",
      expectedPreviewDigest: fresh.previewDigest
    }, planView);
    if (current.current === id) {
      setReadiness(fresh);
      setPlan(next);
      setMessage(next.publishable ? "计划已生成。发布时会重新核验全部输入。" : "当前有阻断项，请回到律师复核步骤处理。");
    }
  });
  const publish = () => perform(async (id) => {
    if (!plan?.publishable || !plan.releaseId || !plan.planDigest || !readiness || !reviewer.trim()) return;
    if (!window.confirm("确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。")) return;
    beginPointerWrite();
    const result = await ask({
      ...envelope(id),
      action: "release.publish",
      releaseId: plan.releaseId,
      planDigest: plan.planDigest,
      expectedPreviewDigest: readiness.previewDigest,
      reviewer: reviewer.trim(),
      clientToken: crypto.randomUUID()
    }, publishedView);
    const next = await ask({ ...envelope(id), action: "release.status" }, statusView);
    if (current.current === id) {
      setStatus(next);
      setObservation("observed");
      setPlan(null);
      setGrant(null);
      setReadResult(null);
      setMaterials([]);
      setMessage(`已发布版本 ${result.current.releaseId}。`);
    }
  });
  const signRelease = () => perform(async (id) => {
    const binding = status?.signing;
    if (!binding || !reviewer.trim()) return;
    const fields = { ...binding, reviewer: reviewer.trim() };
    const key = JSON.stringify({ workspaceId: id, ...fields });
    if (signIntent.current?.key !== key) signIntent.current = { key, token: crypto.randomUUID() };
    const result = await ask({
      ...envelope(id),
      action: "release.sign",
      ...fields,
      clientToken: signIntent.current.token
    }, signedView);
    if (current.current === id) setMessage(`版本 ${result.releaseId} 已签署；复核人标识 ${result.reviewer}；记录摘要 ${result.recordDigest}。`);
  });
  const rollback = () => perform(async (id) => {
    if (!selectedVersion || selectedVersion === status?.current?.releaseId || status?.unclaimed.includes(selectedVersion)) return;
    if (!window.confirm(`确认回退到已发布版本 ${selectedVersion}？`)) return;
    beginPointerWrite();
    const result = await ask(
      {
        ...envelope(id),
        action: "release.rollback",
        releaseId: selectedVersion,
        clientToken: crypto.randomUUID()
      },
      rollbackView
    );
    const next = await ask({ ...envelope(id), action: "release.status" }, statusView);
    if (current.current === id) {
      setStatus(next);
      setObservation("observed");
      setGrant(null);
      setReadResult(null);
      setMaterials([]);
      setMessage(`当前版本已切换为 ${result.current.releaseId}。`);
    }
  });
  const recover = (adopt) => perform(async (id) => {
    if (adopt && !status?.unclaimed.includes(selectedVersion)) return;
    const explanation = adopt ? `认领候选版本 ${selectedVersion} 为当前发布` : "清理旧暂存和中断文件；已形成的版本目录仍保留";
    if (!window.confirm(`确认${explanation}？`)) return;
    beginPointerWrite();
    let result;
    if (adopt) {
      const fresh = await readReadiness(id);
      result = await ask({
        ...envelope(id),
        action: "release.recover",
        adopt: true,
        releaseId: selectedVersion,
        expectedPreviewDigest: fresh.previewDigest,
        clientToken: crypto.randomUUID()
      }, recoverView);
    } else {
      result = await ask(
        {
          ...envelope(id),
          action: "release.recover",
          adopt: false,
          expectedPreviewDigest: null,
          clientToken: crypto.randomUUID()
        },
        recoverView
      );
    }
    const next = await ask({ ...envelope(id), action: "release.status" }, statusView);
    if (current.current === id) {
      setStatus(next);
      setObservation("observed");
      setPlan(null);
      setGrant(null);
      setReadResult(null);
      setMaterials([]);
      setMessage(result.pointerRepaired ? "候选版本已认领；当前指针已更新。" : "清理完成；当前指针没有改变。");
    }
  });
  const grantAccess = () => perform(async (id) => {
    clearRead();
    const startedAt = Date.now();
    const result = await ask({
      ...envelope(id),
      action: "access.grant",
      ttlMs: 3e5,
      clientToken: crypto.randomUUID()
    }, grantView);
    if (current.current === id) {
      setGrant({ ...result, expiresAt: startedAt + result.ttlMs });
      setReadResult(null);
      setMaterials([]);
      setReadPath("AGENTS.md");
      setMessage(`已授权读取版本 ${result.releaseId}，有效期 ${Math.ceil(result.ttlMs / 6e4)} 分钟。`);
    }
  });
  const listMaterials = () => perform(async (id) => {
    if (!grant) return;
    const requestId = crypto.randomUUID();
    const answer = workspaceResponseSchema.parse(await window.caseWorkspace.request({
      protocolVersion: 1,
      requestId,
      action: "list-imports"
    }));
    if (answer.requestId !== requestId || !answer.ok || answer.workspace?.workspaceId !== id || !answer.imports)
      throw new Error("材料清单当前不可读取，请重新打开工作区。");
    const options = await Promise.all(answer.imports.documents.map(async ({ materialId, name }) => ({ materialId, name, path: await publishedMaterialPath(grant.releaseId, materialId) })));
    if (current.current === id) {
      setMaterials(options);
      setMessage(`已列出 ${answer.imports.documents.length} 份材料。`);
    }
  });
  const readAccess = () => perform(async (id) => {
    if (!grant) return;
    clearRead();
    const epoch = readEpoch.current;
    try {
      const result = await ask({
        ...envelope(id),
        action: "access.read",
        grantId: grant.grantId,
        path: readPath
      }, readView);
      if (current.current === id && readEpoch.current === epoch && Date.now() < grant.expiresAt) {
        setReadResult(result);
        setMessage("已读取这一版的授权材料。");
      }
    } catch (cause) {
      const currentRead = current.current === id && readEpoch.current === epoch;
      if (current.current === id && activeGrant.current === grant.grantId && accessInvalid(cause)) clearAccess();
      if (!currentRead) return;
      throw cause;
    }
  });
  const revokeAccess = () => perform(async (id) => {
    if (!grant) return;
    clearRead();
    try {
      await ask({
        ...envelope(id),
        action: "access.revoke",
        grantId: grant.grantId,
        clientToken: crypto.randomUUID()
      }, revokeView);
    } catch (cause) {
      if (current.current === id && accessInvalid(cause)) clearAccess();
      throw cause;
    }
    if (current.current === id) {
      setGrant(null);
      setReadResult(null);
      setMaterials([]);
      setMessage("授权已撤销。");
    }
  });
  const candidates = status?.unclaimed ?? [];
  const warnRecovery = () => perform(async (id) => {
    if (recoveryGrant) return;
    recoveryIntent.current = null;
    setRecoveryGrant(null);
    setRecoveryWarning(null);
    setWarningChecks([false, false, false, false, false]);
    const warning = await ask({ ...envelope(id), action: "recovery.warning" }, recoveryWarningView);
    if (current.current === id) setRecoveryWarning(warning);
  });
  const confirmRecovery = () => perform(async (id) => {
    if (!recoveryWarning || !warningChecks.every(Boolean)) return;
    const result = await ask({
      ...envelope(id),
      action: "recovery.confirm",
      actor: reviewer.trim(),
      warningSha256: recoveryWarning.warningSha256,
      warningText: recoveryWarning.warningText
    }, recoveryGrantView);
    if (current.current === id) {
      setRecoveryGrant(result);
      setMessage("已确认五项警示，凭证仅可使用一次。");
    }
  });
  const runRecovery = () => perform(async (id) => {
    if (!recoveryIntent.current && recoveryGrant) recoveryIntent.current = {
      workspaceId: id,
      grantId: recoveryGrant.grantId,
      clientToken: crypto.randomUUID()
    };
    const intent = recoveryIntent.current;
    if (!intent || intent.workspaceId !== id) return;
    setRecoveryGrant(null);
    setRecoveryWarning(null);
    setWarningChecks([false, false, false, false, false]);
    const result = await ask({ ...envelope(id), action: "recovery.run", ...intent }, recoveryRunView);
    if (current.current === id) setMessage(`恢复完成：${result.recordCount} 条记录、${result.valueCount} 个值；保存至 ${result.target}。`);
  });
  const olderPublished = (status?.versions ?? []).filter((id) => id !== status?.current?.releaseId && !candidates.includes(id));
  const readAudit = () => perform(async (id) => {
    setAuditReading(null);
    const reading = await ask({ ...envelope(id), action: "audit.read", limit: 50 }, auditReadView);
    if (current.current === id) setAuditReading(reading);
  });
  const verifyAudit = () => perform(async (id) => {
    setAuditVerification(null);
    const result = await ask({ ...envelope(id), action: "audit.verify" }, auditVerifyView);
    if (current.current === id) setAuditVerification(result);
  });
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "import-card release-panel", "data-release-panel": true, "aria-label": "受控发布", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "import-card-copy", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "card-kicker", children: "步骤 04" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { children: "受控发布给 Agent" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "只使用已确认的安全材料。切换标签页不会执行发布或恢复。" })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-workspace", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("nav", { className: "release-tabs", "aria-label": "发布操作", children: [
        ["publish", "发布"],
        ["sign", "签署"],
        ["access", "授权读取"],
        ["recover", "恢复"]
      ].map(([id, label]) => /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          type: "button",
          "aria-current": tab === id ? "page" : void 0,
          onClick: () => {
            if (tab !== id) {
              clearRead();
              setMessage("");
            }
            setTab(id);
          },
          children: label
        },
        id
      )) }),
      !workspaceId ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: "请先创建或打开工作区。" }) : null,
      error ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "release-error", role: "alert", children: error }) : null,
      message ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { role: "status", children: message }) : null,
      tab === "publish" ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-tab-panel", "data-release-tab": "publish", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-actions", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: refresh, children: "读取发布状态" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", className: !plan?.publishable ? "primary-button" : void 0, disabled: locked, onClick: inspectPlan, children: "检查发布计划" })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
          "当前版本：",
          publicationStatusLabel(status, observation)
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
          "安全检查：",
          plan ? plan.publishable ? "可发布" : "有阻断项" : "尚未运行"
        ] }),
        plan?.blockers.length ? /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: plan.blockers.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsx("li", { children: item }, item)) }) : null,
        plan?.publishable ? /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "查看待发布版本与计划摘要" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
            "待发布版本 ",
            plan.releaseId,
            "；计划摘要 ",
            plan.planDigest?.slice(0, 16),
            "…"
          ] })
        ] }) : null,
        /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
          "复核人标识 ",
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "input",
            {
              value: reviewer,
              maxLength: 64,
              placeholder: "lawyer-001",
              pattern: "[A-Za-z0-9._-]{1,64}",
              onChange: (event) => setReviewer(event.target.value),
              disabled: locked
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "仅限 1–64 位英文字母、数字、点、下划线或连字符；请填写实际复核人标识。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "button",
            className: plan?.publishable ? "primary-button" : void 0,
            disabled: locked || !plan?.publishable || !reviewer.trim(),
            onClick: publish,
            children: "发布当前计划"
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "release-rollback advanced-tools", "data-release-version-tools": true, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "版本管理与回退（按需操作）" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
            "回退到已发布版本 ",
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "select",
              {
                value: olderPublished.includes(selectedVersion) ? selectedVersion : "",
                onChange: (event) => setSelectedVersion(event.target.value),
                disabled: locked,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "", children: "选择版本" }),
                  olderPublished.map((id) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: id, children: id }, id))
                ]
              }
            )
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              disabled: locked || !olderPublished.includes(selectedVersion),
              onClick: rollback,
              children: "回退到所选版本"
            }
          )
        ] })
      ] }) : null,
      tab === "sign" ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-tab-panel", "data-release-tab": "sign", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "签署记录绑定当前版本、清单、安全报告与有效复核状态。复核人填写标识，不填写姓名。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: refresh, children: "读取当前版本" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("details", { className: "advanced-tools", "data-signature-details": true, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "签署版本与校验摘要" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("dl", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "发布版本" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: status?.signing?.releaseId ?? "尚未读取可签署版本" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "清单摘要" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: status?.signing?.manifestSha256 ?? "—" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: "安全报告摘要" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: status?.signing?.safetyReportDigest ?? "—" })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
          "复核人标识",
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            "input",
            {
              value: reviewer,
              disabled: locked,
              maxLength: 64,
              placeholder: "lawyer-001",
              pattern: "[A-Za-z0-9._-]{1,64}",
              onChange: (event) => setReviewer(event.target.value),
              autoComplete: "off"
            }
          )
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          "button",
          {
            type: "button",
            className: "primary-button",
            disabled: locked || !status?.signing || !reviewer.trim(),
            onClick: signRelease,
            children: "签署当前版本"
          }
        )
      ] }) : null,
      tab === "access" ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-tab-panel", "data-release-tab": "access", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "授权固定在签发时的当前版本；发布或回退后需重新授权。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", className: "primary-button", disabled: locked || !status?.current, onClick: grantAccess, children: "授权读取当前版本" }),
        grant ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
            "授权版本：",
            grant.releaseId
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
            "本机显示截止：",
            new Date(grant.expiresAt).toLocaleTimeString(),
            "；实际有效性以读取时校验为准。"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: listMaterials, children: "列出已导入材料" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
            "选择要读取的内容 ",
            /* @__PURE__ */ jsxRuntimeExports.jsxs(
              "select",
              {
                value: readPath,
                onChange: (event) => {
                  clearRead();
                  setMessage("");
                  setReadPath(event.target.value);
                },
                disabled: locked,
                children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "AGENTS.md", children: "Agent 使用说明" }),
                  /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "current.json", children: "当前版本标记" }),
                  materials.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: item.path, children: item.name }, item.materialId))
                ]
              }
            )
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-actions", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: readAccess, children: "读取授权材料" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: revokeAccess, children: "撤销授权" })
          ] })
        ] }) : null,
        readResult ? /* @__PURE__ */ jsxRuntimeExports.jsx("pre", { className: "release-read-result", tabIndex: 0, "aria-label": "本次授权读取内容", children: "text" in readResult ? readResult.text : (readResult.headingOrigin === "markdown" ? [readResult.material.heading, ...readResult.material.paragraphs] : readResult.material.paragraphs).join("\n\n") }) : null
      ] }) : null,
      /* @__PURE__ */ jsxRuntimeExports.jsxs(
        "div",
        {
          className: "release-tab-panel",
          "data-release-tab": "recover",
          hidden: tab !== "recover",
          style: tab !== "recover" ? { display: "none" } : void 0,
          children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              MappingVaultPanel,
              {
                workspaceId,
                disabled: tab !== "recover" || locked || !!recoveryWarning || !!recoveryGrant,
                onBusyChange: (value) => {
                  setMappingBusy(value);
                  if (value) {
                    setError("");
                    setMessage("");
                    setAuditVerification(null);
                  }
                  onBusyChange(value);
                }
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "审计与映射校验" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-actions", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || !!recoveryWarning || !!recoveryGrant, onClick: readAudit, children: "读取审计记录" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || !!recoveryWarning || !!recoveryGrant, onClick: verifyAudit, children: "校验映射三项完整性" })
            ] }),
            auditReading ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
                "共 ",
                auditReading.total,
                " 条，当前展示 ",
                auditReading.entries.length,
                " 条",
                auditReading.truncated ? "最近记录" : "",
                "。"
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: auditReading.entries.map((entry, index) => /* @__PURE__ */ jsxRuntimeExports.jsxs("li", { children: [
                entry.occurredAt,
                " · ",
                entry.actor,
                " · ",
                entry.action,
                " · ",
                entry.outcome,
                entry.recordCount !== null ? ` · ${entry.recordCount} 条记录` : ""
              ] }, `${entry.entryDigest}-${index}`)) })
            ] }) : null,
            auditVerification ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("dl", { children: [["tokens", "代称与实体引用"], ["envelope", "加密信封"], ["binding", "案件关联"]].map(([claim, label]) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("dt", { children: label }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("dd", { children: auditVerification.claims[claim] === null ? "未检查" : auditVerification.claims[claim] ? "通过" : "拒绝" })
              ] }, claim)) }),
              auditVerification.issues.length ? /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: auditVerification.issues.map((issue) => /* @__PURE__ */ jsxRuntimeExports.jsx("li", { children: issue }, issue)) }) : null
            ] }) : null,
            /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "恢复内部映射" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "恢复文件含明文，仅供律师在案件内部使用。" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || !!recoveryGrant, onClick: warnRecovery, children: "读取恢复警示" }),
            recoveryWarning ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
              recoveryWarning.warningText.split("\n").map((line, index) => /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "input",
                  {
                    type: "checkbox",
                    checked: warningChecks[index],
                    disabled: locked || !!recoveryGrant,
                    onChange: (event) => setWarningChecks((previous) => previous.map((checked, at) => at === index ? event.target.checked : checked))
                  }
                ),
                line
              ] }, recoveryWarning.facts[index])),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
                "操作人标识",
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  "input",
                  {
                    value: reviewer,
                    disabled: locked || !!recoveryGrant,
                    autoComplete: "off",
                    onChange: (event) => setReviewer(event.target.value)
                  }
                )
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  disabled: locked || !!recoveryGrant || !warningChecks.every(Boolean) || !reviewer.trim(),
                  onClick: confirmRecovery,
                  children: "确认五项警示"
                }
              )
            ] }) : null,
            /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked || !recoveryGrant && !recoveryIntent.current, onClick: runRecovery, children: recoveryIntent.current ? "重试同一恢复操作" : "输入口令并恢复映射" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { children: "处置发布候选" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("button", { type: "button", disabled: locked, onClick: refresh, children: "检查待处置版本" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
              "当前版本：",
              publicationStatusLabel(status, observation),
              "；待认领候选：",
              candidates.length
            ] }),
            status?.issues.length ? /* @__PURE__ */ jsxRuntimeExports.jsx("ul", { children: status.issues.map((item) => /* @__PURE__ */ jsxRuntimeExports.jsx("li", { children: item }, item)) }) : null,
            /* @__PURE__ */ jsxRuntimeExports.jsxs("label", { children: [
              "待处置候选 ",
              /* @__PURE__ */ jsxRuntimeExports.jsxs(
                "select",
                {
                  value: candidates.includes(selectedVersion) ? selectedVersion : "",
                  onChange: (event) => setSelectedVersion(event.target.value),
                  disabled: locked,
                  children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: "", children: "选择候选" }),
                    candidates.map((id) => /* @__PURE__ */ jsxRuntimeExports.jsx("option", { value: id, children: id }, id))
                  ]
                }
              )
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "release-actions", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  disabled: locked || !candidates.includes(selectedVersion),
                  onClick: () => recover(true),
                  children: "认领为当前发布"
                }
              ),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                "button",
                {
                  type: "button",
                  disabled: locked || !status,
                  onClick: () => recover(false),
                  children: "清理中断暂存"
                }
              )
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "清理暂存不会删除已形成的版本目录。认领前会重新检查复核状态和候选内容。" })
          ]
        }
      ),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "release-footnote", children: "版本内容不可变；current.json 是唯一当前指针。" })
    ] })
  ] });
}
function subscribeRoute(listener) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
const routeSnapshot = () => stageFromHash(window.location.hash);
function subscribeNetwork(listener) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
const networkSnapshot = () => networkSignal(navigator.onLine);
const networkLabels = { online: "系统网络可用", offline: "系统网络已断开", unknown: "系统网络状态未知" };
function App() {
  const [workspace, setWorkspace] = reactExports.useState(null);
  const [workspaceBusy, setWorkspaceBusy] = reactExports.useState(true);
  const [migrationBusy, setMigrationBusy] = reactExports.useState(false);
  const [importBusy, setImportBusy] = reactExports.useState(false);
  const [recognitionBusy, setRecognitionBusy] = reactExports.useState(false);
  const [caseRecognitionBusy, setCaseRecognitionBusy] = reactExports.useState(false);
  const [reviewBusy, setReviewBusy] = reactExports.useState(false);
  const [reviewActionsBusy, setReviewActionsBusy] = reactExports.useState(false);
  const [manualBusy, setManualBusy] = reactExports.useState(false);
  const [manualToolsOpen, setManualToolsOpen] = reactExports.useState(false);
  reactExports.useEffect(() => {
    if (manualBusy) setManualToolsOpen(true);
  }, [manualBusy]);
  const [regionBusy, setRegionBusy] = reactExports.useState(false);
  const [releaseBusy, setReleaseBusy] = reactExports.useState(false);
  const [workspaceToolsOpen, setWorkspaceToolsOpen] = reactExports.useState(true);
  const workspaceId = workspace?.workspaceId;
  reactExports.useEffect(() => {
    setWorkspaceToolsOpen(!workspaceId);
  }, [workspaceId]);
  reactExports.useEffect(() => {
    if (workspaceBusy || migrationBusy) setWorkspaceToolsOpen(true);
  }, [workspaceBusy, migrationBusy]);
  const workspaceChannelBusy = reactExports.useSyncExternalStore(subscribeWorkspaceRequests, workspaceRequestsInFlight) > 0;
  const stage = reactExports.useSyncExternalStore(subscribeRoute, routeSnapshot);
  const network = reactExports.useSyncExternalStore(subscribeNetwork, networkSnapshot);
  const index = stages.indexOf(stage);
  const operationBusy = workspaceBusy || migrationBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy || workspaceChannelBusy;
  const caseLabel = workspace?.caseLabel ?? "未打开案件";
  const heading = reactExports.useRef(null);
  const previousStage = reactExports.useRef(stage);
  reactExports.useEffect(() => {
    if (previousStage.current !== stage) heading.current?.focus();
    previousStage.current = stage;
  }, [stage]);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "app-shell soft-cards-shell", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx("a", { className: "skip-link", href: "#workspace-main", onClick: (event) => {
      event.preventDefault();
      document.getElementById("workspace-main")?.focus();
    }, children: "跳到主要内容" }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("header", { className: "titlebar", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "brand-lockup", "aria-label": "卷宗工作台", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "brand-mark", "aria-hidden": "true", children: "卷" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "卷宗工作台" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "案件材料脱敏工作区" })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "connection-state", children: [
        null,
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "offline-state", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { "aria-hidden": "true" }),
          "离线工作模式"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "small",
          {
            className: "network-signal",
            role: "status",
            "data-network": network,
            title: "仅为系统连接信号，未探测互联网；不影响本机功能。",
            children: [
              networkLabels[network],
              " · 无需联网"
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("aside", { className: "workflow-rail", "aria-label": "案件处理流程", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rail-heading", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "处理流程" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "4 个步骤" })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("nav", { "aria-label": "四步导航", children: /* @__PURE__ */ jsxRuntimeExports.jsx("ol", { children: stages.map((item, itemIndex) => /* @__PURE__ */ jsxRuntimeExports.jsx("li", { children: /* @__PURE__ */ jsxRuntimeExports.jsxs("a", { href: `#${item.id}`, "aria-current": item === stage ? "step" : void 0, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "stage-index", "aria-hidden": "true", children: String(itemIndex + 1).padStart(2, "0") }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "stage-copy", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: item.label }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: item.note })
        ] })
      ] }) }, item.id)) }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rail-footnote", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "隐私边界" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "原始材料不会离开本机，发布前须经律师确认。" })
      ] })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "main-row", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("aside", { className: "task-board", "aria-label": "当前任务看板", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "task-board-heading", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { children: "任务看板" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "当前案件" })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "board-cards", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "stat-card", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "stat-icon", "aria-hidden": "true" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "当前案件" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { "data-board-case": true, title: caseLabel, children: caseLabel })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "stat-card", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "stat-icon", "aria-hidden": "true" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "正在浏览" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { "data-board-stage": true, children: stage.label })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "stat-card", "data-busy": operationBusy, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "stat-icon", "aria-hidden": "true" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "当前操作" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { "data-board-state": true, role: "status", children: operationBusy ? "处理中" : "等待操作" })
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "board-note", children: "按上方步骤处理案件。材料数量、处理结果与错误详情可在右侧对应板块查看。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "board-principles", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "发布前请复核" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { children: "确认脱敏结果后，再进入导出与受控发布。" })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("main", { id: "workspace-main", className: "workspace", tabIndex: -1, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "workspace-heading", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "eyebrow", children: [
              "案件材料 / ",
              String(index + 1).padStart(2, "0")
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("h1", { ref: heading, tabIndex: -1, children: stage.heading }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "heading-copy", children: stage.description })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "runtime-status", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { "aria-hidden": "true" }),
            "核心运行时：可在状态检查中查看"
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "details",
          {
            className: "workspace-tools",
            open: workspaceToolsOpen || workspaceBusy || migrationBusy,
            onToggle: (event) => setWorkspaceToolsOpen(event.currentTarget.open),
            children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("summary", { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "案件与工作区" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: workspace?.caseLabel ?? "创建或打开本地案件" }),
                workspaceId ? /* @__PURE__ */ jsxRuntimeExports.jsx("code", { title: workspaceId, "aria-label": `工作区编号：${workspaceId}`, children: workspaceId.slice(0, 8) }) : null,
                workspaceBusy || migrationBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx("small", { role: "status", children: "正在处理工作区操作…" }) : null
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(WorkspacePanel, { workspace, onWorkspaceChange: setWorkspace, onBusyChange: setWorkspaceBusy, disabled: migrationBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy || workspaceChannelBusy }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(
                MigrationPanel,
                {
                  workspace,
                  onWorkspaceChange: setWorkspace,
                  onBusyChange: setMigrationBusy,
                  disabled: workspaceBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy || workspaceChannelBusy
                }
              )
            ]
          }
        ),
        workspace?.storageFormat !== "legacy-v1" && !migrationBusy ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
          stage.id === "import" ? /* @__PURE__ */ jsxRuntimeExports.jsx(ImportPanel, { workspace, onWorkspaceChange: setWorkspace, onBusyChange: setImportBusy, disabled: workspaceBusy || workspaceChannelBusy, hidden: false }) : null,
          stage.id === "recognize" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(RecognitionPanel, { workspace, onBusyChange: setRecognitionBusy, disabled: importBusy || caseRecognitionBusy }) : null,
          stage.id === "recognize" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            CaseRecognitionPanel,
            {
              workspace,
              onBusyChange: setCaseRecognitionBusy,
              disabled: importBusy || recognitionBusy || workspaceChannelBusy
            }
          ) : null,
          stage.id === "review" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(ReviewPanel, { workspace, onBusyChange: setReviewBusy, disabled: workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewActionsBusy || manualBusy || regionBusy }) : null,
          stage.id === "review" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            CaseReviewActionsPanel,
            {
              workspace,
              onBusyChange: setReviewActionsBusy,
              disabled: workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || manualBusy || regionBusy
            }
          ) : null,
          stage.id === "review" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "details",
            {
              className: "advanced-tools",
              "data-manual-tools": true,
              open: manualToolsOpen || manualBusy,
              onToggle: (event) => {
                if (manualBusy && !event.currentTarget.open) event.currentTarget.open = true;
                setManualToolsOpen(event.currentTarget.open);
              },
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("summary", { children: "补充遗漏内容（人工选词与规则）" }),
                /* @__PURE__ */ jsxRuntimeExports.jsx(
                  ManualWorkbenchPanel,
                  {
                    workspace,
                    onBusyChange: setManualBusy,
                    disabled: workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || regionBusy
                  }
                )
              ]
            }
          ) : null,
          stage.id === "review" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            RegionPlanPanel,
            {
              workspace,
              onBusyChange: setRegionBusy,
              disabled: workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy
            }
          ) : null,
          stage.id === "publish" && !workspaceBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(
            ReleasePanel,
            {
              workspace,
              onBusyChange: setReleaseBusy,
              disabled: workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy
            }
          ) : null
        ] }) : null,
        /* @__PURE__ */ jsxRuntimeExports.jsx(StatusPanel, {})
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("nav", { className: "stage-navigation", "aria-label": "步骤切换", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "nav-hint", children: "浏览步骤不会执行材料处理" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          index > 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("a", { href: `#${stages[index - 1].id}`, className: "text-link", "data-action": "previous-stage", children: "← 上一步" }) : null,
          index < stages.length - 1 ? /* @__PURE__ */ jsxRuntimeExports.jsx("a", { href: `#${stages[index + 1].id}`, className: "text-link", "data-action": "next-stage", children: "查看下一步 →" }) : null
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("footer", { className: "app-statusbar", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "local-mode", children: "材料仅在本机处理" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "assurance-strip", "aria-label": "处理原则", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "01" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "本机处理" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "材料不上传互联网" })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "02" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "律师复核" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "替换结果逐项确认" })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: "03" }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("strong", { children: "受控发布" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("small", { children: "仅输出已确认材料" })
          ] })
        ] })
      ] })
    ] })
  ] });
}
const root = document.getElementById("root");
if (!root) throw new Error("Renderer root is missing");
clientExports.createRoot(root, { onCaughtError: () => void 0 }).render(
  /* @__PURE__ */ jsxRuntimeExports.jsx(reactExports.StrictMode, { children: /* @__PURE__ */ jsxRuntimeExports.jsx(AppErrorBoundary, { children: /* @__PURE__ */ jsxRuntimeExports.jsx(App, {}) }) })
);
