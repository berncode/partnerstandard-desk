import { describe, expect, it } from 'vitest';
import { COPY } from '@partner-desk/copy';
import { dayLabel } from '../shared/day';
import { applyDealChange, applyDealChanges, type DealChange } from './changes';
import type { CrmRow } from './crm-rows';
import type { Registration, RegistrationChange } from './registrations';
import type { Deal, DealBook } from './types';

const EMPTY: DealBook = { companyId: 'co_test000001', deals: [], registrations: [], dealFlows: [], crm: [] };
const STAMP = { now: '2026-11-27T09:30:00.000Z', actor: 'Lena Ortiz (by link)' };
const VALUES = {
  partnerId: 'p_res001', registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example',
  workDone: 'Two calls with their IT lead. A demo is booked.',
};
const register = (book: DealBook = EMPTY, values: Record<string, unknown> = VALUES) =>
  applyDealChange(book, { kind: 'register', values, registeredOn: '2026-11-27', answerHours: 48 }, STAMP);

function waiting(values: Record<string, unknown> = VALUES): { book: DealBook; reg: Registration } {
  const out = register(EMPTY, values);
  if (!out.ok) throw new Error(out.message);
  return { book: out.value, reg: out.value.registrations[0]! };
}

const ACCEPT_AT = '2026-11-28';
function accept(book: DealBook, reg: Registration, over: Partial<Extract<RegistrationChange, { kind: 'accept' }>> = {}) {
  return applyDealChange(
    book,
    { kind: 'accept', id: reg.id, expectedUpdatedAt: reg.updatedAt, today: ACCEPT_AT, protectDays: 90, partnerOwnerId: 'e_lena01', ...over },
    STAMP,
  );
}

const LATER = { ...STAMP, now: '2026-11-28T08:00:00.000Z' };

/** Answered at a later time than it came in, so its `updatedAt` differs from the one it had while it waited. */
function accepted(): { book: DealBook; reg: Registration } {
  const { book, reg } = waiting();
  const out = applyDealChange(
    book, { kind: 'accept', id: reg.id, expectedUpdatedAt: reg.updatedAt, today: ACCEPT_AT, protectDays: 90, partnerOwnerId: 'e_lena01' }, LATER,
  );
  if (!out.ok) throw new Error(out.message);
  return { book: out.value, reg: out.value.registrations[0]! };
}

