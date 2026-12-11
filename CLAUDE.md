# price-watch

Watches product prices at shops, alerts when a product drops below its target price, and drafts a
price-protection claim when something bought within a shop's window gets cheaper. TypeScript on
Node; `npm test` runs vitest. Sending alerts and claims is dry-run by default. The shops are invented.

## Ticket or PRD
New work is a ticket (small, clear, one session) or a PRD that ends in tickets (big, uncertain,
open decisions). An intake goes to `docs/prds/new/`, then through `/triage` to `triaged/`.

## Agent skills

### Issue tracker

Issues live in this repository's GitHub Issues, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-label vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Agents
| Agent | Use it for |
|---|---|
| `prd-author` / `prd-reviewer` / `prd-archiver` | write, verify, close out a PRD |
| `pr-reviewer` (+ correctness, perf-memory, reuse) | the merge gate |
| `healer` / `tester` | red tests; assertion changes under authority |
| `documenter` / `marketeer` | user docs; business case, when asked |
| `release-classifier` | the release label, flags and release note of one PR or issue (`/release classify <n>`) |
| `release-manager` | the release role: `/release status`, `notes`, `docs`, `candidate` |

## Release management
Phase 0 (shadow): labels are recorded, nothing is restricted. Settings and the supported contract:
`docs/agents/release.md`. Pull requests for the release add-on go into the `release` branch.

## Docs
`docs/agents/` (rules, deviations, review checks), `docs/prds/index.md` (generated).
