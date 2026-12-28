# Bulk survey actions

Select up to 100 surveys in the Survey list and **pause, close, archive, delete or export** them in one go.
Each survey gets its own result, so one that fails never stops the others.

- [Overview](#overview)
- [Tools](#tools)
- [What happens when you start an action](#what-happens-when-you-start-an-action)
- [How each survey is handled](#how-each-survey-is-handled)
- [Export](#export)
- [When something goes wrong](#when-something-goes-wrong)
- [Database](#database)
- [API](#api)
- [Permissions and security](#permissions-and-security)
- [Limits](#limits)
- [Where the code is](#where-the-code-is)
- [Run and test it](#run-and-test-it)

## Overview

```mermaid
flowchart TB
  subgraph browser["Browser"]
    list["Survey list<br/>select, confirm, see the result"]
  end

  subgraph web["Next.js app (apps/web)"]
    api["Internal API<br/>survey-bulk-actions"]
    worker["Worker<br/>goes through the surveys"]
    reconcile["Reconcile job<br/>every minute"]
  end

  queue[("Valkey<br/>BullMQ queue")]
  db[("PostgreSQL<br/>actions and results")]
  auth["SpiceDB<br/>permissions"]
  storage[("S3 storage<br/>export files")]
  mail["Email (SMTP)"]

  list -->|"start, then ask every second"| api
  api -->|"save the action"| db
  api -->|"add a job"| queue
  api -->|"check access"| auth
  queue -->|"hand over the job"| worker
  worker -->|"check each survey"| auth
  worker -->|"change surveys, save results"| db
  worker -->|"export only"| storage
  worker -->|"export only"| mail
  reconcile -->|"find stuck actions"| db
  reconcile -->|"queue them again"| queue
```

The main ideas:

- **Work runs in the background.** The request only saves the action and queues a job. You can close the page.
- **PostgreSQL is the source of truth.** The queue only says "work on action X". If a job is lost, nothing is
  forgotten.
- **Existing code does the changes.** Every survey goes through the same operation as its row menu, so the rules,
  permissions and audit records are the same.

## Tools

All of these were already in the repo. This feature adds no packages.

| Tool                    | What it does here                                                           |
| ----------------------- | --------------------------------------------------------------------------- |
| Next.js, React          | The Survey list, the API routes and the export download page                |
| TanStack Query          | Starts actions, polls for progress and refreshes the list                   |
| TanStack Table          | Row selection in the list                                                   |
| Zod                     | Checks request bodies and job data                                          |
| BullMQ                  | The job queue: retries, delays and the every-minute job                     |
| Valkey                  | Stores the queue. It is an open source version of Redis                     |
| Prisma, PostgreSQL      | Stores actions and the result of each survey                                |
| SpiceDB (AuthZed)       | Decides who may read or change a survey                                     |
| archiver                | Builds the export zip as a stream                                           |
| S3 storage              | Keeps export files. RustFS plays this part locally, in Docker               |
| React Email, Nodemailer | The "export ready" and "export failed" emails. MailHog catches them locally |
| react-i18next, Lingo    | Texts and their translations                                                |
| Vitest                  | Unit and integration tests                                                  |

## What happens when you start an action

```mermaid
sequenceDiagram
  actor User
  participant List as Survey list
  participant API as Internal API
  participant DB as PostgreSQL
  participant Queue as BullMQ (Valkey)
  participant Worker

  User->>List: Select surveys, choose Archive
  List->>API: POST previews
  API-->>List: Linked creatives, retention exemptions
  User->>List: Confirm
  List->>API: POST survey-bulk-actions
  API->>DB: Save the action and one item per survey
  API->>Queue: Add a job with the action's id
  API-->>List: 202 Accepted
  Queue->>Worker: Hand over the job
  par Worker goes through the surveys
    loop Up to 5 surveys at a time
      Worker->>DB: Change the survey, save its result
    end
  and Page shows progress
    loop Every second while it runs
      List->>API: GET survey-bulk-actions
      API-->>List: Progress
    end
  end
  Worker->>DB: Mark the action as completed
  List-->>User: Show the result, refresh the list
```

- **One at a time:** a user can have one running action per workspace. A unique index in the database enforces it,
  so two tabs cannot get around it.
- **Export starts at once:** it changes nothing, so it has no confirmation.
- **The result stays** until the user dismisses it, also after a reload.

An action moves through these states:

```mermaid
stateDiagram-v2
  [*] --> queued: saved
  queued --> running: a worker picks it up
  running --> completed: every survey has a result
  queued --> failed: could not be queued, or waited 24 hours
  running --> failed: given up
  completed --> [*]
  failed --> [*]
```

`completed` means every survey was handled, not that every survey changed. Some may be skipped or failed.
An action stays `running` while it is retried or another worker takes it over.

## How each survey is handled

```mermaid
flowchart TD
  start["Next survey"] --> exists{"Does it still exist?"}
  exists -->|no| notFound["Failed: not found"]
  exists -->|yes| applies{"Does the action apply?"}
  applies -->|no| skipped["Skipped"]
  applies -->|yes| run["Run the row menu's operation<br/>as the user who started it"]
  run --> result{"Answer"}
  result -->|success| ok["Succeeded"]
  result -->|refused| failed["Failed, with a reason"]
  result -->|"server error"| retry{"Last attempt?"}
  retry -->|no| later["Try this survey again"]
  retry -->|yes| unexpected["Failed: unexpected"]
```

| Action  | Changes                         | Skips                                            |
| ------- | ------------------------------- | ------------------------------------------------ |
| Pause   | Status to `paused`              | Archived surveys, and those that can't be paused |
| Close   | Status to `completed`           | Archived surveys, and those that can't be closed |
| Archive | Moves the survey to the archive | Surveys that are archived already                |
| Delete  | Deletes survey and responses    | Nothing                                          |
| Export  | Nothing, it only reads          | Nothing                                          |

- Every action except Export also skips surveys the user can only read.
- Failure reasons: `forbidden`, `not_found`, `changed` (someone else edited it), `linked_creatives` (a creative
  still opens it, so it can't be deleted), `interrupted` and `unexpected`.

## Export

An export puts one file per survey (JSON or Excel) into one zip.

```mermaid
flowchart LR
  read["Read a survey"] --> file["Build its file"]
  file --> zip["Add it to the zip"]
  zip -->|"streamed"| s3[("S3 storage")]
  s3 --> done["Export completed"]
  done --> seen{"Result seen on the page<br/>within 30 seconds?"}
  seen -->|yes| list["Download from the list"]
  seen -->|no| email["Email with a link to<br/>/survey-exports/{id}"]
  list --> link["Signed link, valid 15 minutes"]
  email --> link
  s3 -.->|"after 24 hours"| gone["File deleted"]
```

- **Streamed:** the zip goes to storage while it is being built, so it never sits in memory as a whole.
- **Starts over after a crash:** half a zip can't be continued.
- **Private:** only the user who started the export can download it. The general `/storage` route refuses these
  files.
- **Needs storage:** without the `S3_*` settings, Export is greyed out.

> A survey deleted after an export stays in that export's file until the file is deleted, up to 24 hours later.

## When something goes wrong

A running worker writes a heartbeat to the database every 30 seconds. The reconcile job looks for actions without
one.

```mermaid
flowchart TD
  tick["Reconcile job, every minute"] --> lost{"No sign of life<br/>for 5 minutes?"}
  lost -->|no| fine["Leave it alone"]
  lost -->|"yes, still queued"| waited{"Older than 24 hours?"}
  waited -->|no| same["Queue it again<br/>same dispatch number"]
  waited -->|yes| failed["Failed: interrupted"]
  lost -->|"yes, was running"| third{"Third worker lost?"}
  third -->|no| next["Queue it again<br/>next dispatch number"]
  third -->|yes| failed
```

| Problem                      | What happens                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------- |
| A survey hits a server error | The job is tried up to 3 times, and only unfinished surveys run again            |
| The app is restarted         | The worker stops between surveys and puts its job back at the front              |
| The worker crashes           | A new worker takes over and goes on with the surveys that are left               |
| The old worker wakes up      | Its writes are ignored: each one names its dispatch number, and that is outdated |
| Someone else edits a survey  | Their change wins. The survey is reported as `changed`                           |
| The user loses access        | The surveys not handled yet fail as `forbidden` or `not_found`                   |
| The queue is down            | The action is saved as failed, and the user is asked to try again                |

The reconcile job also cleans up:

- Export files after 24 hours, and files left by failed exports
- Dismissed results after 7 days, and all others after 90 days
- Export emails whose job was lost: it sends them

## Database

```mermaid
erDiagram
  Workspace ||--o{ SurveyBulkAction : has
  User |o--o{ SurveyBulkAction : starts
  SurveyBulkAction ||--|{ SurveyBulkActionItem : contains

  SurveyBulkAction {
    string id
    enum action "pause, close, archive, delete, export"
    enum status "queued, running, completed, failed"
    int totalCount
    int dispatchCount "which worker may write"
    datetime heartbeatAt "last sign of life"
    string storageKey "exports only"
    datetime expiresAt "exports only"
    datetime dismissedAt
  }
  SurveyBulkActionItem {
    string id
    string surveyId "no foreign key"
    string surveyName "name at the start"
    enum outcome "pending, running, succeeded, skipped, failed"
    string reason
  }
```

- The diagram shows the main columns. All of them are in `packages/database/schema/surveys.prisma`.
- `surveyId` has no foreign key on purpose: the result must still name a survey that was deleted.
- Deleting a workspace deletes its actions. Deleting a user keeps them, without the user.

Migrations:

- `20261225120000_add_survey_bulk_actions`
- `20261227120000_add_survey_bulk_action_finished_at_index`

## API

All routes are internal, need a signed-in session, and start with
`/api/internal/workspaces/{workspaceId}/survey-bulk-actions`.

| Route                          | What it does                                      |
| ------------------------------ | ------------------------------------------------- |
| `POST /`                       | Starts an action. Answers `202`                   |
| `GET /`                        | The user's running action and undismissed results |
| `POST /previews`               | What the confirmation has to warn about           |
| `PATCH /{bulkActionId}`        | Marks a result as seen or dismissed               |
| `GET /{bulkActionId}/download` | A signed link to an export file                   |

Jobs, all in `packages/jobs`:

| Job                            | When                  | What it does              |
| ------------------------------ | --------------------- | ------------------------- |
| `survey-bulk-action.process`   | When an action starts | Goes through the surveys  |
| `survey-bulk-action.notify`    | 30 s after an export  | Sends the email if needed |
| `survey-bulk-action.reconcile` | Every minute          | Recovers and cleans up    |

The first two use a queue of their own, `survey-bulk-actions`, so they don't hold up other background work.

## Permissions and security

- **Checked twice:** when the action starts, and again for each survey when its turn comes.
- **Runs as the user:** the worker has no special rights.
- **Hidden surveys stay hidden:** a survey the user can't see is reported as not found, without its name.
- **Private results:** only the user who started an action can see it.
- **Audited:** every changed survey gets the same audit record as a single change. Exports and downloads are
  recorded too. Audit logs need an enterprise licence.

## Limits

| Limit                                      | Value       |
| ------------------------------------------ | ----------- |
| Surveys per action                         | 100         |
| Running actions per user and workspace     | 1           |
| Actions a user can start                   | 20 a minute |
| Surveys worked on at once, per action      | 5           |
| Actions worked on at once, per app process | 2           |
| Export size, before zipping                | 500 MB      |
| Time to build an export                    | 15 minutes  |

Most of them are in [`lib/constants.ts`](./lib/constants.ts).

## Where the code is

```text
apps/web/modules/survey/bulk-actions/
├── components/                   action bar, confirmations, progress and results
├── hooks/                        selection, polling, preview, download
└── lib/
    ├── service.ts                saves and reads actions
    ├── process-bulk-action.ts    the worker
    ├── item-runners.ts           which code runs for which action
    ├── run-*.ts                  the actions themselves
    ├── complete-export.ts        how an export starts and ends
    ├── notify-requester.ts       the export emails
    ├── reconcile-bulk-actions.ts recovery and cleanup
    └── eligibility.ts            when a survey is skipped, for the page and the worker
```

| Outside this folder                                                       | What is there             |
| ------------------------------------------------------------------------- | ------------------------- |
| `apps/web/app/api/internal/workspaces/[workspaceId]/survey-bulk-actions/` | API routes                |
| `apps/web/app/(app)/survey-exports/`                                      | Page the email links to   |
| `apps/web/modules/survey/list/`                                           | The Survey list           |
| `apps/web/lib/jobs/recurring-registrations.ts`                            | Connects jobs to handlers |
| `packages/jobs/src/`                                                      | Queue and job definitions |
| `packages/email/emails/survey/`                                           | Email templates           |
| `specs/001-bulk-survey-actions/`                                          | Spec, plan and decisions  |

**To add an action:** add it to the enum in `lib/types.ts` and in the Prisma schema with a migration, say when it
applies in `lib/eligibility.ts`, and add its runner to `lib/item-runners.ts`. TypeScript points out most of the
other places.

## Run and test it

```bash
pnpm db:up && pnpm db:migrate:dev   # start the services, update the database
pnpm go                             # start the app and its worker
```

| Setting in `.env` | Needed for                               |
| ----------------- | ---------------------------------------- |
| `REDIS_URL`       | All actions: it is where the queue lives |
| `S3_*`            | Export                                   |
| `SMTP_*`          | Export emails                            |

```bash
cd apps/web
pnpm test:integration bulk-actions/lib/   # worker, recovery and export, on a real database
```

The integration tests need some setup first: see
[handoff.md](../../../../../specs/001-bulk-survey-actions/handoff.md). Manual checks are in
[quickstart.md](../../../../../specs/001-bulk-survey-actions/quickstart.md), and known gaps in the handoff.
