# Contract: Background Jobs and Email

Job names and payload schemas live in `packages/jobs`, and handlers in `apps/web`, as for attachment exports.

## Jobs

| Job                            | Queue                 | Payload                                        | When                            |
| ------------------------------ | --------------------- | ---------------------------------------------- | ------------------------------- |
| `survey-bulk-action.process`   | `survey-bulk-actions` | `bulkActionId`, `workspaceId`, `dispatchCount` | An action starts                |
| `survey-bulk-action.notify`    | `survey-bulk-actions` | `bulkActionId`, `workspaceId`                  | 30 seconds after an export ends |
| `survey-bulk-action.reconcile` | default               | none                                           | Every minute                    |

Payloads carry ids only. Handlers read everything else from the database.

### Process

1. Claims the action if it is `queued` or `running` and `dispatchCount` matches. Otherwise it stops.
2. For each unfinished item: claims it, checks eligibility, runs the row menu's operation as the requester, and
   records the outcome. A failure affects only its own item.
3. Stops taking items when the process shuts down, and hands the rest to a new dispatch.
4. For an export, writes one file per survey into the zip, uploads it and sets `expiresAt`. If no survey could
   be exported, the action is `failed` and has no file.
5. Marks the action finished.

Response to outcome:

| Operation answers          | Outcome                              |
| -------------------------- | ------------------------------------ |
| 2xx                        | `succeeded`                          |
| 403                        | `failed`, `forbidden` or `not_found` |
| 409 with creatives         | `failed`, `linked_creatives`         |
| 409 on `updatedAt`         | `failed`, `changed`                  |
| Anything else, or an error | `failed`, `unexpected`, and logged   |

### Reconcile

Every step can run twice without harm and handles a bounded batch:

1. Redispatches actions without a heartbeat for 5 minutes.
2. Fails actions that have used 3 dispatches.
3. Deletes files of expired exports, and leftover files of failed ones.
4. Sends export emails whose notify job was lost.
5. Deletes old rows.

## Audit records

Each changed or exported survey gets the record that the row menu writes, with the requester as actor. The IP
address and user agent are unknown. Refused changes are recorded as failures. Skipped surveys are not recorded.

## Email

Sent only for exports, only when `seenAt` is still empty, and at most once.

| Email         | Contains                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------- |
| Export ready  | Number of surveys, how many are missing, when it expires, link to `/survey-exports/{bulkActionId}` |
| Export failed | That it failed, and a link to the Survey list                                                      |

The page behind the link asks a signed-out user to sign in first, shows the export only to its requester, and
downloads only when the user clicks. An expired export says so and links to the Survey list.
