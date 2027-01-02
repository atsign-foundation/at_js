<!-- pyml disable-num-lines 4 md013,md033-->
<h1><a href="https://atsign.com#gh-light-mode-only">
   <img width=250px src="https://atsign.com/wp-content/uploads/2022/05/atsign-logo-horizontal-color2022.svg#gh-light-mode-only" alt="The Atsign Foundation"></a>
<a href="https://atsign.com#gh-dark-mode-only">
   <img width=250px src="https://atsign.com/wp-content/uploads/2023/08/atsign-logo-horizontal-reverse2022-Color.svg#gh-dark-mode-only" alt="The Atsign Foundation"></a></h1>

# Sample README

Open with intent - we welcome contributions - we want pull requests and to
hear about issues.

## Who is this for?

The README should be addressed to somebody who's never seen this before.
But also don't assume that they're a novice.

### Code user

Does this repo publish to [pub.dev](https://pub.dev) or similar?
In which case the code user just needs a pointer there - e.g. [at_client on pub.dev](https://pub.dev/packages/at_client)

### Contributor

This is the person who we want working with us here.
[CONTRIBUTING.md](CONTRIBUTING.md) is going to have the detailed guidance
on how to setup their tools, tests and how to make a pull request.

## Why, What, How?

### Why?

What is the purpose of this project?

### What?

What is needed to get the project and its dependencies installed?

### How?

How does this work? How is this used to fulfil its intended purpose?

## Checklist

### Writing

Does the writing flow, with proper grammar and correct spelling?

### Links

Are the links to external resources correct?
Are the links to other parts of the project correct
(beware stuff carried over from previous repos where the
project might have lived during earlier development)?

### Description

Has the Description field been filled out?

### Acknowledgement/Attribution

Have we correctly acknowledged the work of others (and their Trademarks etc.)
where appropriate (per the conditions of their LICENSE?

### LICENSE

Which LICENSE are we using?  
Is the LICENSE(.md) file present?  
Does it have the correct dates, legal entities etc.?

## Development

JavaScript packages live in an npm workspace (`packages/*`, `tools/*`); Node 26 LTS (see `.node-version`).

```sh
npm ci
npm run ci:prepare --workspaces --if-present   # run before test and build
npm run typecheck --workspaces --if-present
npm run lint --workspaces --if-present
npm run test --workspaces --if-present
npm run build --workspaces --if-present
npx playwright install --with-deps chromium   # once
npm run e2e --workspaces --if-present
features/check_scenarios.sh                    # prints nothing when every scenario has a test
```

`ci:prepare` downloads the bridge release pinned in `packages/at_client_web/bridge.ref` and verifies its checksums and build attestations. It needs the [GitHub CLI](https://cli.github.com) (`gh`) 2.68.0 or later, signed in with `gh auth login` or a `GH_TOKEN`.

A weekly job (`.github/workflows/node-bump.yaml`, a short shell script inline in the workflow) opens a PR that moves `.node-version` to the newest patch of the same Node major once it is at least 7 full days old (a release counts from the end of its listed UTC day); it never crosses a major.

The browser tests serve on port 4174; set `E2E_PORT` (1-65535) to override it.

Every `Scenario:` title in `features/<name>/*.feature` must appear as a quoted test title under `packages/<name>` or `tools/<name>`.

## Maintainers

[Atsign Foundation maintainers](https://github.com/orgs/atsign-foundation/teams/maintainers)  
