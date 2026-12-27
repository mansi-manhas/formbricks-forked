<!-- Title: feat: pause, close, archive, delete and export several surveys at once -->

No ticket: a personal practice project.

## What & why

**Was:** Each survey had to be paused, closed, archived, deleted or exported on its own.

**Now:** Select up to 100 surveys in the list, start one action, and get a result for each survey.

```text
Survey list ─ POST survey-bulk-actions ─> SurveyBulkAction ─> background job
     ▲                                                          ├─ per survey: permission → existing operation
     └──────── polls progress and results ──────────────────────┴─ export: one zip, email, link for 24 hours
```

- Permissions are checked again for each survey when its turn comes.
- A stopped worker is replaced, and goes on with the surveys that are left.

## Where to look

- [process-bulk-action.ts](https://github.com/mansi-manhas/formbricks-forked/blob/184e72e16/apps/web/modules/survey/bulk-actions/lib/process-bulk-action.ts): retry, takeover, one outcome per survey
- [reconcile-bulk-actions.ts](https://github.com/mansi-manhas/formbricks-forked/blob/184e72e16/apps/web/modules/survey/bulk-actions/lib/reconcile-bulk-actions.ts): lost and waiting actions
- [run-export.ts](https://github.com/mansi-manhas/formbricks-forked/blob/184e72e16/apps/web/modules/survey/bulk-actions/lib/run-export.ts): streaming the zip to storage

## Merge danger

- [ ] This PR contains breaking changes

Why: only adds a table, internal endpoints and a job queue.

**Door** (tick one)

- [ ] Two-way door: a revert undoes it
- [x] One-way door: a revert does not undo it

**Blast radius:** a revert does not bring back surveys deleted in bulk, and leaves the new table and stored exports. Re-check single-survey status changes and the Survey list's empty state.

**Migrations & env:** `20261225120000_add_survey_bulk_actions` and `20261227120000_add_survey_bulk_action_finished_at_index`. No new env vars. Export needs the existing `S3_*` settings.

**Performance:** at most 100 surveys per action, in the background. Slowest measured: Delete with 1,000 responses each, 20.9 s. No query-count test (see Open gaps).

## Evidence

Rerun: `cd apps/web && pnpm test:integration bulk-actions/lib/` (setup in `specs/001-bulk-survey-actions/handoff.md`)

**Coverage**

| Behaviour                     | How                 | Outcome                                            |
| ----------------------------- | ------------------- | -------------------------------------------------- |
| Pause, Close, Archive, Delete | integration, manual | 100 surveys each, under 21 s on a dev server       |
| Export                        | integration, manual | Zip downloads, email arrives, both file formats    |
| Access removed midway         | manual              | 14 succeeded, 86 refused                           |
| Worker stopped midway         | integration, manual | All 100 finish after a restart                     |
| Errors that pass              | integration         | Survey succeeds on the second attempt              |
| Every survey deleted          | manual              | Result stays until dismissed, then the empty state |
| No file storage               | unit, manual        | Export is greyed out and says why                  |

| Surface     | Before                                                                                                                                                                               | After                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Survey list | ![Survey list without a way to select surveys](https://raw.githubusercontent.com/mansi-manhas/formbricks-forked/a9e41976ccd95041d57d45cc6590019f8952b773/.pr-assets/list-before.png) | ![Three surveys selected, with the actions above the list](https://raw.githubusercontent.com/mansi-manhas/formbricks-forked/a9e41976ccd95041d57d45cc6590019f8952b773/.pr-assets/list-after.png) |

<details>
<summary>New states: confirmation, result, no file storage</summary>

![Confirmation before archiving three surveys](https://raw.githubusercontent.com/mansi-manhas/formbricks-forked/a9e41976ccd95041d57d45cc6590019f8952b773/.pr-assets/confirm-after.png)

![Result above the list after archiving three surveys](https://raw.githubusercontent.com/mansi-manhas/formbricks-forked/a9e41976ccd95041d57d45cc6590019f8952b773/.pr-assets/result-after.png)

![Export greyed out, with the tooltip File storage not set up](https://raw.githubusercontent.com/mansi-manhas/formbricks-forked/a9e41976ccd95041d57d45cc6590019f8952b773/.pr-assets/no-storage-after.png)

</details>

**Open gaps**

- Accepted exception: a deleted survey stays in an earlier bulk export file for up to 24 hours. See `plan.md`.
- Creatives and retention warnings not seen on screen: they need a licence key.
- No query-count test, and no full-repository lint run (8 GB machine).
