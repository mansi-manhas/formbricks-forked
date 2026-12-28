# Data Model: Bulk Survey Actions

Two new tables and three enums, in `packages/database/schema/surveys.prisma`. No existing column changes.
Reasons for the design are in [research.md](./research.md).

## SurveyBulkAction

One confirmed action on a set of surveys.

| Field           | Type       | Rules                                                                      |
| --------------- | ---------- | -------------------------------------------------------------------------- |
| `id`            | cuid2      | Primary key                                                                |
| `createdAt`     | timestamp  |                                                                            |
| `updatedAt`     | timestamp  |                                                                            |
| `workspaceId`   | text       | Foreign key to `Workspace`, cascade on delete                              |
| `requestedById` | text?      | Foreign key to `User`, set to null on delete. Null means nobody can see it |
| `action`        | enum       | `pause`, `close`, `archive`, `delete`, `export`                            |
| `exportFormat`  | text?      | `json` or `xlsx`. Set only for `export`                                    |
| `status`        | enum       | `queued`, `running`, `completed`, `failed`                                 |
| `totalCount`    | integer    | 1 to 100, equal to the number of items                                     |
| `dispatchCount` | integer    | Part of the job id. Only the latest dispatch may write                     |
| `heartbeatAt`   | timestamp? | Refreshed every 30 seconds while a worker runs                             |
| `startedAt`     | timestamp? |                                                                            |
| `finishedAt`    | timestamp? |                                                                            |
| `errorCode`     | text?      | Short code, never a message                                                |
| `storageKey`    | text?      | Export only. Recorded before the upload, cleared after the file is deleted |
| `expiresAt`     | timestamp? | Export only: `finishedAt` plus 24 hours                                    |
| `seenAt`        | timestamp? | When a page showed the finished result                                     |
| `notifiedAt`    | timestamp? | Export only. Claimed before sending, so one email is sent at most          |
| `dismissedAt`   | timestamp? | When the user dismissed the result                                         |

**Indexes**

- Unique (`workspaceId`, `requestedById`) where `status` is `queued` or `running`. Prisma cannot declare a
  partial index, so it lives in the migration, with a comment on the model.
- (`workspaceId`, `requestedById`, `createdAt`) for the page's poll.
- (`status`, `heartbeatAt`), (`expiresAt`) and (`dismissedAt`) for the reconcile job.
- (`requestedById`), so deleting a user does not scan the table.

## SurveyBulkActionItem

One selected survey within an action.

| Field          | Type       | Rules                                                                            |
| -------------- | ---------- | -------------------------------------------------------------------------------- |
| `id`           | cuid2      | Primary key                                                                      |
| `bulkActionId` | text       | Foreign key to `SurveyBulkAction`, cascade on delete                             |
| `surveyId`     | text       | **No foreign key**: a deleted survey must stay in the result                     |
| `surveyName`   | text?      | Name when the action started. Null when the user could not see the survey        |
| `position`     | integer    | Order in the selection                                                           |
| `outcome`      | enum       | `pending`, `running`, `succeeded`, `skipped`, `failed`                           |
| `reason`       | text?      | Set for `skipped` and `failed`. See below                                        |
| `blockers`     | JSON?      | Names of up to 10 creatives that block a delete, and the total. Parsed when read |
| `finishedAt`   | timestamp? |                                                                                  |

Unique (`bulkActionId`, `surveyId`), which also serves reads by action.

## Eligibility

| Action  | Applies to                                |
| ------- | ----------------------------------------- |
| Pause   | Active or Closed, not archived            |
| Close   | Active, Paused or Scheduled, not archived |
| Archive | Any that is not archived                  |
| Delete  | Any                                       |
| Export  | Any the user can see                      |

## Reasons

| Reason             | Outcome | Meaning                                                  |
| ------------------ | ------- | -------------------------------------------------------- |
| `not_applicable`   | skipped | The survey's status does not allow the action            |
| `already_archived` | skipped | It is archived, and the action does not apply to that    |
| `read_only`        | skipped | The user could only read it when the action started      |
| `forbidden`        | failed  | The user lost the right to change it while this ran      |
| `not_found`        | failed  | It no longer exists, or the user cannot see it           |
| `changed`          | failed  | Someone changed it at the same moment                    |
| `linked_creatives` | failed  | Creatives still open or show it, so it cannot be deleted |
| `interrupted`      | failed  | The action stopped before reaching it                    |
| `unexpected`       | failed  | Anything else. Details go to the log only                |

## States

```text
Action:  queued ──► running ──► completed
            │          │  ▲
            │          │  └── new worker after a lost heartbeat (at most 3 dispatches)
            └──────────┴────► failed

Item:    pending ──► running ──► succeeded | skipped | failed
```

- `completed` means that every item has an outcome, even if some failed.
- `failed` means that the action could not carry on, or that no export file was made. Remaining items become
  `failed` with `interrupted`.
- Every write checks `status` and `dispatchCount` in its own `WHERE`, so a replaced worker changes nothing.
- An expired export stays `completed`. Its state follows from `expiresAt`.

## Limits

All in one constants module.

| Limit                                   | Value       |
| --------------------------------------- | ----------- |
| Surveys in one action                   | 100         |
| Running actions, per user and workspace | 1           |
| Surveys processed at once, per action   | 5           |
| Actions at once, per process            | 2           |
| Dispatches before giving up             | 3           |
| Redispatch without a heartbeat          | 5 minutes   |
| Export file size                        | 500 MB      |
| Export file lifetime                    | 24 hours    |
| Signed download URL lifetime            | 15 minutes  |
| Creative names in a preview             | 250         |
| Results shown                           | 10          |
| Dismissed / undismissed rows kept       | 7 / 90 days |

## Deletion

| Deleted   | Rows                                            | Export file                          |
| --------- | ----------------------------------------------- | ------------------------------------ |
| Workspace | Cascade                                         | Removed with the workspace's prefix  |
| User      | Kept without a user, then removed after 90 days | Unreachable, removed within 24 hours |
| Survey    | Item keeps the id and name                      | Unchanged until it expires           |

## Migration

- Additive: new enums and empty tables, so the previous release is unaffected.
- Guard `CREATE TYPE`, tables and constraints, and set `lock_timeout`, as `20261103120000_add_attachment_exports`
  does.
- Its timestamp must sort after the newest migration when it merges (currently `20261223100000`).
- Add both models to `apps/web/lib/authorization/resource-inventory.ts`.
