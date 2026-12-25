# Feature Specification: Bulk Survey Actions

**Feature Branch**: `try-spec-kit`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "on the surveys landing list page, allow user to multi-select and give bulk features like pause survey, close survey, export, archive, delete"

## Clarifications

### Session 2026-12-25

- Q: When a user clicks "Select all" in the survey list, which surveys should be selected? → A: Only the surveys loaded on the page so far
- Q: When a user deletes several surveys at once, what should they have to do to confirm it? → A: Read a warning that lists the survey names, then type the number of surveys before Delete can be clicked
- Q: If a user closes or leaves the page while a bulk action is still running, what should happen to the surveys it hasn't reached yet? → A: Keep going in the background until every survey is done, then show the result when the user returns to the list
- Q: If a user leaves the page while a bulk export is still being prepared, what should happen to the export? → A: Warn the user before they leave, finish the export in the background, then both offer the download in the Survey list and email the user a download link
- Q: How long should a finished bulk export stay available to download before the file is deleted? → A: 24 hours
- Q: How should the page show that an action is still running, also after the user leaves and comes back? → A: A visible progress indicator on the Survey list, such as a busy button with the action and a count, that reappears when the user returns
- Q: Should the warning before leaving an export also appear for links inside the app? → A: No, only when closing or reloading the tab or going to another site
- Q: If a survey is deleted after it was exported, should it also be removed from the export file? → A: No, the file stays unchanged for its 24 hours
- Q: How long should a result that nobody dismisses be kept? → A: 90 days

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Select surveys and pause or close them together (Priority: P1)

A member with write access has several active surveys that must stop collecting responses, for example
at the end of a campaign. They tick the surveys in the Survey list, choose Pause or Close, confirm once,
and see the result for all of them.

**Why this priority**: It introduces selection, which every other action needs, and removes the most
repetitive work. It is useful on its own.

**Independent Test**: Create three active surveys, select them, choose Pause, confirm, and check that all
three read Paused and no longer accept responses.

**Acceptance Scenarios**:

1. **Given** the Survey list with surveys, **When** the user ticks two of them, **Then** a bar shows "2
   selected", the available actions and a way to clear the selection.
2. **Given** three selected Active surveys, **When** the user chooses Pause and confirms, **Then** all three
   read Paused and one message says that 3 surveys were paused.
3. **Given** two selected Active surveys and one selected Paused survey, **When** the user chooses Close
   and confirms, **Then** all three read Closed.
4. **Given** two selected Active surveys and one selected Draft, **When** the user chooses Pause, **Then**
   the confirmation says that 2 surveys will be paused and names the Draft as skipped, with the reason.
5. **Given** a selected survey that creatives open or show, **When** the user chooses Pause or Close,
   **Then** the confirmation names the affected creatives before anything changes.
6. **Given** any open confirmation, **When** the user cancels, **Then** no survey changes and the selection
   is kept.
7. **Given** a running Pause on 50 surveys, **When** the user closes the page and returns to the Survey list
   after it has finished, **Then** all 50 read Paused and the user sees the result once.
8. **Given** a running Pause on 50 surveys, **When** 12 are done, **Then** the Survey list shows a busy
   indicator that names the action and the progress, such as "Pausing 12 of 50".
9. **Given** that running Pause, **When** the user leaves, reloads or opens the Survey list in another tab
   before it has finished, **Then** the same indicator is there with the current progress, although no survey
   is selected any more.

---

### User Story 2 - Archive surveys together (Priority: P2)

A member tidies the Survey list by archiving old surveys in one step instead of opening each row menu.

**Why this priority**: It is the main way to clean up a long list, and it can be undone for 30 days.

**Independent Test**: Select several surveys that are not archived, choose Archive, confirm, and check that
they leave the default list and can each be restored.

**Acceptance Scenarios**:

1. **Given** five selected surveys that are not archived, **When** the user chooses Archive and confirms,
   **Then** all five leave the default list and one message says that 5 surveys were archived.
