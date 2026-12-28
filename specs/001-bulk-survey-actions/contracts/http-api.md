# Contract: HTTP API

Internal, session-only routes under `/api/internal`, built with `withV3ApiWrapper`. No OpenAPI entry. Unknown
keys and parameters answer 400. Fields and reasons are defined in [data-model.md](../data-model.md).

Every route requires read access to the workspace. An action is always looked up by its id, workspace **and**
requester, so another user's action answers 404.

Base path: `/api/internal/workspaces/{workspaceId}/survey-bulk-actions`

## POST `/previews`

What the confirmation needs. Changes nothing. It is a POST because it carries up to 100 ids.

Request: `{ "surveyIds": ["…"] }`

200:

```json
{
  "data": {
    "surveys": [
      {
        "creativeCount": 1,
        "creatives": [{ "id": "…", "name": "Homepage banner" }],
        "retentionExemptUntil": "2027-03-01T00:00:00.000Z",
        "surveyId": "…"
      }
    ]
  }
}
```

Surveys the user cannot see are left out. Without Creatives access, `creatives` is empty.

## POST `/`

Starts an action.

Request:

```json
{ "action": "export", "format": "xlsx", "surveyIds": ["…"] }
```

`format` is required for `export` and refused otherwise. Ids must be unique.

| Status | Code                      | When                                                     |
| ------ | ------------------------- | -------------------------------------------------------- |
| 202    |                           | Started. Returns the action                              |
| 400    |                           | Unknown key, malformed id or unknown action              |
| 403    |                           | No access to the workspace                               |
| 409    | `bulk_action_running`     | This user already has a running action here              |
| 409    | `bulk_action_unavailable` | No worker, or no storage for an export                   |
| 422    |                           | No ids, more than 100 (names the limit), or repeated ids |
| 429    |                           | Rate limit                                               |
| 503    |                           | The job could not be queued. The action is marked failed |

A user with read access to the workspace may start any action, because permission is decided per survey.

## GET `/`

The user's running action and undismissed results, newest first, at most 10.

```json
{
  "data": [
    {
      "action": "pause",
      "createdAt": "2026-12-25T10:00:00.000Z",
      "doneCount": 12,
      "download": null,
      "finishedAt": null,
      "format": null,
      "id": "…",
      "issues": [],
      "status": "running",
      "succeededCount": 12,
      "totalCount": 50
    }
  ]
}
```

- `doneCount` counts items that have an outcome.
- `issues` is filled once the action has finished: `{ surveyId, surveyName, outcome, reason, blockers }` for
  each skipped or failed survey.
- `download` is set for a finished export: `{ "expiresAt": "…", "expired": false }`.

## PATCH `/{bulkActionId}`

Request: `{ "seen": true }` or `{ "dismissed": true }`. Answers 200, also when repeated, and 409
(`bulk_action_running`) while the action runs.

## GET `/{bulkActionId}/download`

200: `{ "data": { "url": "https://…" } }`, a signed URL valid for 15 minutes. Audited as `exported`.

| Status | Code                    | When                                  |
| ------ | ----------------------- | ------------------------------------- |
| 404    |                         | Not this user's export                |
| 409    | `bulk_export_not_ready` | Still running, or it failed           |
| 410    | `bulk_export_expired`   | Past `expiresAt`, or the file is gone |

## Closed path

`GET /storage/{workspaceId}/private/bulk-exports/…` answers 404 for everyone, URL-encoded forms included.
