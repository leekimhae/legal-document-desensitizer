# Full candidate packaging

- Source commit: 6f4936772307aa34b29f9f4d1d4b40925300b0a6
- All stages exit 0: preflight, full build, full ZIP verification/extraction, packaged self-check, packaged production window smoke, verified handoff.
- ZIP: 2386309787 bytes; 30449 members; 75 app/native/engine inputs match current frozen outputs byte for byte.
- SHA256: 9e577beceb8071de2dbe11f48df9c62dfefeff2e1afa0ee868703f9bdb598f3f
- Destination: C:\Users\29628\Desktop\2026案件脱敏软件\releases\portable\WB08-BATCH-UX-20261018\legal-redactor-portable-full-0.1.0.zip
- Self-check duration: 7377 ms; smoke duration: 1202 ms.
- T retest NOT_RUN; cleanEnvironmentVerified, functionalAcceptance, formalAcceptance, distributionAllowed, productionReady, powerLossTested remain false.

## Evidence

- dependency-isolation-final.json; dependency-isolation-report.json; dependency-cache-complete.json; formal-build-isolated-retest.log.
- package-preflight-final.log; package-build.log; package-build-exit.json; package-verify.log; package-verify-exit.json.
- full-zip-verification.json; package-extraction.json; packaged-input-binding.json; package-identity.json.
- package-self-check.log; package-self-check-exit.json; package-self-check-report.json; package-self-check-stage.log.
- package-smoke.log; package-smoke-exit.json; package-smoke-stage.log.
- package-handoff.json; package-handoff.log; package-handoff-exit.json; package-summary.json.

The original dependency tree, package.json and lock were not changed. CAS restore was exact-lock bound and performed only in the isolated worktree, without network access.
