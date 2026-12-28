# Implementation Plan: Bulk Survey Actions

**Branch**: `try-spec-kit` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-bulk-survey-actions/spec.md`

## Summary

Users select surveys in the Survey list and pause, close, archive, delete or export them together. The server
stores each confirmed action with one row per survey, and a background worker carries it out. For every survey
the worker runs the same operation as the row menu, as the user who started it, so permissions, safeguards and
audit records stay the same. The page polls the stored action, which is why progress and results survive
leaving, reloading and other tabs. Exports become one zip in object storage, kept for 24 hours.

The closest existing feature is the attachment export (`apps/web/modules/storage/attachment-export/`). This
plan follows its structure.

## Technical Context

**Language/Version**: TypeScript 5.9, Node.js 26

**Primary Dependencies**: Next.js 16.4, React 19.2, TanStack Query 5 and Table 8, Prisma, BullMQ 5
(`@formbricks/jobs`), archiver 8, `@formbricks/storage`, `@formbricks/email`. No new dependency.

**Storage**: PostgreSQL (two new tables), S3-compatible storage for export files, Redis for the queue

**Testing**: Vitest (unit, and integration against real Postgres), Playwright

**Target Platform**: Formbricks Cloud and self-hosted, including installations without storage or email

**Project Type**: Web application in a pnpm/turbo monorepo

**Performance Goals**: 100 surveys done, with the result shown, in under 30 seconds (SC-003). Not measured yet:
[research.md](./research.md), decision 16

**Constraints**: Must continue after the page closes. Must not delay response pipelines or webhooks. Must be
safe during a rolling upgrade.

**Scale/Scope**: 100 surveys per action, one running action per user and workspace. One screen, one emailed
download page, 5 internal routes, 3 jobs, 2 emails.

No NEEDS CLARIFICATION items remain.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principle                               | Before research | After design            | How the design meets it                                                                                                     |
| --------------------------------------- | --------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| I. Build on Existing Patterns           | Pass            | Pass                    | Follows the attachment export, and reuses the table toolbar, selection column and dialogs                                   |
| II. API Boundaries                      | Pass            | Pass                    | Internal, session-only routes. No server actions. `INTERNAL_ROUTES.md` is updated                                           |
| III. Security and Tenant Isolation      | Pass            | **Pass, one exception** | Permission checked per survey at run time, lookups scoped to workspace and requester, named limits. See Complexity Tracking |
| IV. Tests at the Right Level            | Pass            | Pass                    | See Testing below                                                                                                           |
| V. Performance Is Reviewed in the Diff  | Pass            | Pass                    | Batched preview queries, bounded reads and parallelism, own queue                                                           |
| VI. Shared Language and Translated Text | Pass            | Pass                    | GLOSSARY.md terms, `en-US.json` only, then `pnpm i18n`                                                                      |

Additional Constraints that apply: migrations and rolling upgrades, workspace packages (`packages/jobs`,
`packages/database`, `packages/email`), and Next.js documentation. No environment variable is added.

## Design Points to Get Right

1. **Audit records are lost silently** if the worker uses today's v3 audit helper, because it depends on a
   request. The helper must change first, with an integration test that reads the record (decision 3).
2. **Deleted surveys must stay in the result**, so items have no foreign key to `Survey` (decision 4).
3. **A restarted worker must not report finished work as failed** (decision 6).
4. **`/storage` must refuse the export path**, or any member with read access could fetch another user's file
   (decision 10).
5. **Hidden surveys must not leak**: an id that the user cannot see gets `not_found` and no name (decision 13).

## Testing

| What                                                                                                    | Level                                                      |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Eligibility, reasons, selection limit, distinct file names, result text                                 | Unit                                                       |
| Route authorization, limits at 100 and 101, unknown keys, another user's action, `/storage` refusal     | Unit on the routes                                         |
| One running action under two simultaneous starts, progress, resume after a crash, stale actions, expiry | Integration                                                |
| Permission lost midway, audit records, blocked deletes, cleanup on workspace and user deletion          | Integration                                                |
| Select, pause, reload while running, see the result                                                     | One Playwright journey, extending `survey-archive.spec.ts` |
| Dialog layout, keyboard use, screen reader output, leave warning                                        | Manual, listed in [quickstart.md](./quickstart.md)         |

Every new test must be seen failing first.

## Project Structure

### Documentation (this feature)

```text
specs/001-bulk-survey-actions/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-api.md
│   ├── background-jobs.md
│   └── survey-list-ui.md
├── checklists/requirements.md
└── tasks.md                    # Created later by /speckit-tasks
```

### Source Code (repository root)

```text
packages/
├── database/
│   ├── schema/surveys.prisma                          # CHANGE: two models, three enums
│   └── migration/<timestamp>_add_survey_bulk_actions/ # NEW
├── jobs/src/                                          # CHANGE: queue, jobs, schemas, concurrency
└── email/                                             # NEW: ready and failed emails

apps/web/
├── modules/survey/bulk-actions/                       # NEW
│   ├── components/                                    # bar, dialogs, indicator, results
│   ├── hooks/
│   └── lib/                                           # constants, eligibility, service, jobs, storage key
├── modules/survey/list/components/                    # CHANGE: selection, bar and indicator placement
├── modules/survey/export/lib/                         # CHANGE: file builder moved here
├── modules/ui/components/data-table/components/
│   └── selection-column.tsx                           # CHANGE: labels and limit
├── modules/email/index.tsx                            # CHANGE: send the two emails
├── app/api/internal/workspaces/[workspaceId]/
│   └── survey-bulk-actions/                           # NEW: routes
├── app/api/internal/surveys/[surveyId]/export/        # CHANGE: use the shared builder
├── app/api/INTERNAL_ROUTES.md                        # CHANGE: list the new routes
├── app/api/v3/lib/audit.ts                            # CHANGE: work outside a request
├── app/api/v3/surveys/lib/operations.ts               # CHANGE: accept an audit sink
├── app/storage/[workspaceId]/[accessType]/[...filePath]/route.ts # CHANGE: refuse export path
├── app/(app)/survey-exports/[bulkActionId]/           # NEW: emailed download page
├── lib/jobs/recurring-registrations.ts                # CHANGE: register handlers
├── lib/authorization/resource-inventory.ts            # CHANGE: list both models
├── locales/en-US.json                                 # CHANGE, others generated
└── playwright/survey-archive.spec.ts                  # CHANGE: bulk journey
```

**Structure Decision**: One new feature module, `apps/web/modules/survey/bulk-actions/`, holds the logic. Routes
and job registrations stay thin.

## Delivery Order

1. **Foundation**: tables, queue, audit helper, service, worker and reconcile job.
2. **P1**: selection, bar, indicator, results, Pause and Close. Usable on its own.
3. **P2 and P3**: Archive, then Delete.
4. **P4**: Export with its file, download page and emails.

## Complexity Tracking

| Violation                                                                                                                        | Why Needed                                                                                                            | Simpler Alternative Rejected Because                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Deleting a survey leaves it in a bulk export file for up to 24 hours, although deletion normally removes a survey's stored files | One file holds up to 100 surveys. It contains survey content, never responses, and only its requester can download it | Removing the whole file would destroy the export of the other surveys, for example when a user exports a backup and then deletes the originals |
