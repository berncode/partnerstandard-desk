// The choices of the dropdown that names a deal's partner, for a CRM whose partners are choices (HubSpot): what Desk puts
// there, which are Desk's, and the one Desk proposes for a partner company. Desk's own choices carry the Desk account id
// as their value, and their `partner` row says so (`crmId === desk`); the account's own choices are never Desk's to
// change. Pure: the commands read the files and the CRM.
import type { CrmRow } from '../deals/crm-rows';
import type { DealBookChange } from '../deals/changes';
import type { DealBook } from '../deals/types';
import { newId } from '../ids';
import type { ChangeStamp } from '../shared/stamp';
import { companyKey } from '../website';
import type { CrmChoice } from './contract';

/** A `partner` row of Desk's own choice: the choice's value is the account id the row names. */
const isDesks = (row: CrmRow): boolean => row.kind === 'partner' && row.desk !== '' && row.crmId === row.desk;

/**
 * What Desk puts into the field, and the CRM tab's rows for it. Each partner company (an account with a partner type)
 * keeps its `partner` row; one with none gets Desk's own choice, a new row `{ crmId: account id, crmName: company,
 * desk: account id }`. `choices` holds Desk's own only, in the Partners file's order: labeled with the company's name
 * now, hidden when none of its partner types is active (an account with no type left too); a row whose account is
 * gone keeps its last name, hidden, so old deals keep it. `changes`: the new rows, and Desk's own rows under the
 * company's new name. The rows of the account's own choices stay as they are. No choice has an empty label.
 */
export function planChoices(input: {
  book: DealBook;
  accounts: { id: string; company: string }[];
  partners: { accountId: string; active: boolean }[];
  newId?: ChangeStamp['newId'];
}): { choices: CrmChoice[]; changes: DealBookChange[] } {
  const makeId = input.newId ?? newId;
  const rows = input.book.crm.filter((row) => row.kind === 'partner');
  const named = new Set(rows.filter((row) => row.desk !== '').map((row) => row.desk));
  const typed = new Set(input.partners.map((p) => p.accountId));
  const active = new Set(input.partners.filter((p) => p.active).map((p) => p.accountId));
  const accounts = new Set(input.accounts.map((a) => a.id));
  const choices: CrmChoice[] = [];
  const changes: DealBookChange[] = [];
  const put = (choice: CrmChoice) => {
    if (choice.label !== '' && !choices.some((c) => c.value === choice.value)) choices.push(choice);
  };

  for (const account of input.accounts) {
    const own = rows.find((row) => isDesks(row) && row.desk === account.id);
    const label = account.company;
    if (own) {
      put({ value: account.id, label, hidden: !active.has(account.id) });
      if (own.crmName !== label) changes.push({ kind: 'crmPut', row: { id: own.id, kind: 'partner', crmId: own.crmId, crmName: label, desk: own.desk } });
    } else if (typed.has(account.id) && !named.has(account.id) && label !== '') {
      put({ value: account.id, label, hidden: !active.has(account.id) });
      changes.push({ kind: 'crmPut', row: { id: makeId('crmRow'), kind: 'partner', crmId: account.id, crmName: label, desk: account.id } });
    }
  }
  for (const row of rows) if (isDesks(row) && !accounts.has(row.desk)) put({ value: row.crmId, label: row.crmName, hidden: true });
  return { choices, changes };
}

/**
 * The account's own choices of `list`, Desk's left out: a choice whose value is a Desk account id (`accountIds`, the
 * Partners file's), or the value of Desk's own `partner` row (an account since removed).
 */
export function accountOwnChoices(list: readonly CrmChoice[], book: DealBook, accountIds: Iterable<string>): CrmChoice[] {
  const desks = new Set([...accountIds, ...book.crm.filter(isDesks).map((row) => row.crmId)]);
  return list.filter((choice) => !desks.has(choice.value));
}

/**
 * The choice Desk proposes for a partner company: the first whose label is the company's name in the same text, else
 * the first that is the same company by name (any case, no punctuation or legal form); null for none.
 */
export function proposeChoice(company: string, choices: readonly CrmChoice[]): CrmChoice | null {
  const key = companyKey(company);
  return choices.find((choice) => choice.label === company)
    ?? (key === '' ? undefined : choices.find((choice) => companyKey(choice.label) === key))
    ?? null;
}
