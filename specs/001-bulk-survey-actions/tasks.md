---
description: "Task list for bulk survey actions"
---

# Tasks: Bulk Survey Actions

**Input**: Design documents from `specs/001-bulk-survey-actions/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Continuing without the original conversation?** Read [handoff.md](./handoff.md) first: state, setup, how to run the integration tests, and known browser test failures.

**Must not be missed before merging**: T070 (translations), T075 (migration and local test data) and T076 (states not yet seen in a browser).

**Tests**: Included, because the constitution (principle IV) and the plan's Testing section require them. Each test must be seen failing before the code that makes it pass.

**Organization**: Tasks are grouped by user story. Each story can be delivered and checked on its own, after Phase 2 and the shared list UI in US1.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[Story]**: the user story it belongs to
- **Bulk module** means `apps/web/modules/survey/bulk-actions/`
- **Bulk routes** means `apps/web/app/api/internal/workspaces/[workspaceId]/survey-bulk-actions/`
- "Decision N" refers to [research.md](./research.md). A field written as `Entity.field` is defined in [data-model.md](./data-model.md)

---

## Phase 1: Setup

- [x] T001 Start the app with `pnpm go`, run `pnpm test`, and compare failures with `before-test-failure-baseline.txt`, so later failures can be told apart
- [x] T002 [P] Load the `pr` skill and take the "before" screenshots of the Survey list that `.agents/skills/pr/SCREENSHOTS.md` asks for, before any UI file changes
- [x] T003 [P] Create the Bulk module's `lib/constants.ts` with every value from the Limits table in data-model.md, and `lib/types.ts` with the action, status, outcome and reason types

---

## Phase 2: Foundational (blocks all user stories)

### Database

- [x] T004 Add the two models and three enums to `packages/database/schema/surveys.prisma`, with back-relations on `Workspace` and `User`. Follow data-model.md for `SurveyBulkAction.id`, `SurveyBulkAction.workspaceId`, `SurveyBulkAction.requestedById`, `SurveyBulkAction.action`, `SurveyBulkAction.exportFormat`, `SurveyBulkAction.status`, `SurveyBulkAction.totalCount`, `SurveyBulkAction.dispatchCount`, `SurveyBulkAction.errorCode`, `SurveyBulkActionItem.id`, `SurveyBulkActionItem.bulkActionId`, `SurveyBulkActionItem.surveyId`, `SurveyBulkActionItem.surveyName`, `SurveyBulkActionItem.position`, `SurveyBulkActionItem.outcome`, `SurveyBulkActionItem.reason` and `SurveyBulkActionItem.blockers`, and add the remaining fields and indexes listed there
- [x] T005 Write the guarded, additive migration in `packages/database/migration/<timestamp>_add_survey_bulk_actions/migration.sql`, including the partial unique index, modelled on `20261103120000_add_attachment_exports`. Its timestamp must sort after the newest migration. Then run `pnpm db:migrate:dev` and `pnpm generate` (depends on T004)
- [x] T006 Add both models to `apps/web/lib/authorization/resource-inventory.ts` (depends on T004)

### Queue

- [x] T007 [P] Write failing tests in `packages/jobs/src/queue.test.ts` and `packages/jobs/src/runtime.test.ts` for the new queue, its concurrency of 2, the job ids and the 30-second notify delay
- [x] T008 Add the `survey-bulk-actions` queue and the process, notify and reconcile jobs from contracts/background-jobs.md in `packages/jobs/src/` (`constants.ts`, `types.ts`, `definitions.ts`, `queue.ts`, `recurring.ts`, `runtime.ts`, `index.ts`, `processors/survey-bulk-action.ts`) (depends on T007)

### Audit records outside a request (Decision 3)

- [x] T009 Write failing tests in `apps/web/app/api/v3/lib/audit.test.ts`: outside a request an entry is recorded, and an entry marked with `skipV3AuditLog` is not
- [x] T010 Add the request-free path, using `queueAuditEventWithoutRequest`, to `apps/web/app/api/v3/lib/audit.ts` (depends on T009)
- [x] T011 Let the patch, archive and delete operations in `apps/web/app/api/v3/surveys/lib/operations.ts` take an optional audit sink, and use it for the creatives that `deleteV3Survey` unlinks. Requests keep today's behavior. Cover it in `operations.read-delete.test.ts` in the same folder (depends on T010)

### Rules and stored state

- [x] T012 [P] Write failing unit tests in the Bulk module's `lib/eligibility.test.ts` for every action against every status, archived, read-only and Scheduled surveys (FR-008)
- [x] T013 Implement `lib/eligibility.ts` in the Bulk module, on top of `getSurveyStatusActions`, usable by both page and worker (depends on T003, T012)
- [x] T014 Write failing integration tests in the Bulk module's `lib/service.integration.test.ts`: two simultaneous starts give one action, another user's action is not found, hidden and foreign ids store no name, counts and issues are right, at most 10 results are returned, and seen and dismissed are repeatable (depends on T005)
- [x] T015 Implement `lib/service.ts` in the Bulk module: create with items, list, get, mark seen, dismiss and dispatch, always scoped to workspace and requester. Follow data-model.md for `SurveyBulkAction.seenAt`, `SurveyBulkAction.dismissedAt` and `SurveyBulkActionItem.surveyName` (depends on T003, T008, T014)

### Worker

- [x] T016 Write failing integration tests in the Bulk module's `lib/process-bulk-action.integration.test.ts`, using a test-only item runner: one failure leaves the others alone, a replaced worker writes nothing, a resumed action skips finished surveys, and a shutdown hands over the rest (depends on T015)
- [x] T017 Implement `lib/process-bulk-action.ts` in the Bulk module: claim, heartbeat, 5 surveys at a time, outcomes per item, and finish. Take one item runner per action from a registry in `lib/item-runners.ts`. Follow data-model.md for `SurveyBulkAction.heartbeatAt`, `SurveyBulkAction.dispatchCount`, `SurveyBulkAction.startedAt`, `SurveyBulkAction.finishedAt` and `SurveyBulkActionItem.finishedAt` (depends on T013, T016)
- [x] T018 Write failing integration tests in the Bulk module's `lib/reconcile-bulk-actions.integration.test.ts`: redispatch after a lost heartbeat, `interrupted` after 3 dispatches, and deletion of rows after 7 and 90 days (depends on T015)
- [x] T019 Implement `lib/reconcile-bulk-actions.ts` in the Bulk module (depends on T018)
- [x] T020 Register the process and reconcile handlers in `apps/web/lib/jobs/recurring-registrations.ts` (depends on T017, T019)

### Shared routes

- [x] T021 Write failing route tests in the Bulk routes' `route.test.ts` and `[bulkActionId]/route.test.ts` for each status in contracts/http-api.md: 100 and 101 ids, repeated ids, unknown keys, no access, no worker, and another user's action
- [x] T022 Implement start and list in the Bulk routes' `route.ts`, with a rate limit in `apps/web/modules/core/rate-limit/rate-limit-configs.ts`. Refuse any action that has no item runner yet (depends on T015, T021)
- [x] T023 Implement seen and dismissed in the Bulk routes' `[bulkActionId]/route.ts` (depends on T015, T021)
- [x] T024 Add the routes to `apps/web/app/api/INTERNAL_ROUTES.md` and pass `scripts/api-boundary/api-boundary.test.ts` (depends on T022, T023)

**Checkpoint**: an action can be stored, worked through, resumed and read back. No user can see it yet.

---

## Phase 3: User Story 1 - Select surveys and pause or close them together (P1) 🎯 MVP

**Goal**: Users select surveys, pause or close them with one confirmation, and see progress and the result, even after leaving.

**Independent Test**: Select three Active surveys, Pause, confirm, reload while it runs. All three read Paused, no longer accept responses, and the result shows until dismissed.

### Tests for User Story 1

- [x] T025 [P] [US1] Write failing integration tests in the Bulk module's `lib/run-status-change.integration.test.ts`: status changed, permission lost midway gives `forbidden`, a simultaneous edit gives `changed`, a survey already in the target state counts as done on resume, and each change leaves one audit record with the right user
- [x] T026 [P] [US1] Write failing tests in the Bulk routes' `previews/route.test.ts`: creatives and exemptions per survey, hidden surveys left out, no creatives without Creatives access, and the 100-survey limit
- [x] T027 [P] [US1] Write failing unit tests in the Bulk module's `lib/selection.test.ts` (limit, clearing on filter, search or sort, kept when more load, failed surveys stay selected) and `lib/result-summary.test.ts` (progress and result text data)

### Implementation for User Story 1

- [x] T028 [US1] Implement the Pause and Close runner in the Bulk module's `lib/run-status-change.ts` through `patchV3SurveyResponse`, sending the `updatedAt` just read, and register it in `lib/item-runners.ts` (depends on T011, T017, T025)
- [x] T029 [US1] Implement the batched preview in the Bulk module's `lib/preview.ts` and the Bulk routes' `previews/route.ts`, with one query for creatives and one for retention exemptions. Add it to `apps/web/app/api/INTERNAL_ROUTES.md` (depends on T026)
- [x] T030 [P] [US1] Implement `lib/selection.ts` and `lib/result-summary.ts` in the Bulk module (depends on T027)
- [x] T031 [P] [US1] Add the client calls in the Bulk module's `lib/api-client.ts`, on `modules/api/lib/internal-api-client.ts`, and query keys in `lib/query.ts`
- [x] T032 [US1] Add `hooks/use-bulk-actions.ts` (polls every second only while an action runs, refreshes the survey list on finish, reports seen) and `hooks/use-start-bulk-action.ts` in the Bulk module (depends on T031)
- [x] T033 [P] [US1] Extend `apps/web/modules/ui/components/data-table/components/selection-column.tsx` with translated labels, a mixed state and disabled rows, keeping the other tables unchanged
- [x] T034 [P] [US1] Add the US1 texts to `apps/web/locales/en-US.json`, using GLOSSARY.md terms
- [x] T035 [US1] Build `components/bulk-action-bar.tsx` in the Bulk module: number selected, Clear, Pause and Close, with reasons on unavailable actions (depends on T013, T030, T034)
- [x] T036 [US1] Build `components/confirm-status-change-dialog.tsx` in the Bulk module: number affected, creatives and skipped surveys. A failed preview is stated and does not block (depends on T029, T034)
- [x] T037 [US1] Build `components/bulk-action-status.tsx` in the Bulk module: running indicator, result, Dismiss, and a live region that announces the start and result (depends on T030, T032, T034)
- [x] T038 [US1] Add selection to `apps/web/modules/survey/list/components/surveys-table.tsx`, and place the bar (`selectionContent`) and the indicator in `survey-list.tsx` in the same folder. A checkbox click must not open the survey (depends on T033, T035, T036, T037)
- [x] T039 [US1] Extend `apps/web/playwright/survey-archive.spec.ts` with one journey: select, Pause, reload, see the result, dismiss (depends on T038)

**Checkpoint**: US1 can ship alone. Check scenarios 1 to 4 and 12 to 15 in quickstart.md.

---

## Phase 4: User Story 2 - Archive surveys together (P2)

**Goal**: Users archive several surveys in one step, and know what stops and when data is deleted.

**Independent Test**: Archive several surveys, one Active. The dialog says one will stop, all leave the default list, and each can be restored.

- [x] T040 [P] [US2] Write failing integration tests in the Bulk module's `lib/run-archive.integration.test.ts`: Active surveys are paused, an archived survey is `already_archived`, and only real changes leave an audit record
- [x] T041 [US2] Implement `lib/run-archive.ts` in the Bulk module through `archiveV3Survey` and register it in `lib/item-runners.ts` (depends on T040)
- [x] T042 [P] [US2] Add the Archive texts to `apps/web/locales/en-US.json`
- [x] T043 [US2] Build `components/confirm-archive-dialog.tsx` in the Bulk module: Active surveys that stop, deletion after 30 days, exemptions with dates, creatives and skipped surveys (depends on T029, T042)
- [x] T044 [US2] Add Archive to `components/bulk-action-bar.tsx` in the Bulk module (depends on T041, T043)

**Checkpoint**: check scenario 5 in quickstart.md.

---

## Phase 5: User Story 3 - Delete surveys together (P3)

**Goal**: Users permanently delete several surveys after typing the number, and creatives still protect their survey.

**Independent Test**: Delete four surveys, one opened by a creative. Three disappear with their responses, and the fourth stays and names its creative.

- [x] T045 [P] [US3] Write failing integration tests in the Bulk module's `lib/run-delete.integration.test.ts`: responses and stored files are removed, a linked creative gives `linked_creatives` with its name, unlinked archived creatives are audited, the result still names deleted surveys, and a survey gone on resume counts as done
- [x] T046 [US3] Implement `lib/run-delete.ts` in the Bulk module through `deleteV3Survey` and register it in `lib/item-runners.ts`. Write and parse `SurveyBulkActionItem.blockers` as data-model.md defines (depends on T011, T045)
- [x] T047 [P] [US3] Write failing unit tests in the Bulk module's `lib/delete-confirmation.test.ts`: only the exact number of surveys to be deleted unlocks Delete, skipped ones not counted
- [x] T048 [US3] Implement `lib/delete-confirmation.ts` in the Bulk module (depends on T047)
- [x] T049 [P] [US3] Add the Delete texts to `apps/web/locales/en-US.json`
- [x] T050 [US3] Build `components/confirm-delete-dialog.tsx` in the Bulk module: scrolling list of names, warning about responses, skipped surveys and the number field (depends on T048, T049)
- [x] T051 [US3] Add Delete to `components/bulk-action-bar.tsx`, and show blocking creatives in `components/bulk-action-status.tsx`, both in the Bulk module (depends on T046, T050)

**Checkpoint**: check scenario 6 in quickstart.md.

---

## Phase 6: User Story 4 - Export surveys together (P4)

**Goal**: Users get one download with a file for each survey, from the list or by email, for 24 hours.

**Independent Test**: As a read-only member, export three surveys, two with the same name. One zip holds three files that all import.

### Tests for User Story 4

- [x] T052 [P] [US4] Write failing unit tests in the Bulk module's `lib/export-file-names.test.ts` (same names, unsafe names) and `lib/storage-key.test.ts` (path recognized, URL-encoded forms included)
- [x] T053 [P] [US4] Add a failing test to `apps/web/app/storage/[workspaceId]/[accessType]/[...filePath]/route.test.ts`: the export path answers 404
- [x] T054 [P] [US4] Write failing integration tests in the Bulk module's `lib/run-export.integration.test.ts`: same content as the single export, one failing survey leaves the others, no exportable survey fails the action, the size limit, and one `exported` audit record per survey
- [x] T055 [P] [US4] Write failing tests in the Bulk routes' `[bulkActionId]/download/route.test.ts`: another member, not ready, expired, missing file, and lost workspace access
- [x] T056 [P] [US4] Write failing tests in the Bulk module's `lib/notify-requester.test.ts`: no email when seen, one email when run twice, failure email, and no SMTP

### Implementation for User Story 4

- [x] T057 [US4] Move the file builder from `apps/web/app/api/internal/surveys/[surveyId]/export/lib/operations.ts` to `apps/web/modules/survey/export/lib/build-export-file.ts`, with the single export using it and its tests still passing
- [x] T058 [US4] Implement `lib/storage-key.ts` and `lib/export-file-names.ts` in the Bulk module, and refuse the path in `apps/web/app/storage/[workspaceId]/[accessType]/[...filePath]/route.ts` (depends on T052, T053)
- [x] T059 [US4] Implement `lib/run-export.ts` in the Bulk module: stream the zip to storage and finish the action. Follow data-model.md for `SurveyBulkAction.storageKey` and `SurveyBulkAction.expiresAt`. Queue the notify job and register the runner (depends on T054, T057, T058)
- [x] T060 [US4] Extend the Bulk routes' `route.ts` for exports: require `SurveyBulkAction.exportFormat` as data-model.md defines, and answer `bulk_action_unavailable` without storage. Cover both in `route.test.ts` (depends on T059)
- [x] T061 [US4] Implement the audited signed download in the Bulk routes' `[bulkActionId]/download/route.ts`, and add it to `apps/web/app/api/INTERNAL_ROUTES.md` (depends on T055, T058)
- [x] T062 [P] [US4] Add `survey-bulk-export-ready-email.tsx` and `survey-bulk-export-failed-email.tsx` to `packages/email/emails/survey/`, and wire them in `packages/email/src/` (`index.ts`, `lib/render.ts`, `lib/example-data.ts`, `lib/render.test.ts`)
- [x] T063 [US4] Implement `lib/notify-requester.ts` in the Bulk module, claiming `SurveyBulkAction.notifiedAt` (data-model.md) before sending. Add the senders to `apps/web/modules/email/index.tsx`, mock them in `apps/web/integration/setup.ts`, and register the handler in `apps/web/lib/jobs/recurring-registrations.ts` (depends on T056, T062)
- [x] T064 [US4] Extend the Bulk module's `lib/reconcile-bulk-actions.ts` and its integration test: delete expired and leftover files, and send lost emails (depends on T059, T063)
- [X] T065 [P] [US4] Add the Export, download page and email texts to `apps/web/locales/en-US.json`
- [X] T066 [US4] Build the emailed page in `apps/web/app/(app)/survey-exports/[bulkActionId]/page.tsx`, following `attachment-exports`: sign-in redirect, requester only, download on click, expired state (depends on T061, T065)
- [X] T067 [US4] Add the Export menu to `components/bulk-action-bar.tsx`, and Download, expiry and "continues if you leave" to `components/bulk-action-status.tsx`, both in the Bulk module. Use `useBeforeUnloadPrompt` while an export runs (depends on T060, T061, T065)

**Checkpoint**: check scenarios 7 to 11 in quickstart.md.

---

## Phase 7: Polish and release checks

- [X] T068 [P] Write integration tests in the Bulk module's `lib/cleanup.integration.test.ts`: deleting a workspace removes rows and export files, and deleting a user leaves the export unreachable until it expires
- [X] T069 [P] Describe bulk actions in `docs/surveys/manage-surveys.mdx`
- [ ] T070 **Before merge**: run `pnpm i18n` and commit the generated files in `apps/web/locales/`, `apps/web/i18n.lock` and `packages/surveys/i18n.lock`. It has not run, because `LINGO_API_KEY` is missing here. Until it has, the new texts are English only and the `Translation Validation` check fails. If there is still no key, say so in the PR
- [X] T071 Measure each action on 100 surveys as quickstart.md describes, Delete also with many responses, and record the times in `specs/001-bulk-survey-actions/quickstart.md`. Reopen Decision 16 if one takes over 30 seconds
- [X] T072 Run all 16 scenarios in `specs/001-bulk-survey-actions/quickstart.md`, including keyboard, screen reader and audit record checks
- [ ] T073 Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:integration` in `apps/web`, and compare with `before-test-failure-baseline.txt`
- [ ] T074 Review the branch with the `code-review` skill against `CODING_STANDARDS.md`, then prepare the PR with the `pr` skill, naming the accepted 24-hour export exception from plan.md
- [ ] T075 **Before merge**: apply `packages/database/migration/20261225120000_add_survey_bulk_actions/` with `pnpm db:migrate:dev` in every environment that does not have it. The original local database has it already. That database also holds leftover users, workspaces and surveys from the Playwright runs: delete them, or reset it
- [X] T076 Check in a browser what has not been seen there: bulk Close and Archive from start to finish, and, with a licence key, the creatives and retention exemption warnings in the confirmations. Done, except for the two warnings: Mansi decided to leave out the licence key

