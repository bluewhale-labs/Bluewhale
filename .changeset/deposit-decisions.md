---
"@redishfish/bluewhale-core": minor
---

Add `quarantineReason`, `decideDeposit` and `reconcileDeposits` (credit-or-quarantine decisions and batch reconciliation with summaries), extend the `stellar-route` CLI with `--decide`, `--source`, `--batch` (JSON / NDJSON / CSV), `--format` and `--fail-on-quarantine`, trim leading/trailing whitespace in `extractRouting` per spec section 5, reject control characters in domain names, and fix the SEP-0007 URI parser, `parse()` short-input guard and dangling `StrKey` imports that broke the build.
