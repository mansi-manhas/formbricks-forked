/** Delete is unlocked by typing how many surveys it deletes; surveys it would skip don't count. */
export const isDeleteConfirmed = (typed: string, surveyCount: number): boolean =>
  surveyCount > 0 && typed.trim() === String(surveyCount);
