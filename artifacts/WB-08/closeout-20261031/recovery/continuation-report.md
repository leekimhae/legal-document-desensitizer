# Same-stage precompiler continuation preparation

Root's first explicit executable restoration stopped after 29 pinned output
copies and three exact-HEAD Python raw restorations, before any compiler ran.
The original `executable-restore-01/failure.json` remains failed and unmodified,
SHA256 `3150e006351cbfcc57fc975d96e7e06434ed2df2364048ae4ff0dd5492e2faa1`.
The original restoration script and its strict Git guard are unchanged.

## Read-only diagnosis

The three current Python raw files match exact HEAD bytes and the original
task3 restoration records. They contain LF only. Index debug initially retained
the former CRLF sizes, with differences exactly equal to LF counts:

| File | Cached old size | Exact HEAD/current size | LF count |
| --- | ---: | ---: | ---: |
| review.py | 17302 | 16947 | 355 |
| decisions.py | 38994 | 38241 | 753 |
| batch.py | 29466 | 28885 | 581 |

`core.autocrlf=true` comes from the system Git configuration; no per-file
attributes were reported. While status showed M, `git diff --raw` was empty,
normalized diff exited0 and cached diff exited0. Root separately refreshed Git's
index stat information after verifying the contents. Subsequent independent
read-only checks found status empty, full `diff --quiet HEAD` exit0 and full
cached diff exit0. No source bytes or staged content were changed by this
diagnostic task. This supports a cached-stat/CRLF state discrepancy rather than
a semantic source change; no dirty-path allowlist was introduced.

## Bounded continuation

`continue-executables.mjs` defaults to read-only `--plan`; mutation requires the
exact `--continue` flag. It accepts only the frozen original failure state:
copies29, Python3, compilers0, zod0 and Electron0, with every gate false.
It verifies the original plan, failure and two result records by frozen hashes,
all29 current output files, all3 current exact-HEAD Python bytes, all3 saved
before files, unchanged original build receipt, original compiler source pins,
private Node, complete source zod/Electron payloads and current residuals.
Status and full tracked/cached diffs must remain clean under the original
strict policy. An existing Native executable, compiler log, compiler-temp or
earlier continuation refuses the operation.

Only then may it create `executable-restore-01/continuation-01` with exclusive
new records and execute the four original compiler entry points. It verifies
all33 original product pins before installing only plain zod and missing
approved Electron files. Original failure/receipts stay unchanged even on
success. Any compiler/hash/closure failure preserves the continuation failure
and prevents an automatic second attempt. No Python rewrite, copy29 retry,
model, Native host execution, product/UI/G invocation or actual batch occurs.

## Preparation verification

- `continuation-01-red.log`: 7 expected missing-feature failures.
- `continuation-02-green.log`: 7/7 pure tests passed; syntax exit0.
- `continuation-03-plan.json`: real read-only plan exit0, empty stderr; confirms
  original copies29/Python3/compilers0 and 73 missing Electron members.
- `continuation-04-combined-green.log`: original17 + new7 = 24/24 passed,
  no skips/cancellations.
- At handoff, continuation-01 does not exist and source out/native has zero
  executable files. This preparation did not invoke `--continue`.

Frozen continuation script SHA256:
`51c054d255eec016e83e5f618bcc7d92880c76569d285966dd5617ae6355d3c4`.
Test SHA256:
`37a978d2ff738743219386f1aca05df841ce6102543de9dd531b1215297d23b2`.
Real plan SHA256:
`f138904fb3e7fe1a5df8508958563b19d927f2bcfddde70bcbc5955326c1a63b`.