2. **Given** a selection that includes Active surveys, **When** the user chooses Archive, **Then** the
   confirmation says how many will stop collecting responses immediately.
3. **Given** any selection, **When** the user chooses Archive, **Then** the confirmation says that the
   surveys and their responses are permanently deleted after 30 days, and points out any survey with a data
   retention exemption that changes this.
4. **Given** archived surveys are shown and some are selected, **When** the user chooses Archive, **Then**
   those surveys are listed as skipped because they are already archived.

---

### User Story 3 - Delete surveys together (Priority: P3)

A member permanently removes several test or obsolete surveys, with a clear warning about what is lost.

**Why this priority**: It saves time, but it cannot be undone, and archiving covers most cleanup.

**Independent Test**: Select several surveys, one of them opened by a creative, choose Delete and confirm.
Check that the others and their responses are gone and that the blocked one remains with an explanation.

**Acceptance Scenarios**:

1. **Given** four selected surveys, **When** the user chooses Delete, **Then** the confirmation gives the
   number of surveys, lists their names and says that all of their responses are deleted permanently.
2. **Given** that confirmation, **When** the user has typed nothing or a number other than 4, **Then** Delete
   cannot be clicked.
3. **Given** that confirmation, **When** the user types 4 and confirms, **Then** the surveys disappear from
   the list and one message says that 4 surveys were deleted.
4. **Given** a selected survey that creatives still open or show, **When** the user confirms Delete, **Then**
   that survey is kept, the others are deleted, and the result names the survey and the creatives to delete
   first.

---

### User Story 4 - Export surveys together (Priority: P4)

A member backs up several surveys, or moves them to another workspace, with a single download.

**Why this priority**: It changes nothing and is needed less often than the other actions.

**Independent Test**: As a read-only member, select three surveys, export them as Formbricks files, and
check that one download holds three files that can each be imported.

**Acceptance Scenarios**:

1. **Given** three selected surveys, **When** the user chooses Export and a format, **Then** they get one
   download that holds one file for each survey in that format.
2. **Given** two selected surveys with the same name, **When** the user exports them, **Then** the download
   holds both files under different names.
3. **Given** a read-only member, **When** they select surveys, **Then** Export is the only action they can
   use.
4. **Given** one selected survey that cannot be exported, **When** the export finishes, **Then** the user
   gets the other files and is told which survey is missing.
5. **Given** an export that is being prepared, **When** the user tries to close or
   reload the tab or go to another site, **Then** they are warned first and can stay.
6. **Given** a user who left during an export, **When** it finishes, **Then** they get an email with a
   download link, and the Survey list offers the same download on their next visit.
7. **Given** that emailed link, **When** another member opens it, **Then** they cannot download the file.
8. **Given** an export that finished more than 24 hours ago, **When** its user opens the emailed link,
   **Then** they are told that it has expired and that they can export again.

---

### Edge Cases

- **Nothing eligible**: when no selected survey can take an action, that action is unavailable and says why.
- **Mixed permissions**: a survey the user can only read (as a Read collaborator, for example) is skipped by
  every action except Export, even when they can change the other selected surveys.
- **Changed in the meantime**: when another person has archived, deleted or changed a selected survey or the
  user's access since the list loaded, that survey is reported on its own and the rest still go through.
- **Partial failure**: when some surveys fail, successful changes stay, the message gives both counts and
  names the failed surveys with reasons, and only the failed ones stay selected so the user can retry.
- **Connection lost or page left midway**: the action carries on for the remaining surveys. When the user
  returns to the Survey list, they see its progress if it is still running, or its result if it has finished.
- **Email unavailable**: when the export email cannot be sent, the download is still offered in the Survey
  list.
- **Action interrupted**: when an action cannot carry on, every survey it did not reach is reported as
  failed, so no action stays in progress forever.
- **Access lost while the action runs**: surveys the user may no longer change are reported as failed, even
  when the user has already left the page.
- **Filters, search or sort change**: the selection is cleared, so no action reaches a survey the user can
  no longer see.