describe('register', () => {
  it('makes a waiting registration, answer due 48 hours on', () => {
    const out = register();
    expect(out.ok && out.value.registrations[0]).toMatchObject({
      id: expect.stringMatching(/^dr_[0-9a-z]{6}$/), state: 'waiting', registeredAt: '2026-11-27T09:30:00.000Z', registeredOn: '2026-11-27',
      answerBy: '2026-11-29T09:30:00.000Z', name: '', value: null, reason: null, note: '', protectedUntil: null, extendedOn: null,
      dealId: null, answeredOn: null, updatedAt: '2026-11-27T09:30:00.000Z', updatedBy: 'Lena Ortiz (by link)',
    });
    expect(out.ok && out.value.deals).toEqual([]);
    expect(out.ok && out.entityId).toBe(out.ok && out.value.registrations[0]!.id);
  });

  it.each([[undefined], [''], ['not a site']])('needs a website with a domain: %s', (site) => {
    const out = register(EMPTY, { ...VALUES, customerWebsite: site });
    expect(!out.ok && out.error).toBe('invalid');
    expect(!out.ok && out.fieldErrors?.customerWebsite).toBe(COPY.REGISTRATION_WEBSITE);
  });

  it('needs work done, at most 500 characters', () => {
    for (const workDone of [undefined, '   ']) {
      const out = register(EMPTY, { ...VALUES, workDone });
      expect(!out.ok && out.fieldErrors?.workDone).toBe(COPY.REQUIRED('What you have done so far'));
    }
    const long = register(EMPTY, { ...VALUES, workDone: 'x'.repeat(501) });
    expect(!long.ok && long.fieldErrors?.workDone).toBe(COPY.DEAL_TOO_LONG(500));
    expect(register(EMPTY, { ...VALUES, workDone: 'x'.repeat(500) }).ok).toBe(true);
  });

  it('refuses a negative value and a missing customer', () => {
    const value = register(EMPTY, { ...VALUES, value: -1 });
    expect(!value.ok && value.fieldErrors?.value).toBeTruthy();
    const customer = register(EMPTY, { ...VALUES, customer: undefined });
    expect(!customer.ok && customer.fieldErrors?.customer).toBe(COPY.REQUIRED('Customer'));
  });

  it('answers its copy text for a missing key, never the schema’s own', () => {
    for (const key of ['customer', 'customerWebsite', 'workDone', 'partnerId', 'registeredById'] as const) {
      const out = register(EMPTY, { ...VALUES, [key]: undefined });
      const text = !out.ok ? out.fieldErrors?.[key] : undefined;
      expect(text, key).toBeDefined();
      expect(text, key).not.toMatch(/Invalid input|expected/);
    }
  });

  it('ignores the fields the app sets', () => {
    const out = register(EMPTY, { ...VALUES, state: 'accepted', dealId: 'd_x', protectedUntil: '2030-01-01', id: 'dr_mine01' });
    const row = out.ok ? out.value.registrations[0]! : null;
    expect(row).toMatchObject({ state: 'waiting', dealId: null, protectedUntil: null });
    expect(row?.id).not.toBe('dr_mine01');
  });

  it('refuses the same customer twice by one person while the first waits, or was accepted and its deal is open', () => {
    const { book, reg } = waiting();
    const again = register(book, { ...VALUES, customerWebsite: 'www.northwind.example/en' });
    expect(!again.ok && again.error).toBe('invalid');
    expect(!again.ok && again.fieldErrors?.customer).toBe('You registered this customer on 27 Nov 2026 already.');
    expect(!again.ok && again.fieldErrors?.customer).toBe(COPY.REGISTER_TWICE(dayLabel('2026-11-27')));

    const done = accept(book, reg);
    if (!done.ok) throw new Error(done.message);
    const open = register(done.value);
    expect(!open.ok && open.error).toBe('invalid');
    expect(!open.ok && open.fieldErrors?.customer).toBe(COPY.REGISTER_TWICE_OPEN(dayLabel('2026-11-27')));
    expect(!open.ok && open.fieldErrors?.customer).toBe('You registered this customer on 27 Nov 2026 already, and that deal is still open.');
  });

  it('takes it again once the deal is won, lost or removed', () => {
    const { book, reg } = waiting();
    const done = accept(book, reg);
    if (!done.ok) throw new Error(done.message);
    const dealId = done.value.deals[0]!.id;
    const change = (c: DealChange) => {
      const out = applyDealChange(done.value, c, LATER);
      if (!out.ok) throw new Error(out.message);
      return out.value;
    };
    for (const status of ['won', 'lost']) {
      const closed = change({ kind: 'update', id: dealId, patch: { status, closedOn: '2026-12-01' } });
      expect(register(closed).ok, status).toBe(true);
    }
    expect(register(change({ kind: 'delete', id: dealId })).ok).toBe(true);
  });

  it('takes it again after a decline, and from another person', () => {
    const { book, reg } = waiting();
    const declined = applyDealChange(
      book, { kind: 'decline', id: reg.id, expectedUpdatedAt: reg.updatedAt, today: ACCEPT_AT, reason: 'known', note: '' }, STAMP,
    );
    if (!declined.ok) throw new Error(declined.message);
    expect(register(declined.value).ok).toBe(true);
    expect(register(book, { ...VALUES, registeredById: 'e_benk01' }).ok).toBe(true);
  });
});

