# Decisions

| ID | Decision | Status | Decided by | Date |
|---|---|---|---|---|
| D-1 | Review ownership and routing are declared in `.github/CODEOWNERS`, which names the owners for every path and for the dependency, workspace-manifest and CI-version paths. Trunk requires one approving review from a code owner. | Accepted | Srie Teja | 2026-11-23 |
| D-2 | README and doc comments describe the bridge's behaviour (item expiry, notify outcomes, pairing) as the bridge documents it. This package passes that behaviour through and does not re-implement it. | Accepted | Srie Teja | 2026-12-22 |
| D-3 | The npm package is `@atsign-foundation/at_client_web`. | Accepted | Srie Teja | 2026-12-22 |
| D-4 | The package declares no `engines` field. | Accepted | Srie Teja | 2026-12-23 |
| D-5 | `CollectionEvent` takes no type parameter. A type pin fails the typecheck if one is added. | Accepted | Srie Teja | 2026-12-22 |

D-1 also settles the branch-protection options: `dismiss_stale_reviews` stays disabled, and `require_last_push_approval` is enabled so an approving review no longer covers a later push.
