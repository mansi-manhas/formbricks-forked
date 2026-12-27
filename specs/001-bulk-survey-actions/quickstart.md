# Quickstart: Validate Bulk Survey Actions

How to prove that the feature works once it is built. Expected behavior is defined in the
[contracts](./contracts/) and the [data model](./data-model.md).

## Prerequisites

- Node.js 26, pnpm and Docker
- `REDIS_URL` set, and the worker not disabled (`BULLMQ_WORKER_ENABLED` is not `0`)
- Storage and SMTP configured for the export scenarios

## Setup

```bash
pnpm install
pnpm go            # starts the services and the app
pnpm db:seed       # sample data
```

Prepare one workspace with:

- Active, Paused, Scheduled, Closed, Draft and archived surveys, two of them with the same name
- a survey that a creative opens
- at least 100 surveys for the limit and timing checks
- a second member with write access, and one with read access only

## Automated checks

```bash
pnpm turbo run lint:code
pnpm typecheck
pnpm test
(cd apps/web && pnpm test:integration modules/survey/bulk-actions)
```

This fork already has failing tests. Compare with `before-test-failure-baseline.txt`: there must be no new ones.

## Scenarios

| #   | Do                                                                                  | Expect                                                                           | Covers                 |
| --- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------- |
| 1   | Select 3 Active surveys, Pause, confirm                                             | One confirmation, all Paused, one result, nothing selected                       | US1                    |
| 2   | Select 2 Active and 1 Draft, Pause                                                  | The dialog names the Draft as skipped                                            | FR-010, FR-012         |
| 3   | Pause 50 surveys, then reload, open a second tab, and close both                    | The same progress in both tabs. The result shows on return until dismissed       | FR-022, FR-023, FR-031 |
| 4   | While that runs, try a second action                                                | Buttons are unavailable, with the reason. A direct request answers 409           | FR-019, FR-032         |
| 5   | Archive a mix with Active surveys and one under a retention exemption               | The dialog gives the number that stop, the 30 days, and the exemption            | US2                    |
| 6   | Delete 4 surveys, one opened by a creative. Type 3, then 4                          | The button works only for 4. Three are deleted, one stays and names its creative | US3                    |
| 7   | Export 3 surveys, two with the same name, then import each file                     | One zip, three distinct names, all import                                        | US4                    |
| 8   | Export, then close the tab                                                          | The browser warns. An email arrives, and the Survey list offers the download     | FR-025, FR-026         |
| 9   | Open the emailed link as the second member                                          | The export is not shown                                                          | FR-027                 |
| 10  | Set the export's `expiresAt` in the past, open the link, wait for the reconcile job | "Expired", and the file is gone from storage                                     | FR-029                 |
| 11  | As the read-only member, select surveys                                             | Only Export is available                                                         | US4                    |
| 12  | Remove write access during a long action                                            | The remaining surveys fail as no longer allowed                                  | FR-009                 |
| 13  | Kill the worker during an action, then restart it                                   | The action finishes. No finished survey is reported as failed                    | FR-024                 |
| 14  | Select 100 surveys, try one more, and send 101 ids directly                         | The 101st cannot be ticked. The request answers 422 and names the limit          | FR-004                 |
| 15  | Repeat 1 with only the keyboard, then with a screen reader                          | Everything is reachable, and the number selected and the result are announced    | FR-006                 |
| 16  | With audit logging on, compare the records of 1 and 6 with the row menu's           | One record per changed survey, with the right user                               | FR-011                 |

Checked on 2026-12-26 and 2026-12-27 in Chromium, against the development server. All pass, with these limits:

- **5 and 6**: no licence key, so the confirmations could not show retention exemptions or creatives. The result of 6
  does name the creative.
- **7**: the Formbricks files were imported. The Excel files were opened by a test, not imported.
- **15**: checked with the keyboard, and by reading what the page announces. No screen reader was used. After
  confirming or dismissing, focus returns to the top of the page.
- **16**: audit logging needs a licence key, so only the integration tests cover it.

## Timing (SC-003)

Run each action on 100 surveys and note the time from confirming to the result. The goal is under 30 seconds.
Test Delete also with surveys that have many responses, and record the result: it is the one most likely to
miss the goal.

Measured on 2026-12-27 in the browser, on a development server with 2 cores and 8 GB of memory. A production build
should be faster. The surveys were copies of the seeded "Kitchen Sink Survey".

| Action on 100 surveys                         | From confirming to the result | Of that, the worker |
| --------------------------------------------- | ----------------------------- | ------------------- |
| Pause                                         | 14.8 s                        | 12.5 s              |
| Close                                         | 11.6 s                        | 9.9 s               |
| Export, Formbricks files                      | 8.2 s                         | 5.5 s               |
| Export, Excel files                           | 8.6 s                         | 6.5 s               |
| Archive                                       | 7.6 s                         | 4.9 s               |
| Delete, without responses                     | 18.5 s                        | 15.7 s              |
| Delete, 1,000 responses each (100,000 in all) | 20.9 s                        | 18.7 s              |

All meet the goal, so Decision 16 stands.