describe('accept', () => {
  it('accepts, adds the deal and protects the customer', () => {
    const { book, reg } = waiting();
    const out = accept(book, reg);
    if (!out.ok) throw new Error(out.message);
    const deal = out.value.deals[0]!;
    expect(out.entityId).toBe(deal.id);
    expect(deal.id).toMatch(/^d_/);
    expect(out.value.registrations[0]).toMatchObject({
      id: reg.id, state: 'accepted', answeredOn: '2026-11-28', protectedUntil: '2027-02-25', dealId: deal.id,
    });
    expect(deal).toEqual({
      id: deal.id, updatedAt: '2026-11-27T09:30:00.000Z', updatedBy: 'Lena Ortiz (by link)',
      partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: '', value: null, status: 'open',
      closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: 'e_lena01', nextStep: '', stage: 'registered', stageSince: '2026-11-28',
      lead: null, crmId: null,
    });
    // The day it got to its stage is the accept's own day, not the stamp's: late on 27 Nov in UTC is 28 Nov at the company.
    const late = applyDealChange(
      book, { kind: 'accept', id: reg.id, expectedUpdatedAt: reg.updatedAt, today: ACCEPT_AT, protectDays: 90, partnerOwnerId: 'e_lena01' },
      { ...STAMP, now: '2026-11-27T23:30:00.000Z' },
    );
    expect(late.ok && late.value.deals[0]).toMatchObject({ status: 'open', stage: 'registered', stageSince: '2026-11-28' });
  });

  it('leaves the deal without a partner owner when none is given', () => {
    const { book, reg } = waiting();
    const out = accept(book, reg, { partnerOwnerId: null });
    expect(out.ok && out.value.deals[0]!.partnerOwnerId).toBeNull();
  });

  it('refuses a stale expectedUpdatedAt and writes no deal', () => {
    const { book, reg } = waiting();
    const out = accept(book, reg, { expectedUpdatedAt: '2026-11-01T00:00:00.000Z' });
    expect(!out.ok && out.error).toBe('conflict');
    expect(!out.ok && out.message).toBe(COPY.CONFLICT);
    expect(book.deals).toEqual([]);
  });

  it.each(['accepted', 'declined'] as const)('says answered for a %s one, before it checks expectedUpdatedAt', (state) => {
    const { book: start, reg: first } = waiting();
    const answered = state === 'accepted'
      ? applyDealChange(start, { kind: 'accept', id: first.id, expectedUpdatedAt: first.updatedAt, today: ACCEPT_AT, protectDays: 90, partnerOwnerId: null }, LATER)
      : applyDealChange(start, { kind: 'decline', id: first.id, expectedUpdatedAt: first.updatedAt, today: ACCEPT_AT, reason: 'known', note: '' }, LATER);
    if (!answered.ok) throw new Error(answered.message);
    const book = answered.value;
    const reg = book.registrations[0]!;
    expect(reg.updatedAt).not.toBe(first.updatedAt);
    for (const expectedUpdatedAt of [reg.updatedAt, first.updatedAt]) {
      const again = accept(book, reg, { expectedUpdatedAt });
      expect(!again.ok && again.error).toBe('conflict');
      expect(!again.ok && again.message).toBe(COPY.REGISTRATION_ANSWERED);
      const decline = applyDealChange(
        book, { kind: 'decline', id: reg.id, expectedUpdatedAt, today: ACCEPT_AT, reason: 'known', note: '' }, STAMP,
      );
      expect(!decline.ok && decline.error).toBe('conflict');
      expect(!decline.ok && decline.message).toBe(COPY.REGISTRATION_ANSWERED);
    }
    expect(book.deals).toHaveLength(state === 'accepted' ? 1 : 0);
  });

  it('says not found for an unknown id', () => {
    const out = applyDealChange(
      EMPTY, { kind: 'accept', id: 'dr_nobody', expectedUpdatedAt: null, today: ACCEPT_AT, protectDays: 90, partnerOwnerId: null }, STAMP,
    );
    expect(!out.ok && out.error).toBe('not_found');
  });
});

