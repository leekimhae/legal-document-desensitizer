# WB08 OCR performance: DO NOT SHIP

Status: LOCAL_AB_SCREEN_FAILED_NO_SHIP. The predeclared local screening rule was not met; do not deliver a speedup installer to T.

| Measure | Baseline | Candidate | Reduction |
| --- | ---: | ---: | ---: |
| Route total | 393104 ms | 337299 ms | 14.195989% |
| MinerU attempt | 349828 ms | 299109 ms | 14.498268% |
| recognizing to writing | 141788 ms | 127885 ms | 9.805484% |
| Observed Python OS peak working set | 7976665088 bytes | 7977885696 bytes | -0.015302% |
| Sampled Python private bytes | 10000625664 bytes | 9991409664 bytes | 0.092154% |

The rule required at least 10% reduction in recognizing-to-writing OR observed Python OS peak working set, with no timing regression. Recognizing improved only 9.805484%; OS peak working set increased 0.015302%. Lower route total and private bytes do not replace that rule. Do not round 9.805484% to 10%.

Text, 12 blocks and their order/coordinates, 2 pages and assets, and confidence are identical. Source/build, 17 selected package files plus manifest, five authorized payload files, two native jobs per run, journal/lease cleanup and empty final process samples were verified. This is not verification of every package/runtime byte.

Preserved failures: mixed-four baseline01 raw exit2 with a synthetic TXT TIMEOUT; baseline-pdf01 raw exit4/phase failed with the unique UnknownVizError. Only a SHA-bound supplement permits OCR-data-only use of that baseline; its driver/visual gates remain false. Visualization instrumentation origin is inferred from current source flow after successful OCR; no exact throw stack or launch-time source hash is claimed. Candidate raw exit0/sampler0 succeeded, with visualCapture not-requested, not a visual pass.

Generic compare passed=true means equal data and any reduction; release-screen performanceScreenPassed=false means the predeclared 10% gate failed. Nonzero screening exit is an expected rejection signal, not a failed candidate OCR run.

One ordered local pair has uncontrolled OS-cache order effects. Recognizing includes inference, normalization, crops and quality construction. Five-second OS-peak and private sampling are different metrics and do not prove swapping or performance on T. Driver elapsed and batch observation timing were excluded.

functionalAcceptance=false; formalAcceptance=false; distributionAllowed=false; productionReady=false. No new model/baseline rerun, installer run, package finalization or target-machine retest. Original raw evidence stays local and unchanged; this summary and manifest contain no OCR body or image bytes.
