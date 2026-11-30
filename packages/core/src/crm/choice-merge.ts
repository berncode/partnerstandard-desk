// How Desk puts its choices into a CRM's dropdown and finds a field label taken (Rulings 8 and 9), one rule for every
// CRM whose partners are choices: the HubSpot adapter and the fake CRM both use it. Pure.
import type { CrmChoice } from './contract';

/** A choice as a new object, nothing but its value, label and hidden flag. */
export const copyChoice = (choice: CrmChoice): CrmChoice => ({ value: choice.value, label: choice.label, hidden: choice.hidden });

/** A field label as a label taken is found (Ruling 9): trimmed, any case. */
export const sameFieldLabel = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A choice label as a label taken is found (Ruling 32): trimmed, any case. Stricter than HubSpot may be (the live check
 * proved only that a label in another case and with a space is a second one), so a put never meets HubSpot's refusal.
 */
export const sameChoiceLabel = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * `wanted` put into `kept`, as a dropdown keeps its choices (the contract's `choices.put`, Ruling 8): by value, every
 * other choice as it is and in its place, a new one at the end. Labels stay unique (`sameChoiceLabel`), a hidden
 * choice's too: a new choice whose label is taken is left out, and a rename onto a taken label keeps the old one.
 */
export function putChoices(kept: readonly CrmChoice[], wanted: readonly CrmChoice[]): CrmChoice[] {
  const next = kept.map(copyChoice);
  for (const choice of wanted) {
    const at = next.findIndex((c) => c.value === choice.value);
    const taken = next.some((c, i) => i !== at && sameChoiceLabel(c.label, choice.label));
    if (at === -1) {
      if (!taken) next.push(copyChoice(choice));
    } else {
      next[at] = { value: choice.value, label: taken ? next[at]!.label : choice.label, hidden: choice.hidden };
    }
  }
  return next;
}

/** The same choices in the same order: a put of `b` over `a` writes nothing. */
export const sameChoices = (a: readonly CrmChoice[], b: readonly CrmChoice[]): boolean =>
  a.length === b.length && a.every((c, i) => c.value === b[i]!.value && c.label === b[i]!.label && c.hidden === b[i]!.hidden);