---

## Dependencies & Execution Order

```text
Phase 1 ──► Phase 2 ──► US1 (P1) ──┬──► US2 (P2)
                                   ├──► US3 (P3)
                                   └──► US4 (P4) ──► Phase 7
```

- **Phase 2** blocks everything. Database, queue, audit and eligibility work can run side by side, then service, worker and routes follow in order.
- **US1** also builds the selection, bar and status area that the others extend, so it comes first.
- **US2, US3 and US4** do not depend on each other. They all edit `item-runners.ts`, `bulk-action-bar.tsx` and `en-US.json`, so merge those edits one at a time.
- **T011** must be done before any runner. Otherwise audit records are lost without any visible failure.

## Parallel Examples

```text
Phase 2:  T007 (queue tests) | T009 (audit tests) | T012 (eligibility tests) | T004 (schema)
US1:      T025 | T026 | T027      then  T030 | T031 | T033 | T034
US2:      T040 | T042
US3:      T045 | T047 | T049
US4:      T052 | T053 | T054 | T055 | T056      then  T057 | T062 | T065
Phase 7:  T068 | T069
```

## Implementation Strategy

1. **MVP**: Phases 1 to 3. Stop, check US1 with quickstart.md, and ship it if it holds.
2. Add Archive, Delete and Export one at a time, checking each at its checkpoint. An action that is not built yet is not shown and its request is refused.
3. Do Phase 7 before the final PR. If US1 ships alone, run T070 to T074 for it too.

Commit after each task or small group, following `docs/agents/pull-requests.md`.
