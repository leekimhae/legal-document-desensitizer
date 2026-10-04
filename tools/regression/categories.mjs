// T09.1 full regression: which suites answer which of the six categories the
// task book names, and the verdict vocabulary the runner is allowed to reach.
//
// Why this file exists at all.  "The unit, contract, integration, end-to-end,
// privacy and malicious-input tests pass" is a statement about a *set*: it can
// be satisfied by any sample of tests, because a test that was never run cannot
// be reported as failing.  So the two things a reader has to be able to check
// are  (a) the six names are the task book's, not this file's, and  (b) every
// test file that exists on disk is executed by at least one category.  (a) is
// read out of `docs/产品设计与分阶段任务书.md` by the runner; (b) is checked
// against a directory walk.  Neither is restated as a number here, because a
// hand-written count is a claim that expires the next time someone adds a test.
//
// Overlap is allowed and declared.  The six names are *concerns*, not a
// partition: `test_sensitive_audit.py` is an engine unit test and it is also
// the privacy log's own suite, and forcing it into one of the two would turn
// the other into a leftover bin.  What is not allowed is a test file that no
// category claims, which is why membership is checked for totality rather than
// for disjointness.
//
// The verdict vocabulary is closed on purpose.  A category is `passed`,
// `failed`, or `known-red` — and `known-red` is only reachable through the
// declared register below, which the runner must find to be *exactly* the set
// that failed.  A register with an entry that has gone green is an instruction
// to delete it, not a permanent exemption.

/** The six names, quoted from the T09.1 acceptance cell.  Checked, not assumed. */
export const CATEGORY_NAMES = ['单元', '契约', '集成', '端到端', '隐私', '恶意文件'];

/** Task book §10 lists what "malicious input" is made of.  Each kind must have a
 *  named witness below, so the category is the task book's list rather than a
 *  word this file chose. */
export const MALICIOUS_KINDS = {
  目录穿越: 'tests/product/path-grants.test.mjs',
  符号链接: 'tests/product/native-path-broker.test.mjs',
  压缩炸弹: 'tests/product/safe-import.test.mjs',
  伪扩展名: 'tests/product/import-file-kind.test.mjs',
  超大页: 'tests/product/window-security-policy.test.mjs',
  损坏PDF: 'python-core/tests/test_pdf_quality.py',
};

/** Repository roots that hold tests.  The walk below discovers; the lists below
 *  declare.  A file in one and not the other is an error in both directions. */
export const TEST_ROOTS = ['tests/product', 'python-core/tests', 'demo/tests'];

/** The one suite that cannot run beside its peers, because it reads the artefact
 *  this run produces.  Running it inside the 契约 group would make every fresh
 *  checkout red once and then green on the second run — a convergence that
 *  looks exactly like a test being tuned until it passes.  So it is declared
 *  here, kept in the 契约 membership, and executed by the runner as the closing
 *  check *against the artefact this run just wrote*: a stronger reading than
 *  validating a file left over from last week, and a single-pass one. */
export const CLOSING_CHECK = 'tests/product/full-regression-acceptance-contract.test.mjs';

/** Every executable test file, by category.  Paths are repository-relative and
 *  POSIX; a declared path that does not exist is a failure, not a skip. */
