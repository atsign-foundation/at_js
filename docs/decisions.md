# Decisions

| ID | Decision | Status | Decided by | Date |
|---|---|---|---|---|
| D-1 | Review ownership and routing are declared in `.github/CODEOWNERS`, which makes Gary and Srie owners of every path and adds Chris on the manifest, CI, Node version and Dependabot paths. Trunk requires one approving review from a code owner. | Accepted | Srie Teja | 2026-11-23 |
| D-11 | The fields of `AtError` and `AtErrorFailure` are read-only. `AtErrorDetails`, which callers fill in, stays writable. | Proposed | Gary Casey, in code owner review of this PR | 2026-12-29 |

D-1 also settles the branch-protection options: `dismiss_stale_reviews` stays disabled, and `require_last_push_approval` is enabled so an approving review no longer covers a later push.
