import { describe, expect, it } from 'vitest';
import type { CrmRow } from '../deals/crm-rows';
import type { DealBook } from '../deals/types';
import * as core from '../index';
import { accountOwnChoices, planChoices, proposeChoice } from './choices';
import type { CrmChoice } from './contract';

const row = (over: Partial<CrmRow>): CrmRow => ({
  id: 'cr_aaaaaa', kind: 'partner', crmId: 'x1', crmName: 'Acme', desk: 'a_1', updatedAt: null, updatedBy: '', ...over,
});
const book = (...crm: CrmRow[]): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm });
let made = 0;
const newId = () => `cr_new${String(++made).padStart(3, '0')}`;

describe('planChoices', () => {
  it('is core’s', () => {
    expect(core.planChoices).toBe(planChoices);
  });

  it('plans a new choice for each partner company without one, hidden when every type has ended', () => {
    made = 0;
    const out = planChoices({
      book: book(),
      accounts: [{ id: 'a_1', company: 'Northwind' }, { id: 'a_2', company: 'Fabrikam' }, { id: 'a_3', company: 'Gull Supplies' }],
      // Northwind: one type ended, one active. Fabrikam: both ended. Gull Supplies: no partner type at all.
      partners: [{ accountId: 'a_1', active: false }, { accountId: 'a_1', active: true }, { accountId: 'a_2', active: false }, { accountId: 'a_2', active: false }],
      newId,
    });
    expect(out.choices).toEqual([
      { value: 'a_1', label: 'Northwind', hidden: false },
      { value: 'a_2', label: 'Fabrikam', hidden: true },
    ]);
    expect(out.changes).toEqual([
      { kind: 'crmPut', row: { id: 'cr_new001', kind: 'partner', crmId: 'a_1', crmName: 'Northwind', desk: 'a_1' } },
      { kind: 'crmPut', row: { id: 'cr_new002', kind: 'partner', crmId: 'a_2', crmName: 'Fabrikam', desk: 'a_2' } },
    ]);
  });

  it('renames and hides only Desk’s own choices', () => {
    const theirs = row({ id: 'cr_their1', crmId: 'x1', crmName: 'Acme', desk: 'a_1' });
    const ours = row({ id: 'cr_ours01', crmId: 'a_2', crmName: 'Fabrikam', desk: 'a_2' });
    const out = planChoices({
      book: book(theirs, ours),
      accounts: [{ id: 'a_1', company: 'Northwind' }, { id: 'a_2', company: 'Fabrikam Group' }],
      partners: [{ accountId: 'a_1', active: true }, { accountId: 'a_2', active: false }],
      newId,
    });
    // The account's own choice x1 is never in the list: Desk changes only its own.
    expect(out.choices).toEqual([{ value: 'a_2', label: 'Fabrikam Group', hidden: true }]);
    expect(out.changes).toEqual([{ kind: 'crmPut', row: { id: 'cr_ours01', kind: 'partner', crmId: 'a_2', crmName: 'Fabrikam Group', desk: 'a_2' } }]);
  });

  it('keeps the choice of a partner company that is gone, by its last name and hidden, and changes nothing that says the same', () => {
    const gone = row({ id: 'cr_gone01', crmId: 'a_9', crmName: 'Old Company', desk: 'a_9' });
    const same = row({ id: 'cr_same01', crmId: 'a_1', crmName: 'Northwind', desk: 'a_1' });
    const out = planChoices({
      book: book(gone, same, row({ id: 'cr_stage1', kind: 'stage', crmId: 'a_5', crmName: 'Stage', desk: 'a_5' })),
      accounts: [{ id: 'a_1', company: 'Northwind' }],
      partners: [{ accountId: 'a_1', active: true }],
      newId,
    });
    expect(out.choices).toEqual([{ value: 'a_1', label: 'Northwind', hidden: false }, { value: 'a_9', label: 'Old Company', hidden: true }]);
    expect(out.changes).toEqual([]);
  });

  it('gives an account whose partner types are all gone its choice hidden, under its name now', () => {
    const out = planChoices({
      book: book(row({ id: 'cr_ours01', crmId: 'a_1', crmName: 'Northwind', desk: 'a_1' })),
      accounts: [{ id: 'a_1', company: 'Northwind' }],
      partners: [],
      newId,
    });
    expect(out).toEqual({ choices: [{ value: 'a_1', label: 'Northwind', hidden: true }], changes: [] });
  });

  it('makes no choice with an empty label', () => {
    const out = planChoices({ book: book(row({ crmId: 'a_9', crmName: '', desk: 'a_9' })), accounts: [], partners: [], newId });
    expect(out).toEqual({ choices: [], changes: [] });
  });
});

describe('accountOwnChoices', () => {
  it('leaves Desk’s choices out: a value that is a partner company’s id, or Desk’s own row’s', () => {
    const list: CrmChoice[] = [
      { value: 'x1', label: 'Acme', hidden: false }, { value: 'a_1', label: 'Northwind', hidden: false },
      { value: 'a_9', label: 'Old Company', hidden: true }, { value: 'x2', label: 'Old', hidden: true },
    ];
    const rows = book(row({ crmId: 'a_9', crmName: 'Old Company', desk: 'a_9' }), row({ id: 'cr_their1', crmId: 'x2', desk: 'a_1' }));
    expect(accountOwnChoices(list, rows, ['a_1', 'a_2'])).toEqual([list[0], list[3]]);
  });
});

describe('proposeChoice', () => {
  const choices: CrmChoice[] = [
    { value: 'x1', label: 'Northwind GmbH', hidden: false }, { value: 'x2', label: 'Northwind', hidden: false }, { value: 'x3', label: 'Fabrikam', hidden: true },
  ];

  it('proposes the choice with the company’s name, the same text first, else the same company by name', () => {
    expect(proposeChoice('Northwind', choices)).toEqual(choices[1]);
    expect(proposeChoice('northwind ltd', choices)).toEqual(choices[0]);
    expect(proposeChoice('Fabrikam', choices)).toEqual(choices[2]);
    expect(proposeChoice('Kestrel', choices)).toBeNull();
    expect(proposeChoice('GmbH', choices)).toBeNull();
  });
});
