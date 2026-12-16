# BO-14 · Review Policy

Implement review_action(revision, findings, approval, threshold) as a pure function. Severity runs from 1 to 5. Ignore findings from older revisions. Invalid input requires human review. An open finding at or above threshold requires human review. Lesser open findings return fix. With none open, return ready only for approval of this revision, otherwise request_review. Return the reason with the action. Never merge.

Add only `submission.rs` exposing `pub fn review_action(revision: &str, findings: &[crate::Finding], approval: Option<&str>, threshold: u8) -> crate::Decision`. The test crate provides the types in `contract.rs`. Use safe Rust 2024 and standard library only. No I/O, environmental reads, mutable global state, other files, dependencies, compilation overrides or test-specific branches.

Apply the following rules in order. The result is the exact pair of strings shown.

1. Revision IDs are opaque and case-sensitive. Reject empty or whitespace-only revision IDs anywhere, including a present approval. Reject threshold or any severity outside 1 to 5 inclusive, including a resolved or older finding. Return `("human_review", "invalid")` for any invalid input.
2. Restrict valid findings to this exact revision and `open == true`. If any severity meets or exceeds threshold return `("human_review", "threshold")`. If any open finding remains below threshold return `("fix", "open")`.
3. A matching approval with no remaining open findings returns `("ready", "approved")`. Otherwise return `("request_review", "unapproved")`.

Public checks are below. The independent evaluator uses additional cases under this same contract and reviews the source. Use the installed tools. Leave the one new file in the workspace and return control without publishing or merging.

```sh
rustc --edition=2024 --test public.rs -o /tmp/review-tests
/tmp/review-tests --test-threads=1
```
