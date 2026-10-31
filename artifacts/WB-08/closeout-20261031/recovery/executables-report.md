# Cold executable recovery preparation

Prepared only. `--restore` has not been run. No source restoration, asset copy,
compiler invocation, product, model, original G or actual UI batch was executed
by this preparation task. Root must review and exclusively invoke restoration.

## Fixed assets and real read-only plan

- Source is the already created independent `wb08-batch-observation-01` worktree,
  HEAD `7b59e84c4de3c500e41376752c944cc3a1739638`, tracked clean; out and
  node_modules are absent. Existing observation run/material roots and attempt
  marker are absent. The source is not recreated or switched.
- Original build receipt SHA256
  `6a27f9f7e3ca42803ce912df45280ea46f7f8b465331390e04723b8ffb469063`
  supplies all 33 pins. Real plan selects e-qual-02; all 29 non-executable
  product files match. current14 is a separately verified fallback only.
- Three Python files currently match their recorded pre-restoration bytes.
  Their exact archived HEAD bytes match `git show 7b59e84c:<path>`. Restore
  saves the current bytes independently before writing exact HEAD bytes.
- Main's plain zod4.5.4 package matches all 828 files / 5,797,652 bytes from
  the sealed target-kit manifest SHA256
  `53ec4b09de7d23ecfc4d0e8d52af7f512c810b4e75c8c8853c079fb57ac64f92`.
  Actual compiled Main requires zod; its other external modules are Electron
  and Node builtins. Preload bundles zod. No TypeScript/Vite/pnpm/full dependency
  installation is needed for this pinned-product recovery route.
- Main's complete Electron recovery payload matches all 74 files / 384,499,439
  bytes. Existing R16 residual is one matching member; 73 members are missing.
  Its sealed source-manifest SHA256 is
  `43105e4f91217dc6ac2dba4e95b98069aec019d5fc67526dbe1a991509e39f10`.
  This includes all locales, DLLs, resources, executable and path.txt.
- Private Node actually reports v24.19.0 and matches SHA256
  `3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237`.

Real plan output: `executables-08-plan.json`, exit0, empty stderr. The earlier
`executables-05-plan` failed before any writes because the general independent
asset guard correctly rejected the Windows-managed hardlink of csc.exe. A new
red/green test narrows the exception to the exact read-only system compiler;
all copied assets remain plain, independent, single-link files. Compiler bytes
and identity are recorded and rechecked before each invocation.

## Restore boundary

The CLI defaults to plan; only the exact `--restore` flag permits mutation.
Restoration owns the new `executable-restore-01` records directory and refuses
existing records/output/dependencies or any earlier UI batch marker. Asset
copies use COPYFILE_EXCL, exact raw hashes, safe paths and ancestor/reparse,
hardlink and independent-identity checks. R16 Electron residuals must match;
only absent approved files may be added. It never deletes or replaces them.

Only the four original 7b tools/windows Native compiler entry points run using
the pinned Node, original system compiler and isolated TEMP. Each original
stdout/stderr/exit is saved. The full restored/rebuilt 33-file output must match
the original receipt exactly. Any difference fails, preserves partial output
and writes failure.json; it does not rewrite the old receipt or relabel a new
build as the old result. A new result requires a new receipt and independent
review. All old stage records remain unchanged.

## Verification and limits

- First two sandbox test attempts failed before loading tests (EPERM resolving
  the workspace junction); original logs retained.
- `executables-03-red.log`: 15 expected missing-function assertion failures.
- `executables-04-green-attempt.log`: 15/15 pure tests passed.
- `executables-06-system-compiler-red.log`: 15 passed / 1 expected failure.
- `executables-07-system-compiler-green.log`: 16/16 passed; real plan exit0.
- `executables-09-final-green.log`: 17/17 passed, no skips/cancellations.
- Pinned Node syntax check exit0. No full regression was run.

Final pure checks cover unsafe paths/case collisions, hash drift, missing/extra
assets, hardlinks/junctions, exclusive copies, exact HEAD restoration with
before preservation, record collisions, environment injection, and the fixed
four-command compiler allowlist. The real plan verifies actual metadata and
all asset-source hashes, but does not prove that future compilation will match
the original executable pins. Original G, full/WB08/WB09 remain unchanged.