export const MEMBERSHIP = {
  // Engine-level, one module at a time.  These are the suites that may be read
  // as "this function does what it says" without a process, a window or a
  // runtime in the picture.
  单元: [
    'python-core/tests/test_sensitive_batch.py',
    'python-core/tests/test_sensitive_categories.py',
    'python-core/tests/test_sensitive_checks.py',
    'python-core/tests/test_sensitive_context.py',
    'python-core/tests/test_sensitive_decisions.py',
    'python-core/tests/test_sensitive_entities.py',
    'python-core/tests/test_sensitive_folding.py',
    'python-core/tests/test_sensitive_manual.py',
    'python-core/tests/test_sensitive_preview.py',
    'python-core/tests/test_final_regions.py',
    'python-core/tests/test_region_safe_pixels.py',
    'python-core/tests/test_region_worker_products.py',
    'python-core/tests/test_publish_plan_worker.py',
    'python-core/tests/test_sensitive_regions.py',
    'python-core/tests/test_sensitive_resolution.py',
    'python-core/tests/test_sensitive_review.py',
    'python-core/tests/test_sensitive_rules.py',
    'python-core/tests/test_sensitive_scan.py',
    'python-core/tests/test_sensitive_source_binding.py',
    'python-core/tests/test_sensitive_vault.py',
    'python-core/tests/test_atomic_release.py',
    'python-core/tests/test_publication_history_witness.py',
    'python-core/tests/test_adopted_version_history.py',
    'python-core/tests/test_publish_final_text.py',
    'python-core/tests/test_publish_sealed_package_worker.py',
    'python-core/tests/test_publish_sealed_case_binding.py',
    'python-core/tests/test_agent_bound_material.py',
    'python-core/tests/test_agent_material_frame_budget.py',
    'tests/product/release-publication-lock.test.mjs',
    'tests/product/release-safe-pages.test.mjs',
    'python-core/tests/test_ocr_quality.py',
    'python-core/tests/test_office_text.py',
    'python-core/tests/test_self_check.py',
    'python-core/tests/test_secret_prompt_driver.py',
    'python-core/tests/test_vault_passphrase_kdf.py',
    'tests/product/acceptance-timeout.test.mjs',
    'tests/product/acceptance-material-pdf.test.mjs',
    'tests/product/atomic-file.test.mjs',
    'tests/product/case-diagnostic-attribution.test.mjs',
    'tests/product/case-digest.test.mjs',
    'tests/product/case-error-code-closure.test.mjs',
    'tests/product/case-failure-diagnostics.test.mjs',
    'tests/product/case-switch-while-reading.test.mjs',
    'tests/product/case-idempotency.test.mjs',
    'tests/product/case-read-retry.test.mjs',
    'tests/product/case-ipc-window-ocr-fixture.test.mjs',
    'tests/product/case-ipc-window-report.test.mjs',
    'tests/product/case-session-envelope.test.mjs',
    'tests/product/case-session-epoch.test.mjs',
    'tests/product/case-window-runner.test.mjs',
    'tests/product/checkout-line-endings.test.mjs',
    'tests/product/document-routing.test.mjs',
    'tests/product/import-ipc.test.mjs',
    'tests/product/ipc-client.test.mjs',
    'tests/product/ipc-sender.test.mjs',
    'tests/product/ledger-append-race.test.mjs',
    'tests/product/ledger-cas.test.mjs',
    'tests/product/ledger-lock.test.mjs',
    'tests/product/mineru-protocol.test.mjs',
    'tests/product/ocr-quality.test.mjs',
    'tests/product/project-navigation.test.mjs',
    'tests/product/regression-file-budget.test.mjs',
    'tests/product/native-host-event-wait.test.mjs',
    'tests/product/historical-sidecar-acl-maintenance.test.mjs',
    'tests/product/portable-zip-crc.test.mjs',
    'tests/product/portable-environment.test.mjs',
    'tests/product/portable-capture-page.test.mjs',
    'tests/product/release-client.test.mjs',
    'tests/product/release-plan-controller.test.mjs',
    'tests/product/release-sign-controller.test.mjs',
    'tests/product/release-recovery-controller.test.mjs',
    'tests/product/recovery-session-protocol.test.mjs',
    'tests/product/release-plan-job-cleanup.test.mjs',
    'tests/product/release-plan-cleanup-priority.test.mjs',
    'tests/product/release-panel.test.mjs',
    'tests/product/release-material-path.test.mjs',
    'tests/product/release-pointer-intent.test.mjs',
    'tests/product/release-publication-history-witness.test.mjs',
    'tests/product/release-publish-controller.test.mjs',
    'tests/product/release-ipc-window-report.test.mjs',
    'tests/product/release-ipc-window-budget.test.mjs',
    'tests/product/release-status-window-report.test.mjs',
    'tests/product/release-discard-window-report.test.mjs',
    'tests/product/release-adoption-matrix-report.test.mjs',
    'tests/product/release-adoption-unsafe-outcome.test.mjs',
    'tests/product/release-checkpoint-runtime.test.mjs',
    'tests/product/release-cancel-matrix-report.test.mjs',
    'tests/product/route-record-list-busy.test.mjs',
    'tests/product/release-window-cleanup.test.mjs',
    'tests/product/release-matrix-cleanup.test.mjs',
    'tests/product/release-matrix-preparation-proof.test.mjs',
    'tests/product/packaged-release-ipc-report.test.mjs',
    'tests/product/packaged-release-ui-report.test.mjs',
    'tests/product/packaged-release-ui-runner.test.mjs',
    'tests/product/packaged-ui-ipc-observer.test.mjs',
    'tests/product/packaged-ui-controls.test.mjs',
    'tests/product/packaged-ui-wait.test.mjs',
    'tests/product/packaged-ipc-fixture.test.mjs',
    'tests/product/journey-process.test.mjs',
    'tests/product/archive-identity.test.mjs',
    'tests/product/release-session-isolation.test.mjs',
    'tests/product/review-grouping.test.mjs',
    'tests/product/review-readiness-image-artifact.test.mjs',
    'tests/product/refresh-runner.test.mjs',
    'tests/product/sensitive-engine.test.mjs',
    'tests/product/sidecar-protocol.test.mjs',
    'tests/product/sidecar-supervisor.test.mjs',
    'tests/product/sidecar-worker.test.mjs',
    'tests/product/workspace-create-parent.test.mjs',
    'tests/product/workspace-ipc.test.mjs',
    'tests/product/workspace-store.test.mjs',
    'tests/product/workspace-publication-status.test.mjs',
    'tests/product/workspace-switch-guard-contention.test.mjs',
    'tests/product/workspace-switch-guard-holder.test.mjs',
    'tests/product/workspace-switch-steps.test.mjs',
  ],

  // Every checked-in schema, pin and piece of cross-language evidence, plus the
  // repository's own governance baselines.  Named `*-contract` by construction,
  // so the rule that puts them here is a rule about their name.
  契约: [
    'tests/product/publish-sealed-protocol.test.mjs',
    'tests/product/release-publication-case-contract.test.mjs',
    'tests/product/acceptance-contract.test.mjs',
    'tests/product/agent-access-acceptance-contract.test.mjs',
    'tests/product/agent-access-contract.test.mjs',
    'tests/product/sidecar-agent-read-contract.test.mjs',
    'tests/product/agent-index-acceptance-contract.test.mjs',
    'tests/product/agent-index-contract.test.mjs',
    'tests/product/agent-policy-acceptance-contract.test.mjs',
    'tests/product/appcontainer-contract.test.mjs',
    'tests/product/atomic-release-acceptance-contract.test.mjs',
    'tests/product/atomic-release-contract.test.mjs',
    'tests/product/batch-acceptance-contract.test.mjs',
    'tests/product/batch-contract.test.mjs',
    'tests/product/case-ipc-contract.test.mjs',
    'tests/product/case-engine-refusal-contract.test.mjs',
    'tests/product/config-contract.test.mjs',
    'tests/product/decision-acceptance-contract.test.mjs',
    'tests/product/decision-contract.test.mjs',
    'tests/product/electron-window-contract.test.mjs',
    'tests/product/environment-acceptance-contract.test.mjs',
    'tests/product/full-regression-acceptance-contract.test.mjs',
    'tests/product/import-acceptance-contract.test.mjs',
    'tests/product/ipc-acceptance-contract.test.mjs',
    'tests/product/ipc-contract.test.mjs',
    'tests/product/journey-acceptance-contract.test.mjs',
    'tests/product/manual-acceptance-contract.test.mjs',
    'tests/product/manual-contract.test.mjs',
    'tests/product/ocr-quality-acceptance-contract.test.mjs',
    'tests/product/office-acceptance-contract.test.mjs',
    'tests/product/passphrase-record.test.mjs',
    'tests/product/path-grants-acceptance-contract.test.mjs',
    'tests/product/portable-package-contract.test.mjs',
    'tests/product/preview-acceptance-contract.test.mjs',
    'tests/product/preview-contract.test.mjs',
    'tests/product/python-runtime-contract.test.mjs',
    'tests/product/recovery-acceptance-contract.test.mjs',
    'tests/product/region-acceptance-contract.test.mjs',
    'tests/product/region-contract.test.mjs',
    'tests/product/release-allowlist-acceptance-contract.test.mjs',
    'tests/product/release-allowlist-contract.test.mjs',
    'tests/product/release-ipc-contract.test.mjs',
    'tests/product/release-discard-window-acceptance-contract.test.mjs',
    'tests/product/release-matrices-acceptance-contract.test.mjs',
    'tests/product/packaged-release-ipc-acceptance-contract.test.mjs',
    'tests/product/packaged-release-ui-acceptance-contract.test.mjs',
    'tests/product/release-access-controller.test.mjs',
    'tests/product/release-access-boundary-contract.test.mjs',
    'tests/product/publish-plan-protocol.test.mjs',
    'tests/product/release-manifest-contract.test.mjs',
    'tests/product/release-status-engine-contract.test.mjs',
    'tests/product/review-list-acceptance-contract.test.mjs',
    'tests/product/review-list-contract.test.mjs',
    'tests/product/safe-markdown-acceptance-contract.test.mjs',
    'tests/product/safe-markdown-contract.test.mjs',
    'tests/product/security-acceptance-contract.test.mjs',
    'tests/product/sensitive-acceptance-contract.test.mjs',
    'tests/product/sensitive-audit-acceptance-contract.test.mjs',
    'tests/product/sensitive-audit-contract.test.mjs',
    'tests/product/sensitive-contract.test.mjs',
    'tests/product/sensitive-entity-acceptance-contract.test.mjs',
    'tests/product/sensitive-integrity-acceptance-contract.test.mjs',
    'tests/product/sensitive-integrity-contract.test.mjs',
    'tests/product/sensitive-recovery-acceptance-contract.test.mjs',
    'tests/product/sensitive-recovery-contract.test.mjs',
    'tests/product/sensitive-redteam-acceptance-contract.test.mjs',
    'tests/product/sensitive-resolution-acceptance-contract.test.mjs',
    'tests/product/sensitive-resolution-contract.test.mjs',
    'tests/product/sensitive-rule-evidence-acceptance-contract.test.mjs',
    'tests/product/sensitive-signature-acceptance-contract.test.mjs',
    'tests/product/sensitive-signature-contract.test.mjs',
    'tests/product/sensitive-vault-acceptance-contract.test.mjs',
    'tests/product/sensitive-vault-contract.test.mjs',
    'tests/product/secret-prompt-contract.test.mjs',
    'tests/product/shell-acceptance-contract.test.mjs',
    'tests/product/sidecar-integrity.test.mjs',
    'tests/product/sidecar-native-acceptance-contract.test.mjs',
    'tests/product/sidecar-service-acceptance-contract.test.mjs',
    'tests/product/workspace-acceptance-contract.test.mjs',
    'demo/tests/architecture-decisions.test.mjs',
    'demo/tests/demo-contract.test.mjs',
    'demo/tests/license-baseline.test.mjs',
    'demo/tests/security-baseline.test.mjs',
    'demo/tests/t01-1-design-contract.test.mjs',
    'demo/tests/t01-1-plan-contract.test.mjs',
    'demo/tests/test-baseline.test.mjs',
    'demo/tests/upstream-lock.test.mjs',
    'demo/tests/worktree-ignore.test.mjs',
  ],

  // A third-party runtime, a second process, a database-shaped store or a real
  // file on disk.  The unit tests above stop at the module boundary; these do
  // not, which is the whole distinction.
  集成: [
    'python-core/tests/test_markitdown_adapter.py',
    'python-core/tests/test_markitdown_bundle.py',
    'python-core/tests/test_markitdown_lock.py',
    'python-core/tests/test_markitdown_runtime.py',
    'python-core/tests/test_mineru_adapter.py',
    'python-core/tests/test_mineru_bundle.py',
    'python-core/tests/test_mineru_geometry.py',
    'python-core/tests/test_mineru_install.py',
    'python-core/tests/test_mineru_lock.py',
    'python-core/tests/test_mineru_ocr.py',
    'python-core/tests/test_mineru_policy.py',
    'python-core/tests/test_mineru_scored.py',
    'python-core/tests/test_mineru_sources.py',
    'python-core/tests/test_mineru_worker.py',
    'python-core/tests/test_sidecar_worker.py',
    'python-core/tests/test_publish_safe_text_worker.py',
    'python-core/tests/test_publish_windows_acl.py',
    'python-core/tests/test_pdf_quality.py',
    'tests/product/case-controller-chain.test.mjs',
    'tests/product/case-engine-integration.test.mjs',
    'tests/product/case-review-channel.test.mjs',
    'tests/product/case-review-snapshot.test.mjs',
    'tests/product/case-review-write-interruption.test.mjs',
    'tests/product/case-review-recovery.test.mjs',
    'tests/product/case-review-writes.test.mjs',
    'tests/product/crash-recovery.test.mjs',
    'tests/product/agent-fixed-version.test.mjs',
    'tests/product/agent-fixed-version-windows.test.mjs',
    'tests/product/inspector-grant.test.mjs',
    'tests/product/markitdown-adapter.test.mjs',
    'tests/product/mineru-adapter.test.mjs',
    'tests/product/mineru-management.test.mjs',
    'tests/product/mineru-native.test.mjs',
    'tests/product/mineru-ocr-evidence.test.mjs',
    'tests/product/mineru-ocr.test.mjs',
    'tests/product/mineru-service.test.mjs',
    'tests/product/native-build-reproducibility.test.mjs',
    'tests/product/office-import.test.mjs',
    'tests/product/office-text.test.mjs',
    'tests/product/pdf-routing.test.mjs',
    'tests/product/publish-inspect-acl-windows.test.mjs',
    'tests/product/publisher-acl-windows.test.mjs',
    'tests/product/publisher-root-binding-windows.test.mjs',
    'tests/product/publisher-root-key.test.mjs',
    'tests/product/release-register.test.mjs',
    'tests/product/release-safe-text-case.test.mjs',
    'tests/product/release-locked-plan-cache.test.mjs',
    'tests/product/release-safe-text-package.test.mjs',
    'tests/product/release-adoption-gate.test.mjs',
    'tests/product/release-adoption-controller.test.mjs',
    'tests/product/release-adoption-io.test.mjs',
    'tests/product/release-discard-controller.test.mjs',
    'tests/product/release-recover-engine-session.test.mjs',
    'tests/product/release-rollback-controller.test.mjs',
    'tests/product/release-rollback-engine-session.test.mjs',
    'tests/product/release-publish-engine-session.test.mjs',
    'tests/product/release-access-engine-session.test.mjs',
    'tests/product/release-sign-engine-session.test.mjs',
    'tests/product/release-sign-intent.test.mjs',
    'tests/product/release-sign-process-restart.test.mjs',
    'tests/product/release-sign-job.test.mjs',
    'tests/product/release-recovery-engine-session.test.mjs',
    'tests/product/release-recovery-intent.test.mjs',
    'tests/product/release-recovery-process-restart.test.mjs',
    'tests/product/contained-recovery-grant.test.mjs',
    'tests/product/release-status-controller.test.mjs',
    'tests/product/route-record-store.test.mjs',
    'tests/product/sidecar-host-contention.test.mjs',
    'tests/product/sidecar-native.test.mjs',
    'tests/product/sidecar-service.test.mjs',
  ],

  // Import to publication, driven through the real renderer bundle and a real
  // window.  These are the suites that would notice if two layers agreed with
  // each other and neither agreed with the user.
  端到端: [
    'tests/product/production-entry-root.test.mjs',
    'tests/product/document-routing-acceptance.test.mjs',
    'tests/product/findings-list-window.test.mjs',
    'tests/product/import-panel-trace.test.mjs',
    'tests/product/manual-panel.test.mjs',
    'tests/product/preview-window.test.mjs',
    'tests/product/region-panel.test.mjs',
    'tests/product/renderer-shell.test.mjs',
    'tests/product/workspace-channel-busy.test.mjs',
    'demo/tests/manual-redaction.test.mjs',
    'demo/tests/offline-demo.test.mjs',
  ],

  // The suites whose subject is what may be written down, where it may be
  // written, and who may read it afterwards.  §10 names the surfaces: logs,
  // crash reports, temporary directories, the clipboard and the publication
  // tree.  Several of these files are also unit or integration suites; that is
  // the overlap described in the header, and it is declared, not accidental.
  隐私: [
    'python-core/tests/test_agent_access.py',
    'python-core/tests/test_agent_index.py',
    'python-core/tests/test_release_allowlist.py',
    'python-core/tests/test_publish_sealed_package_worker.py',
    'python-core/tests/test_sensitive_audit.py',
    'python-core/tests/test_sensitive_recovery.py',
    'python-core/tests/test_recovery_worker.py',
    'python-core/tests/test_recovery_container.py',
    'tests/product/recovery-container-harness.test.mjs',
    'python-core/tests/test_sensitive_signature.py',
    'python-core/tests/test_signature_snapshot.py',
    'python-core/tests/test_signature_worker.py',
    'python-core/tests/test_sensitive_verify.py',
    'python-core/tests/test_sidecar_case_review.py',
    'tests/product/agent-policy.test.mjs',
    'tests/product/agent-policy-export.test.mjs',
    'tests/product/batch-journal-store.test.mjs',
    'tests/product/crash-recovery.test.mjs',
    'tests/product/decision-journal-store.test.mjs',
    'tests/product/decision-generation-witness.test.mjs',
    'tests/product/decision-rebinding.test.mjs',
    'tests/product/decision-regroup.test.mjs',
    'tests/product/manual-case-chain.test.mjs',
    'tests/product/case-navigation-task-state.test.mjs',
    'tests/product/manual-selection.test.mjs',
    'tests/product/native-prefix-read.test.mjs',
    'tests/product/manual-journal-store.test.mjs',
    'tests/product/region-export-block.test.mjs',
    'tests/product/region-case-chain.test.mjs',
    'tests/product/region-artifact-store.test.mjs',
    'tests/product/region-render-channel-contract.test.mjs',
    'tests/product/region-scan-binding.test.mjs',
    'tests/product/review-readiness.test.mjs',
    'tests/product/review-readiness-channel-contract.test.mjs',
    'tests/product/review-readiness-case.test.mjs',
    'tests/product/preview-confirmation-contract.test.mjs',
    'tests/product/preview-witness-readiness.test.mjs',
    'tests/product/region-native-methods.test.mjs',
    'tests/product/region-input-stage.test.mjs',
    'tests/product/region-plan-schema.test.mjs',
    'tests/product/final-region-contract.test.mjs',
    'tests/product/region-plan-panel.test.mjs',
    'tests/product/region-safe-image-window.test.mjs',
    'tests/product/release-safe-text-case.test.mjs',
    'tests/product/release-safe-text-package.test.mjs',
    'tests/product/review-context.test.mjs',
    'tests/product/review-panel.test.mjs',
    'tests/product/review-salt.test.mjs',
    'tests/product/review-salt-boundary.test.mjs',
    'tests/product/secret-prompt-contract.test.mjs',
    'tests/product/source-binding.test.mjs',
  ],

  // Walked through a directory-walk, a link, an archive or a parser with an
  // input chosen to be wrong.  MALICIOUS_KINDS above names one witness per kind
  // the task book lists, and the runner checks that each witness is a member
  // here rather than merely mentioned.
  恶意文件: [
    'python-core/tests/test_pdf_quality.py',
    'python-core/tests/test_safe_markdown.py',
    'tests/product/import-file-kind.test.mjs',
    'tests/product/native-path-broker.test.mjs',
    'tests/product/region-worker-products.test.mjs',
    'tests/product/path-grants.test.mjs',
    'tests/product/safe-import.test.mjs',
    'tests/product/window-security-policy.test.mjs',
  ],
};

/** Red results that are declared *before* the run, with the command that clears
 *  them.  The runner requires the observed red set to equal this set exactly:
 *  an extra red means something new broke and this register must not absorb it,
 *  a missing red means the register is stale and must be emptied.  A register
 *  that is never emptied is how a project learns to stop reading its own CI. */
// Both historical entries were re-tested successfully on 2026-09-20:
// native-tree acceptance and its contract, and the unchanged MarkItDown suite.
// The final regression must now contain no failures; no known-red exemption.
export const KNOWN_RED_REGISTER = [];
