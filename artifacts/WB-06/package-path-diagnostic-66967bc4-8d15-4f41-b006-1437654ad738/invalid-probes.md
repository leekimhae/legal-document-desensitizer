# Invalid preliminary primitive probes

The final raw-prepare.mjs attempt is also INVALID: its header and decoder used
UInt32LE, while the actual host protocol uses UInt32BE. Parsing threw
"truncated frame body" before persisting child stdout/stderr/receipt. The
command exited 1 immediately; the raw-native-recovery directory was empty.
This does not establish the product host failure code. The user paused the
task before any correction or rerun. Preserve this script and create a new
versioned probe on resume, validating framing first and saving raw bytes before
decoding. Do not run this retained invalid script.

The initial tool invocation used modern PowerShell7.6.5/.NET10.0.11 and a
guessed .runtime/mineru path, not the actual mineru-3.4.5-cpu directory. Its
258/256-character missing-path observations and null inner-exception handling
are not evidence for the failure cause.

The retained framework-primitives.json used the correct268/266-character files
but still ran in modern PowerShell despite the tool shell parameter. File
attributes succeeded and its missing GetAccessControl method is a runtime
mismatch, not a product result. This preliminary file is retained unchanged.

The explicit Windows PowerShell executable was then launched as a child process:
version5.1.26100.9444, Framework4.0.30319.42000. The ASCII framework-probe.ps1
requires those runtime major versions before observing the real input paths.
Only framework-primitives-valid.json, if produced by that version-checked
child, may establish the intended Framework primitive observation.