- **More surveys load while scrolling**: the selection is kept. Newly loaded surveys start unselected.
- **Selection limit reached**: further surveys cannot be ticked, and the user is told the limit.
- **Repeated clicks**: while an action runs, no second action can start on the selection.
- **Scheduled surveys**: a Scheduled survey can be closed but not paused, as in its row menu.

## Requirements _(mandatory)_

### Functional Requirements

**Selection**

- **FR-001**: Users MUST be able to select and deselect individual surveys in the Survey list without
  opening them.
- **FR-002**: Users MUST be able to select all surveys loaded in the list so far, up to the limit, and clear
  the whole selection, in one step each. "Select all" MUST NOT include matching surveys that are not loaded
  yet.
- **FR-003**: The system MUST show how many surveys are selected and which actions are available for as long
  as at least one is selected.
- **FR-004**: The system MUST limit a selection to 100 surveys, tell the user when the limit is reached, and
  refuse a larger request.
- **FR-005**: The system MUST clear the selection when the filters, search or sort change, and keep it when
  more surveys are loaded.
- **FR-006**: Selection and every bulk action MUST be usable with only a keyboard, and the number selected
  and the outcome MUST be announced to screen readers.

**Actions**

- **FR-007**: Users MUST be able to pause, close, archive, delete and export the selected surveys.
- **FR-008**: Each action MUST apply to a survey only where that survey's own row menu offers it:

  | Action  | Surveys it applies to                     |
  | ------- | ----------------------------------------- |
  | Pause   | Active or Closed, not archived            |
  | Close   | Active, Paused or Scheduled, not archived |
  | Archive | Any that is not archived                  |
  | Delete  | Any, archived included                    |
  | Export  | Any, archived included                    |

- **FR-009**: Pause, Close, Archive and Delete MUST require permission to change each survey. Export MUST
  require only permission to see it. Permission MUST be checked for each survey when the action runs, not
  only when the list is shown.
- **FR-010**: An action MUST skip selected surveys it does not apply to and still run on the others. An
  action that applies to none of them MUST be unavailable, with the reason.
- **FR-011**: A bulk action MUST have the same effects and safeguards on each survey as the same action
  taken from its row menu, including the effect on creatives, retention rules and audit records.

**Confirmation**

- **FR-012**: Pause, Close, Archive and Delete MUST ask for one confirmation for the whole selection, giving
  the number of surveys affected and naming those that will be skipped, with the reason.
- **FR-013**: The Pause, Close and Archive confirmations MUST name the creatives that open or show the
  affected surveys.
- **FR-014**: The Archive confirmation MUST say when the surveys and their responses will be permanently
  deleted, and how many Active surveys will stop collecting responses.
- **FR-015**: The Delete confirmation MUST list the surveys by name and say that the surveys and all their
  responses are deleted permanently. Delete MUST stay unavailable until the user types the number of surveys
  that will be deleted, not counting skipped ones.

**Outcome**

- **FR-016**: One survey failing MUST NOT stop the action for the others or undo their changes.
- **FR-017**: When an action finishes, the system MUST give one combined result with the number that
  succeeded, and the name of and reason for each survey that failed.
- **FR-018**: When an action finishes, the list MUST show the new state without a manual page reload.
  Surveys that succeeded MUST be deselected, and surveys that failed MUST stay selected.
- **FR-019**: The system MUST show that an action is in progress and prevent the same user from starting a
  second one in that workspace until it finishes, also after they reload or return to the page.
- **FR-022**: Once confirmed, Pause, Close, Archive and Delete MUST carry on until every selected survey is
  done, even when the user leaves or closes the page.
- **FR-023**: When the user returns to the Survey list, the system MUST show the progress of their running
  action, or the result of one that finished while they were away. The result MUST stay available until the
  user dismisses it, for up to 90 days, and only the user who started the action may see it.
- **FR-030**: While an action runs, exports included, the Survey list MUST show a busy indicator that names
  the action and how many surveys are done out of the total. It MUST update without a page reload.
