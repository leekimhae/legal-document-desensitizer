// The synthetic case the decision trail is measured on (T06.3).
//
// It reuses T06.2's cleared case on purpose.  That case is the one where the
// engine placed every occurrence, so **all four acts are reachable on it** -
// `confirm` has a token to accept, `edit` has a token to replace, `keep` has a
// value to leave alone.  A case with an unplaced row could only keep or rename
// that row, and the point of this fixture is to exercise the whole vocabulary.
//
// The documents are frozen into `decision-documents.json` beside this file
// rather than imported from `preview-case.mjs`: the Python engine cannot read a
// JavaScript module, and the two boards must be measured on the *same* case.
// A test holds the JSON to the `.mjs` export word for word, so the copy cannot
// drift away from the case it was taken from.
//
// The acts are a function of the case rather than a list of row ids.  Walking
// the listing in its own order and giving each entity one act means the script
// says "the first entity is confirmed, the second is kept, the third is renamed,
// the fourth is confirmed and then partly withdrawn" - which is a statement
// about the case that two languages can carry out independently and compare.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { previewClearedCaseId } from './preview-case.mjs';

const read = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8'));

export const decisionSalt = 'synthetic-case-salt-0001';
export const decisionActor = '刘律师';
export const decisionAt = '2026-09-12T18:30:00Z';
export const decisionLater = '2026-09-12T18:31:00Z';
export const decisionCaseId = previewClearedCaseId;

export const decisionDocuments = () => read('./decision-documents.json');
export const decisionReceipt = () => read('./preview-cleared-receipt.json');

// The token an `edit` proposes.  Derived from the engine's own suggestion so the
// replacement is recognisably a token of the same category - `【姓名1】` becomes
// `【姓名9】` - and so an unplaced row (which has no suggestion) still gets a
// well-formed one from its category id.
export function renamedToken(row) {
  const label = row.suggestedToken === null
    ? row.categoryId
    : row.suggestedToken.slice(1, -1).replace(/[0-9]+$/, '');
  return `【${label}9】`;
}

// The acts, in the order they are taken.  `undo` is not a journal act: it is
// resolved at execution time into a `revoke` naming the sequence number that is
// standing *then*, which is the only thing a revoke may withdraw.
export function decisionPlan(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.entityId ?? `unplaced:${row.rowId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const list = [...groups.values()];
  // The entity that is partly withdrawn must have more than one row, or "undo
  // does not disturb the rest of the entity" would be a statement about nothing.
  const withdrawn = list.findIndex((group) => group.length > 1);
  const modes = ['confirm', 'keep', 'edit'];
  const actions = [];
  let cursor = 0;
  list.forEach((group, index) => {
    const mode = index === withdrawn ? 'revert' : modes[cursor++ % modes.length];
    for (const row of group) {
      if (mode === 'keep') actions.push({ rowId: row.rowId, kind: 'keep' });
      else if (mode === 'edit') actions.push({ rowId: row.rowId, kind: 'edit', token: renamedToken(row) });
      else actions.push({ rowId: row.rowId, kind: 'confirm' });
    }
    // A revoke is appended like any other act, and it withdraws one row only:
    // the rest of the entity keeps the decision it was given, which is what
    // makes "undo does not resurrect anything else" a measurement.
    if (mode === 'revert') actions.push({ rowId: group[group.length - 1].rowId, kind: 'undo' });
  });
  return actions;
}
