# R17 NO_CASE Closeout Implementation Plan

> For agentic workers: execute inline with test-driven development and independent Root review.

Goal: collect only new round17 runtime evidence after its initial readiness failure and normal close, without replaying business.

Architecture: host binds actual preflight/start/stop/normal-close byte hashes; standalone PS5.1 verifies protected old identities, exact extra trees, absence of all business artifacts, empty new output, zero product processes, and original offline/policy. It copies only the new runtime tree into an exclusive sibling closeout directory and ZIP. A separate Python verifier recomputes exact ZIP members, CRC, bytes/SHA, binding, runtime pins, and NO_CASE flags.

Spec: Root task 2026-11-16 R17 initial-readiness first-stop NO_CASE closeout.

Constraints: run full17-20261116-01 only; 3884/start 14:44:23.7573710Z; no case/import/parse/scan/group; no18; no product/network/policy mutation; no old-case/special-root copying; preserve all prior files; CreateNew writes only.

- [ ] Add failing host-binding and PS5.1 AST/NO_CASE fixture tests.
- [ ] Build host binding from actual raw receipts, 197 directories/12 protected/5 install/3 old cases and 651 extra file pins/3 roots.
- [ ] Implement standalone read-only PS collector and ZIP manifest with stable source checks.
- [ ] Implement host ZIP CRC/exact-member/byte verifier and fixtures.
- [ ] Run only new affected tests and lint, freeze source/commands/results under this directory, hand to Root for review and unique guest invocation.

Review focus: forbidden claim/bridge vs static .ps1 names; extra tree additions/removals/reparse; normal-close anchoring without fabricating missing startedUtc; output exactly two empty directories; source or policy/process changes during ZIP.