- **FR-031**: The indicator MUST NOT depend on the selection: it MUST show the running action's current
  progress after the user leaves and returns, reloads, or opens the list in another tab.
- **FR-032**: When the action finishes, the indicator MUST be replaced by the result, or by the download for
  an export. While it shows, the bulk action buttons MUST be unavailable and say that an action is running.
- **FR-024**: Every action MUST end with a result. Surveys that an interrupted action did not reach MUST be
  reported as failed.

**Export**

- **FR-020**: Export MUST offer the same formats as the row menu (Formbricks file and Excel file) and
  deliver all selected surveys in one download, with one distinctly named file for each survey.
- **FR-021**: Each exported file MUST have the same content as exporting that survey from its row menu.
- **FR-025**: The system MUST warn the user when they try to close or reload the tab, or go to another site, while
  their export is being prepared, and let them stay or leave. Links inside the app do not warn, so the
  indicator MUST say that the export continues if they leave.
- **FR-026**: An export MUST be finished even when the user leaves the page. When it finishes after they
  left, the system MUST offer the download in the Survey list on their next visit and email them a link to
  it.
- **FR-027**: Only the user who started an export may download it, whether from the Survey list or the
  emailed link, and only while signed in.
- **FR-028**: When an export that the user left fails, the system MUST say so both in the Survey list and by
  email.
- **FR-029**: A finished export MUST stay available for 24 hours and then be deleted. The email and the Survey
  list MUST say when it expires. Deleting a survey MUST NOT change an export file that already contains it.

### Key Entities

- **Survey**: has a name, a status (Draft, Active, Scheduled, Paused or Closed), an archived state and a
  visibility. The user may be able to change it or only see it.
- **Selection**: the surveys a user has ticked in the current view of the list. It is temporary, belongs to
  that user only and is never saved.
- **Bulk action**: one confirmed action on a set of surveys. It has the user who started it, the workspace,
  the kind of action, its progress and whether it is running or finished. It outlives the page it was started
  from.
- **Export file**: the one download that a bulk export produces. It belongs to the user who started the
  export and is deleted 24 hours after it finishes.
- **Bulk result**: the outcome of one bulk action: which surveys succeeded, were skipped or failed, and why.
  It is kept until the user who started the action dismisses it, for up to 90 days.
- **Creative**: something on a customer's site that opens or shows a survey. It is affected when the survey
  is paused, closed or archived, and it blocks deleting the survey.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: A user can pause, close or archive 10 surveys in under 30 seconds, starting from the Survey
  list.
- **SC-002**: The number of confirmations for an action is one, whether 2 or 100 surveys are selected.
- **SC-003**: An action on 100 surveys finishes, with its result shown, in under 30 seconds.
- **SC-004**: In every tested mix of statuses and permissions, 100% of selected surveys are reported as
  succeeded, skipped or failed, and none is changed by a user who could not change it from its row menu.
- **SC-005**: In a usability check, at least 9 out of 10 users archive a chosen set of surveys correctly on
  their first attempt, without help.
- **SC-006**: In every tested case where the user leaves right after confirming, all selected surveys are
  processed and the user sees the result on their next visit to the Survey list.

## Assumptions

- "Export" means exporting the surveys themselves, as the row menu does today. Exporting responses in bulk
  is out of scope.
- Deleting directly, without archiving first, stays allowed, because the row menu allows it today.
- The limit of 100 is a starting value, high enough for normal cleanup and low enough to keep one action
  bounded.
- Resuming, reopening, restoring, duplicating, copying to another workspace and changing visibility in bulk
  are out of scope. They stay available from each survey's row menu.
- Actions work within one workspace, because the Survey list shows one workspace.
- Bulk actions are offered in the app only. Offering them to API keys or MCP clients is out of scope.
- Existing plans, roles and survey visibility rules stay as they are. Bulk actions need no new permission.
- The feature depends on the existing single-survey actions and on the existing check that finds a survey's
  creatives.
