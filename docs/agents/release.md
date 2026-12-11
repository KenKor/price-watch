# Release settings

Settings for release management (`release-manager`, `release-classifier`, `/release`, and the
`package` and `release-label` workflows). price-watch is release-managed: this file names a
`docs_repo`.

**Phase 0: shadow.** Nothing here changes how PRs merge. The labels are recorded, but they restrict
nothing yet. price-watch has never been released, and its first stable version is 1.0.0, so until 1.0.0
is generally available everything may go into the default branch (the first-stable rule).

## Settings

```yaml
product: "price-watch"
policy_doc: "none"            # no release master in this repo: the agents work from their own instructions
phase: 0                      # 0 shadow | 1 first release | 2 enforced (design section 10)
first_stable: "1.0.0"         # until this version is GA everything may go into the default branch (design section 3)
version_file: "package.json"  # its "version" field, major.minor.patch; only the release-manager changes it, in a PR
next_increment: minor         # minor | major: what the default branch builds towards after first_stable is GA
tag_format: "v{major}.{minor}.{patch}"
package_workflow: "package.yml"

docs_repo: "KenKor/price-watch"   # this repo: the help is README.md (see Deviations)
docs_checkout: "."
docs_help_path: "README.md"
docs_tag_format: "v{major}.{minor}.{patch}"
docs_version_vars: "none yet"
docs_batch: 5                 # documentation PRs per /release docs run

release_owner: "KenKor"
release_owner_deputy: "none"
roles: "the course author holds every role: product owner, solution architect, lead developer, release owner and documentation owner"
```

## Labels

Created once, at setup:

```bash
R=KenKor/price-watch
gh label create release:patch -R $R --color 0E8A16 --description "May ship in a patch of a release series"
gh label create release:minor -R $R --color FBCA04 --description "Ships in the next increment, minor or major"
gh label create release:major -R $R --color B60205 --description "Breaks the supported contract; ships only in a major"
gh label create high-risk -R $R --color D93F0B --description "Stronger review and testing"
gh label create expedite -R $R --color 5319E7 --description "Needs an expedited patch; set by a person in triage"
gh label create docs-needed -R $R --color 0075CA --description "The help must follow this change"
gh label create release -R $R --color 1D76DB --description "Release issue kept by the release-manager"
```

## Supported contract

The interfaces and behaviour we promise not to break outside a major (master 5.3). Anything not listed
may change in any increment.

- The commands, their arguments and options, their output lines and their exit codes (README, Commands)
- The watchlist file: its name (`price-watch-watchlist.json`), where it is looked for, and its format
- The shop file format (`shops/<name>.yaml`)
- The environment variables (README, Environment variables)
- The send rule: nothing is sent without `--confirm` and the human's marker file

Not in the contract: the source modules, the tests, the practice site (`sites/`), CI.

## Deviations

- **A practice repository.** It is the sandbox of a training course. The branch `release` plays the
  default branch: pull requests go into `release`, "since the last release" means merged into `release`,
  and `/release candidate` packages `release`. Read `release` wherever the agents say default branch.
  Decided by the course author.
- **The help lives in this repo.** `README.md` is the user guide, so `docs_repo` names this repo, and the
  documentation PR goes into `release` like any other PR. Decided by the course author.