describe('accept with a CRM', () => {
  /** A deal from Twenty already on the list under the registration's partner type: nobody has said who brought it. */
  const ON_LIST: Deal = {
    id: 'd_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Warehouse rollout', value: 18000,
    status: 'open', stage: 'demo', stageSince: '2026-11-20', closedOn: null, broughtBy: 'unset', ourOwner: 'Ruth Meyer', partnerOwnerId: null,
    nextStep: 'Send the offer', lead: 'us', crmId: 'opp-1', updatedAt: '2026-11-20T10:00:00.000Z', updatedBy: 'From Twenty',
  };
  const withDeal = (book: DealBook, deal: Deal = ON_LIST): DealBook => ({ ...book, deals: [deal] });

  it('accepts a registration as a new deal that carries its CRM id', () => {
    const { book, reg } = waiting();
    const out = accept(book, reg, { crmId: 'opp-1' });
    if (!out.ok) throw new Error(out.message);
    const deal = out.value.deals[0]!;
    expect(deal).toMatchObject({ crmId: 'opp-1', broughtBy: 'partner', stage: 'registered', status: 'open', partnerOwnerId: 'e_lena01' });
    expect(out.value.registrations[0]).toMatchObject({ state: 'accepted', dealId: deal.id, protectedUntil: '2027-02-25' });
    expect(out.entityId).toBe(deal.id);
  });

  it('gives a CRM deal off the list the Desk id and Desk-only fields its kept row holds for the registration’s type (ruling F2)', () => {
    const { book, reg } = waiting();
    const kept = (over: Record<string, unknown> = {}): CrmRow => ({
      id: 'cr_kept1', kind: 'kept', crmId: 'opp-1', crmName: 'Warehouse rollout', updatedAt: '2026-11-20T10:00:00.000Z', updatedBy: 'From Twenty',
      desk: JSON.stringify({
        id: 'd_aaaaaa', partnerId: 'p_res001', broughtBy: 'unset', lead: 'us', leadStage: 'registered', partnerOwnerId: null, nextStep: 'Send the offer', ...over,
      }),
    });
    const out = accept({ ...book, crm: [kept()] }, reg, { crmId: 'opp-1' });
    if (!out.ok) throw new Error(out.message);
    // Its old Desk id, so an earlier registration of it and its next step stay; the accept's partner and person as for any.
    expect(out.value.deals).toEqual([expect.objectContaining({
      id: 'd_aaaaaa', crmId: 'opp-1', partnerId: 'p_res001', broughtBy: 'partner', partnerOwnerId: 'e_lena01', nextStep: 'Send the offer', lead: 'us',
      stage: 'registered', status: 'open',
    })]);
    expect(out.value.registrations[0]).toMatchObject({ state: 'accepted', dealId: 'd_aaaaaa' });
    expect(out.entityId).toBe('d_aaaaaa');
    // On the list again, it has no kept row of that type.
    expect(out.value.crm).toEqual([]);
    // Who brought it and its partner's owner, when it had them; a lead only at the stage it was set for.
    const ours = accept({ ...book, crm: [kept({ broughtBy: 'us', partnerOwnerId: 'e_benk01', leadStage: 'demo' })] }, reg, { crmId: 'opp-1' });
    expect(ours.ok && ours.value.deals[0]).toMatchObject({ id: 'd_aaaaaa', broughtBy: 'us', partnerOwnerId: 'e_benk01', lead: null });
    // A kept row of another partner type stays, and the deal starts fresh; so it does when its old id is taken.
    const other = accept({ ...book, crm: [kept({ partnerId: 'p_ref001' })] }, reg, { crmId: 'opp-1' });
    expect(other.ok && other.value.deals[0]).toMatchObject({ broughtBy: 'partner', nextStep: '', lead: null });
    expect(other.ok && other.value.deals[0]!.id).not.toBe('d_aaaaaa');
    expect(other.ok && other.value.crm).toEqual([kept({ partnerId: 'p_ref001' })]);
    const taken = { ...book, deals: [{ ...ON_LIST, crmId: null }], crm: [kept()] };
    const fresh = accept(taken, reg, { crmId: 'opp-1' });
    expect(fresh.ok && fresh.value.deals.map((d) => [d.id === 'd_aaaaaa', d.crmId, d.nextStep])).toEqual([[true, null, 'Send the offer'], [false, 'opp-1', 'Send the offer']]);
  });

  it('[builder’s call] refuses a new deal with a CRM id a deal on the list has already: one CRM deal is never two rows', () => {
    const { book, reg } = waiting();
    const b = withDeal(book, { ...ON_LIST, partnerId: 'p_ref001' });
    expect(accept(b, reg, { crmId: 'opp-1' })).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
  });

  it('accepts a registration onto a deal already on the list', () => {
    const { book, reg } = waiting();
    const out = accept(withDeal(book), reg, { ontoDealId: 'd_aaaaaa' });
    if (!out.ok) throw new Error(out.message);
    expect(out.entityId).toBe('d_aaaaaa');
    expect(out.value.registrations[0]).toMatchObject({
      id: reg.id, state: 'accepted', answeredOn: ACCEPT_AT, protectedUntil: '2027-02-25', dealId: 'd_aaaaaa',
    });
    // No new deal: this one is brought by the partner now, and the person who registered it owns it at the partner.
    expect(out.value.deals).toEqual([{ ...ON_LIST, broughtBy: 'partner', partnerOwnerId: 'e_lena01', updatedAt: STAMP.now, updatedBy: STAMP.actor }]);
  });

  it('keeps who brought the deal and its partner’s owner when it has them, and then leaves the deal as it was', () => {
    const { book, reg } = waiting();
    const ours: Deal = { ...ON_LIST, broughtBy: 'us', partnerOwnerId: 'e_benk01' };
    const out = accept(withDeal(book, ours), reg, { ontoDealId: 'd_aaaaaa' });
    expect(out.ok && out.value.deals).toEqual([ours]);
    expect(out.ok && out.value.registrations[0]!.dealId).toBe('d_aaaaaa');
    // A partner's owner is set when it had none, though it was brought by someone already.
    const noOwner = accept(withDeal(book, { ...ours, partnerOwnerId: null }), reg, { ontoDealId: 'd_aaaaaa' });
    expect(noOwner.ok && noOwner.value.deals[0]).toMatchObject({ broughtBy: 'us', partnerOwnerId: 'e_lena01', updatedAt: STAMP.now });
  });

  it('refuses onto a deal of another partner type, and onto a won one', () => {
    const { book, reg } = waiting();
    const closed = { status: 'won', stage: null, closedOn: '2026-11-25' } as const;
    const refusals: Array<[Deal, string]> = [
      [{ ...ON_LIST, partnerId: 'p_ref001' }, COPY.REGISTRATION_ONTO_OTHER_TYPE],
      [{ ...ON_LIST, ...closed }, COPY.REGISTRATION_ONTO_CLOSED],
      [{ ...ON_LIST, ...closed, status: 'lost' }, COPY.REGISTRATION_ONTO_CLOSED],
    ];
    for (const [deal, message] of refusals) {
      const b = withDeal(book, deal);
      expect(accept(b, reg, { ontoDealId: 'd_aaaaaa' }), message).toEqual({ ok: false, error: 'invalid', message });
      expect(b.deals).toEqual([deal]);
      expect(b.registrations).toEqual([reg]);
    }
    expect(COPY.REGISTRATION_ONTO_OTHER_TYPE).toBe('This deal is on your list under another partner type.');
    expect(COPY.REGISTRATION_ONTO_CLOSED).toBe('This deal is won or lost already.');
  });

  it('says not found for a deal that is gone, and refuses a CRM id and a deal at once', () => {
    const { book, reg } = waiting();
    expect(accept(book, reg, { ontoDealId: 'd_zzzzzz' })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(accept(withDeal(book), reg, { crmId: 'opp-2', ontoDealId: 'd_aaaaaa' })).toMatchObject({ ok: false, error: 'invalid' });
  });
});

describe('withdraw', () => {
  const withdraw = (book: DealBook, reg: Registration, over: Partial<Extract<RegistrationChange, { kind: 'withdraw' }>> = {}) =>
    applyDealChange(book, { kind: 'withdraw', id: reg.id, expectedUpdatedAt: reg.updatedAt, registeredById: 'e_lena01', ...over }, STAMP);

  it('withdraws a waiting registration of its own person only', () => {
    const { book, reg } = waiting();
    const out = withdraw(book, reg);
    expect(out).toEqual({ ok: true, value: { ...book, registrations: [] }, entityId: null });
    // Another person's is not there for them.
    expect(withdraw(book, reg, { registeredById: 'e_benk01' })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(withdraw(book, { ...reg, id: 'dr_nobody' })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    // Answered: it stays, with its deal.
    const { book: done, reg: answered } = accepted();
    expect(withdraw(done, answered)).toEqual({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    expect(withdraw(done, answered, { registeredById: 'e_benk01' })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    // Changed since the person's page read it.
    expect(withdraw(book, reg, { expectedUpdatedAt: '2026-11-01T00:00:00.000Z' })).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
  });
});

describe('decline', () => {
  const decline = (book: DealBook, reg: Registration, over: Record<string, unknown> = {}) =>
    applyDealChange(
      book,
      { kind: 'decline', id: reg.id, expectedUpdatedAt: reg.updatedAt, today: ACCEPT_AT, reason: 'details', note: 'Add the customer’s website.', ...over } as RegistrationChange,
      STAMP,
    );

  it('declines with a reason and a note, and adds no deal', () => {
    const { book, reg } = waiting();
    const out = decline(book, reg);
    expect(out.ok && out.value.registrations[0]).toMatchObject({
      state: 'declined', reason: 'details', note: 'Add the customer’s website.', answeredOn: '2026-11-28', dealId: null,
    });
    expect(out.ok && out.value.deals).toEqual([]);
  });

  it('needs one of the three reasons', () => {
    const { book, reg } = waiting();
    for (const reason of ['maybe', undefined]) {
      const out = decline(book, reg, { reason });
      expect(!out.ok && out.error).toBe('invalid');
      expect(!out.ok && out.fieldErrors?.reason).toBe(COPY.REGISTRATION_REASON);
    }
  });

  it('limits the note to 300 characters and makes a missing note empty', () => {
    const { book, reg } = waiting();
    const long = decline(book, reg, { note: 'x'.repeat(301) });
    expect(!long.ok && long.fieldErrors?.note).toBe(COPY.DEAL_TOO_LONG(300));
    const none = decline(book, reg, { note: undefined });
    expect(none.ok && none.value.registrations[0]!.note).toBe('');
  });
});

describe('extend', () => {
  const extend = (book: DealBook, reg: Registration, over: Partial<Extract<RegistrationChange, { kind: 'extend' }>> = {}) =>
    applyDealChange(
      book, { kind: 'extend', id: reg.id, expectedUpdatedAt: reg.updatedAt, today: '2027-02-20', extendDays: 30, ...over }, STAMP,
    );

  it('adds the days once', () => {
    const { book, reg } = accepted();
    expect(reg.protectedUntil).toBe('2027-02-25');
    const out = extend(book, reg);
    if (!out.ok) throw new Error(out.message);
    expect(out.value.registrations[0]).toMatchObject({ protectedUntil: '2027-03-27', extendedOn: '2027-02-20' });
    const second = extend(out.value, out.value.registrations[0]!);
    expect(!second.ok && second.error).toBe('invalid');
    expect(!second.ok && second.message).toBe(COPY.REGISTRATION_EXTENDED_ONCE);
  });

  it('is for an accepted registration only', () => {
    const { book, reg } = waiting();
    const out = extend(book, reg);
    expect(!out.ok && out.error).toBe('invalid');
    expect(!out.ok && out.message).toBe(COPY.REGISTRATION_NOT_ACCEPTED);
  });

  it('is for an open deal only', () => {
    const { book, reg } = accepted();
    const won = { ...book, deals: book.deals.map((d: Deal): Deal => ({ ...d, status: 'won', closedOn: '2027-01-10' })) };
    const lost = { ...book, deals: book.deals.map((d: Deal): Deal => ({ ...d, status: 'lost', closedOn: '2027-01-10' })) };
    const gone = { ...book, deals: [] };
    for (const b of [won, lost, gone]) {
      const out = extend(b, reg);
      expect(!out.ok && out.error).toBe('invalid');
      expect(!out.ok && out.message).toBe(COPY.REGISTRATION_EXTEND_CLOSED);
    }
  });

  it('is taken after the protection ended', () => {
    const { book, reg } = accepted();
    const out = extend(book, reg, { today: '2027-03-01' });
    expect(out.ok && out.value.registrations[0]).toMatchObject({ protectedUntil: '2027-03-27', extendedOn: '2027-03-01' });
  });

  it('refuses a stale expectedUpdatedAt and an unknown id', () => {
    const { book, reg } = accepted();
    const stale = extend(book, reg, { expectedUpdatedAt: '2026-01-01T00:00:00.000Z' });
    expect(!stale.ok && stale.error).toBe('conflict');
    const unknown = extend(book, { ...reg, id: 'dr_nobody' });
    expect(!unknown.ok && unknown.error).toBe('not_found');
  });
});

describe('deleteRegistration', () => {
  it('removes a known one and leaves the deals', () => {
    const { book, reg } = accepted();
    const out = applyDealChange(book, { kind: 'deleteRegistration', id: reg.id }, STAMP);
    expect(out.ok && out.value.registrations).toEqual([]);
    expect(out.ok && out.value.deals).toHaveLength(1);
    expect(out.ok && out.entityId).toBeNull();
  });

  it('says not found for an unknown id', () => {
    const out = applyDealChange(EMPTY, { kind: 'deleteRegistration', id: 'dr_nobody' }, STAMP);
    expect(!out.ok && out.error).toBe('not_found');
  });
});

describe('applyDealChanges with registrations', () => {
  it('applies a deal delete and a deleteRegistration in one batch', () => {
    const { book, reg } = accepted();
    const out = applyDealChanges(
      book, [{ kind: 'delete', id: book.deals[0]!.id }, { kind: 'deleteRegistration', id: reg.id }], STAMP,
    );
    expect(out.ok && out.value).toMatchObject({ deals: [], registrations: [] });
  });

  it('writes nothing when one change in three is bad', () => {
    const { book, reg } = accepted();
    const changes: Array<DealChange | RegistrationChange> = [
      { kind: 'delete', id: book.deals[0]!.id }, { kind: 'deleteRegistration', id: 'dr_nobody' }, { kind: 'deleteRegistration', id: reg.id },
    ];
    const out = applyDealChanges(book, changes, STAMP);
    expect(!out.ok && out.error).toBe('not_found');
    expect(!out.ok && out.valid).toBe(1);
    expect(book.registrations).toHaveLength(1);
  });
});
