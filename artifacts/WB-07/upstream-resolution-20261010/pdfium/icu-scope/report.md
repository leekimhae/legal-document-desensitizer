# ICU scope review for official plain Windows PDFium 7891 and 7999

Status: fixed-source documentary applicability established; ICU notice closure is conditional on the parent audit's actual DLL/build binding and final distribution checks. `gateSatisfied=false`; `productionReady=false`.

Both archive-selected `licenses/icu.txt` files have SHA-256 `93679f4389d53b6835d89843f251844fb9bc455b35bab036d3c8e7abe497a47a`. Their complete 568-line content matches each pinned ICU `LICENSE` after changing CRLF to LF only. The source files have SHA-256 `e55522d81edc687a341a4411e0776e54ca654e90147f354a90458aaced4116af`. All sections, punctuation, and copyright text remain equal. A generic MIT or Unicode identifier does not represent the full set of terms.

## Fixed authoritative sources

| PDFium release branch | PDFium commit supplied by parent | ICU DEPS revision | ICU version |
| --- | --- | --- | --- |
| 7891 | `eee4375737f7647ce69053ae4fc3639c233f2b02` | `3859e64eed5d34544b27fbcab0ac1685ce83df3c` | 78.2 |
| 7999 | `e9fc01804a0c5224ea780ad782abb8cfede628ef` | `d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738` | 78.2 |

The branch commits/DEPS pins came from the parent's saved `pdfium-DEPS-{7891,7999}.txt` and branch JSON receipts. This agent fetched the ICU files directly from the official Chromium ICU Gitiles repository at those immutable revisions. Matching a current branch snapshot does not by itself bind a DLL; the parent must inspect the builder checkout/ref and release evidence.

