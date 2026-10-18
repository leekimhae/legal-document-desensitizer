# SDD ledger — plan: docs/superpowers/plans/2026-10-18-wb08-batch-ux-capacity.md

Base c7b268815746e57a82df503a36b24a2247fb7796; branch codex/wb08-batch-ux-capacity; user approved direct implementation 2026-10-18.
Ruling: execute continuously after user explicitly requested start; no repeated process approval.
Ruling: use native managed worktree; node_modules junction reuses dependencies; physical pinned runtimes copied for strict ancestor integrity, native tests serialized. Root checkout unchanged.
Ruling: retain 64 files/batch and 256 imported/case; disclose downstream64 review cap. Bytes raised independently; avoid unreviewed changes to entity/count contracts.
Preflight:
| Tasks | Shared interface | Finding |
| capacity/backend | importLimits/import-store | capacity owns constants/collector, backend owns targeted lookup; root schema pins |
| backend/renderer | batch contract | backend publishes exact types; root waits before coding IPC |
| UI/renderer | App and Recognition | UI owns App only; root Recognition; busy callback remains |
| all/tests | native runtime + Git index | native serial slots; root commits paths serially |
| capacity self | byte/parse caps | matches32MiB file,2GiBbatch,8GiBcase |
| backend self | overlap and cleanup | actual native overlap required, not only mocked queue |
| UI self | progressive disclosure | preserve mounted busy and primary final preview |
| integration self | contract and schema | generated pins after stable APIs |
| packaging self | source binding | freeze before native/final packaging |
Task 1: complete code + Node5/Python60 + native safe-import18/18; invalid-candidate quota P2 fixed.
Task 2: complete;64pure + final8native passed, all6review findings fixed; no source changes after freeze.
Task 3: code complete; disclosure and rendered labels passed;36layout scenarios final green.
Task 4: complete;static/build,19closure +1budget pass;194/195main with proven preexisting T03.4 digest mismatch.
Task 5: complete;full package CRC/SHA,75inputbindings,selfcheck,smoke,handoff passed;T NOT_RUN;final docs/evidence included in this commit.
