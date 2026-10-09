# Task 1 independent review

Fresh reviewer: wb06_prepare_review, read-only, base c42e169, scoped working-tree diff.

Spec compliance and code quality: passed for the four-file patch; no blocking defect. Valid integer bounds, existing PATH_INVALID category, one computation and both production wires verified. Shared supervisor, worker/grace/exit/cleanup/native/Mutex and outer budgets unchanged; no renewal or reach expansion.

Evidence: final pure suites 41/41, exit0, no cancellation/skip/todo or runtime warning. RED18+7 intentionally proves the new policy entry was missing; it does not individually reproduce all lifecycle regressions. GREEN executes the lifecycle assertions. Expiry injection proves supervisor refusal/cleanup but real PathGrantService timer, native ACL cleanup and runCaseJob integration remain root-owned gates.
