# Decisions

| ID | Decision | Status | Decided by | Date |
|---|---|---|---|---|
| D-1 | Review ownership and routing are declared in `.github/CODEOWNERS`, which makes Gary and Srie owners of every path and adds Chris on the manifest, CI, Node version and Dependabot paths. Trunk requires one approving review from a code owner. | Accepted | Srie Teja | 2026-11-23 |
| D-2 | README and doc comments describe the bridge's behaviour (item expiry, notify outcomes, pairing) as the bridge documents it. This package passes that behaviour through and does not re-implement it. | Proposed | Gary Casey, in code owner review of this PR | 2026-12-29 |
| D-5 | `CollectionEvent` takes no type parameter. A type pin fails the typecheck if one is added. | Accepted | Srie Teja | 2026-12-22 |
| D-6 | Tests, test harness and docs need no feature scenarios. Behaviour in `src/` still needs scenarios. | Accepted | Srie Teja | 2026-12-22 |
| D-8 | The bridge release named in `bridge.ref` is the only source of the bundle and its manifest. The repo keeps no copy of either. | Accepted | Srie Teja | 2026-12-29 |
| D-9 | `AT_CLIENT_WEB_BUNDLE` replaces the bundle for a local build and skips its checksum. | Accepted | Srie Teja | 2026-12-29 |
| D-10 | Development tools track their latest release. A tool that does not support it is removed, not pinned back. | Accepted | Srie Teja | 2026-12-24 |

D-1 also settles the branch-protection options: `dismiss_stale_reviews` stays disabled, and `require_last_push_approval` is enabled so an approving review no longer covers a later push.