Primary license URLs: [7891 ICU LICENSE](https://chromium.googlesource.com/chromium/deps/icu/+/3859e64eed5d34544b27fbcab0ac1685ce83df3c/LICENSE), [7999 ICU LICENSE](https://chromium.googlesource.com/chromium/deps/icu/+/d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738/LICENSE). `README.chromium` labels the license MIT, but explicitly points to `LICENSE`; the exact file starts with `UNICODE LICENSE V3`, SPDX `Unicode-3.0`, followed by additional terms. The exact file controls this review.

All successful requests have URL, fixed revision, retrieval UTC time, filename, SHA-256, and byte count in `fetch-*-receipts.json`. No GitHub API was used. Six initial path hypotheses returned 404: `source.gni`, `icu.gni`, `filter/common.json`, on each revision. The saved root tree and actual GN imports identified the correct `sources.gni`, `config.gni`, `filters/common.json`; these were subsequently fetched. These failures are recorded, not counted as missing license evidence.

## Full-file obligations and applicability

Line references apply to both bundled full files and the fixed source `LICENSE`.

| Section / lines | Scope and terms | Conservative distribution treatment |
| --- | --- | --- |
| Unicode V3, 1–41 | Unicode software and data; commercial use/modification/distribution allowed. Copyright and permission notice must accompany copies or associated documentation. The named holders cannot be used to advertise/promote without written authorization. Warranty and liability disclaimers follow. | Retain the complete file with the software documentation. Track nonendorsement as a behavioral obligation; a hash check alone cannot establish it. |
| Legacy ICU 1.8.1–57.1, 53–86 | IBM and others' legacy permission notice requires copyright and permission in copies and supporting documentation, and restricts promotional use of names. | Keep this historical section intact; it does not relabel ICU78.2 as an old release or establish which old objects remain. |
| cjdict / Google, 90–141 | BSD redistribution conditions require source notices or binary documentation/materials to retain copyright, conditions, disclaimers; no Google/contributor endorsement. Describes processed word-list derivation. | Keep the entire cjdict block, including the nested terms and provenance. |
| libtabe / TaBE and Academia Sinica, 143–216 | Two BSD-style sets of copyright, binary documentation conditions, and nonendorsement, plus the Chih-Hao Tsai credit. | Keep both sets and the credit. Their presence must not be collapsed into a single BSD label. |
| IPADIC / NAIST / ICOT, 219–292 | Any original/modified copy must include NAIST copyright and following paragraphs. ICOT requires the NO WARRANTY section to appear on or be attached to the program in substantially the given form, and distribution must comply with applicable laws. | Keep all paragraphs attached through distribution documentation; full-file retention satisfies the text-preservation mechanism. Applicable-law and warranty/endorsement behavior is not proven by a local file hash. |
| Lao dictionary, 296–334 | BSD-style source and binary copyright/conditions/disclaimer retention; attribution names Brian Eugene Wilson and Robert Martin Campbell. | Full-file retention preserves the identified binary-documentation conditions. |
| Burmese dictionary, 338–376 | BSD-style source/binary preservation and no Myanmar Karen Word Lists/contributor endorsement; attribution LeRoy Benjamin Sharon. | Preserve the full block and do not imply endorsement. |
| Time Zone Database, 380–401 | Describes TZ data/code as public domain, with contributor waiver and RFC ownership explanation. | Preserve the supplied provenance; this section imposes no described source-delivery requirement. |
| Google double-conversion, 405–432 | V8 authors' BSD-style source/binary preservation and Google/contributor nonendorsement. | Retain full conditions and disclaimers. `sources.gni` positively declares double-conversion runtime source. |
| nlohmann/json, 436–460 | MIT permission and copyright notice in copies/substantial portions. Named ICU4C vendor file. | Keep this block even though the saved GN runtime source list does not name `json.hpp`; absence from that list is not a universal source-ownership or DLL object proof. |
| aclocal.m4 / pkg.m4, 464–495 | GPL2-or-later scoped to the pkg.m4 macros; special exception permits the program's distribution terms when the file is part of a program with an Autoconf-generated configuration script. The license itself says ICU4C satisfies it through `configure`. | This does not label ICU's runtime DLL GPL. Plain DLL scope does not establish redistribution of the scripts. If distributing source/scripts, retain the actual script notices and confirm the described exception context or separately fulfill applicable GPL terms. |
| config.guess, 499–525 | GPL3-or-later scoped to this file, with the same Autoconf exception; explicitly an additional permission under GPLv3 section 7. | Same source/script boundary. Full LICENSE retention alone would not discharge an independent GPL source-distribution obligation outside the stated exception. |
| install-sh, 529–542 | Older MIT permission; copyright in copies, copyright/permission in supporting documentation, no M.I.T. advertising/publicity without written permission. | Preserve the block. No evidence that this installer script is a GN runtime input. |
| sorttable.js, 546–568 | MIT-style terms explicitly only for ICU4J. | Retain conservatively; ICU4C Windows DLL scope does not establish ICU4J inclusion. |

The bundled full file can close the *identified ICU binary text-retention requirement* without a per-object map when distributed intact with the corresponding software. Overinclusion of upstream sections avoids unsupported deletion decisions. This is a limited documentary conclusion: it does not assert whole-product license closure, that every upstream file is permissive, that every section compiled into the DLL, or that behavior-dependent conditions are already fulfilled.

## LSTM and build-scope evidence

The pinned [7891 `sources.gni`](https://chromium.googlesource.com/chromium/deps/icu/+/3859e64eed5d34544b27fbcab0ac1685ce83df3c/sources.gni) and matching 7999 file declare `source/common/lstmbe.cpp` and double-conversion files. They do not list the named Autoconf scripts, `sorttable.js`, or `json.hpp` among ICU runtime compilation inputs. This is source-level build evidence, not a linked-object map.

The LSTM runtime source begins with a Unicode copyright/terms-of-use header. Four model files on each revision were fetched and have the same Unicode header: `Burmese_codepoints_exclusive_model4_heavy`, `Thai_codepoints_exclusive_model5_heavy`, `Burmese_graphclust_model5_heavy`, and `Thai_graphclust_model4_heavy`. The last two are exactly the resources named in the saved [LSTM patch](https://chromium.googlesource.com/chromium/deps/icu/+/3859e64eed5d34544b27fbcab0ac1685ce83df3c/patches/lstm.patch). The patch removes their root-resource references, and the actual pinned `source/data/brkitr/root.txt` has no `lstm` resource block. `README.chromium` describes removal for Thai and Burmese. The selected model evidence supplies no basis for inventing a separate LSTM license blocker or requiring Apache terms.

The saved LSTM directory trees contain 12 model files each. This review inspected 4 per revision, not all 12; it does not claim exhaustive model ownership or that models are absent from all data payloads. Even if one of the inspected models were shipped, its identified Unicode terms are retained by the full ICU notice. A claim that an uninspected model has different ownership would require new primary evidence.

The dictionary root resource references cjdict, Khmer, Lao, Burmese, and Thai dictionaries. The complete license preserves all special dictionary blocks it provides; source/file mapping was not used to delete any of them. Exact inclusion of those compiled dictionary resources was not measured here.

Both pinned `source/configure` files identify GNU Autoconf2.72 for ICU78.2 in their header. This independently supports the full-source exception context described in the license for pkg.m4/config.guess. It does not authorize distributing those files separately stripped of their license or assume the exception applies to arbitrary downstream build tooling.

## Closure conditions and remaining checks

1. Parent confirms the exact official builder source/ref for each archived plain Windows DLL, binding the inspected ICU pins to the actual files. Pending in this agent's report.
2. Final installer/offline distribution retains the complete `icu.txt` bytes (or source-content-equivalent full license with all notices) with software documentation. Existing archive-selected inputs are confirmed; final installed locations are outside this agent's scope.
3. Product marketing does not use the named holders/contributors for prohibited endorsement/promotion, and the ICOT notice/legal-distribution conditions are respected. These are retained requirements, not claimed verified by an automated static test.
4. The reviewed scope is plain ICU4C DLL distribution. Any additional source archive, separately redistributed scripts, ICU4J files, modified models, or new binary variants requires a scope check.

An inventory record such as `LicenseRef-ICU-Composite` can index this exact complete file and applicable obligations, but existence of that identifier is not evidence that conditions 1–4 are satisfied. This report intentionally keeps `gateSatisfied=false`.

## Verification

`verify-icu-scope.ps1` was executed offline after the source receipts were saved. Result: 66/66 checks passed, exit 0. It verifies every successful receipt's SHA-256, records the known 404 path corrections, exact bundled hashes and normalized full-license equality, relevant GN entries, root-resource omission, selected model headers, and generated configure headers. It performs no network access or upstream execution. Its `offline-assertions.json` expressly keeps `gateSatisfied=false` and `productionReady=false`. No installation, build, DLL load, product-source edit, commit, or push was performed by this agent.

