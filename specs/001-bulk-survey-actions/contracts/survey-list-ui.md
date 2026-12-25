# Contract: Survey List UI

Every text goes through `t()` and uses GLOSSARY.md terms. Controls come from `modules/ui/components`.

## Selection

- A checkbox column comes first in the table, for read-only members too. Clicking it never opens the survey.
- The header checkbox selects the loaded surveys, up to 100, and shows a mixed state for a partial selection.
- At 100, the remaining checkboxes are disabled and the bar states the limit.
- Changing filters, search or sort clears the selection. Loading more keeps it.

## Bulk bar

Replaces the toolbar's controls while at least one survey is selected.

- Shows the number selected, Clear selection, Pause, Close, Export, Archive and Delete.
- Export opens a menu with the two formats and has no confirmation.
- An unavailable action uses `aria-disabled` with a tooltip that gives the reason, so keyboard users reach it.
- Read-only members can use Export only.

## Confirmations

| Action       | Shows                                                                                              | Confirm button                                        |
| ------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Pause, Close | Number affected, creatives affected, skipped surveys with reasons                                  | "Pause 3 surveys"                                     |
| Archive      | The same, plus deletion after 30 days, exemptions, and how many Active surveys stop                | "Archive 3 surveys"                                   |
| Delete       | Names of all surveys to delete, that responses go too, skipped surveys, and a field for the number | "Delete 3 surveys", disabled until the number matches |

Long lists scroll inside the dialog. Cancelling keeps the selection.

## Indicator and results

Between the toolbar and the table, whether or not anything is selected.

| State          | Shows                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------- |
| Running        | Spinner, "Pausing 12 of 50" and a progress bar. Exports add that they continue if the user leaves |
| Finished       | Number that succeeded, skipped and failed surveys with reasons, Dismiss                           |
| Export ready   | The same, plus Download and the expiry time                                                       |
| Export expired | That it has expired and can be started again, Dismiss                                             |

- While an action runs, all bulk buttons are unavailable and say why.
- On finish, the list refetches, succeeded and skipped surveys are deselected, and failed ones stay selected if
  they are still listed.
- A polite live region announces the number selected, the start and the result, but not every step.
- Closing or reloading the tab during an export shows the browser's own warning. Links inside the app do not
  (see [research.md](../research.md), decision 9).
