import { describe, expect, it } from 'vitest';
import {
  dealOfRegistration, earlierRegistration, protectionOf, registrationConflicts, registrationOfDeal, sameCustomer, waitingForAnswer,
  waitingRegistrations, withShownProtection,
} from './registration-views';
import type { Registration } from './registrations';
import type { Deal, DealBook } from './types';

describe('sameCustomer', () => {
  it('matches the same domain, whatever the name', () => {
    expect(sameCustomer(
      { customer: 'Northwind', customerWebsite: 'https://www.northwind.example/en' },
      { customer: 'Northwind GmbH', customerWebsite: 'northwind.example' },
    )).toBe(true);
  });
  it('lets the website win over the name', () => {
    expect(sameCustomer(
      { customer: 'Northwind', customerWebsite: 'northwind.example' },
      { customer: 'Northwind', customerWebsite: 'northwind-traders.example' },
    )).toBe(false);
  });
  it('falls back to the name without legal forms when a website is missing', () => {
    expect(sameCustomer({ customer: 'Northwind GmbH', customerWebsite: '' }, { customer: 'northwind', customerWebsite: '' })).toBe(true);
    expect(sameCustomer({ customer: 'Contoso', customerWebsite: '' }, { customer: 'Northwind', customerWebsite: 'northwind.example' })).toBe(false);
  });
});

function reg(over: Partial<Registration>): Registration {
  return {
    id: 'dr_aaaaaa', partnerId: 'p_res001', registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example',
    name: '', value: null, workDone: 'Two calls.', registeredAt: '2026-11-27T09:30:00.000Z', registeredOn: '2026-11-27',
    answerBy: '2026-11-29T09:30:00.000Z', state: 'waiting', answeredOn: null, reason: null, note: '', protectedUntil: null,
    extendedOn: null, dealId: null, updatedAt: '2026-11-27T09:30:00.000Z', updatedBy: 'Lena Ortiz (by link)', ...over,
  };
}
function deal(over: Partial<Deal>): Deal {
  return {
    id: 'd_own001', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: '', value: null,
    status: 'open', stage: 'registered', stageSince: '2026-11-27', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null,
    nextStep: '', lead: null, crmId: null, updatedAt: '2026-11-27T09:30:00.000Z', updatedBy: 'Lena Ortiz (by link)', ...over,
  };
}

const book = (...registrations: Registration[]): DealBook => ({ companyId: 'co_test000001', deals: [], registrations, dealFlows: [], crm: [] });
const bookWith = (deals: Deal[], ...registrations: Registration[]): DealBook => ({ companyId: 'co_test000001', deals, registrations, dealFlows: [], crm: [] });
const LENA = { registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example' };

describe('earlierRegistration', () => {
  it('finds the same person’s waiting registration of the customer', () => {
    const first = reg({});
    expect(earlierRegistration(book(first), LENA)).toBe(first);
  });
  it('finds an accepted one, the earliest', () => {
    const later = reg({ id: 'dr_bbbbbb', state: 'accepted', dealId: 'd_later01', registeredAt: '2026-11-28T09:30:00.000Z' });
    const early = reg({ id: 'dr_cccccc', state: 'accepted', dealId: 'd_early01', registeredAt: '2026-11-26T09:30:00.000Z' });
    const deals = [deal({ id: 'd_later01' }), deal({ id: 'd_early01' })];
    expect(earlierRegistration(bookWith(deals, later, early), LENA)).toBe(early);
  });
  it('an accepted one blocks while its deal is open, also after its protection ended', () => {
    const accepted = reg({ state: 'accepted', dealId: 'd_own001', protectedUntil: '2026-01-01' });
    expect(earlierRegistration(bookWith([deal({ id: 'd_own001' })], accepted), LENA)).toBe(accepted);
  });
  it('an accepted one whose deal is won, lost or gone lets it through', () => {
    const accepted = reg({ state: 'accepted', dealId: 'd_own001' });
    expect(earlierRegistration(bookWith([deal({ status: 'won', closedOn: '2026-12-01' })], accepted), LENA)).toBeNull();
    expect(earlierRegistration(bookWith([deal({ status: 'lost', closedOn: '2026-12-01' })], accepted), LENA)).toBeNull();
    expect(earlierRegistration(bookWith([], accepted), LENA)).toBeNull();
    expect(earlierRegistration(bookWith([deal({})], reg({ state: 'accepted', dealId: null })), LENA)).toBeNull();
  });
  it('names the earliest blocking one, never a closed one that is earlier', () => {
    const waiting = reg({ id: 'dr_wait01', registeredAt: '2026-11-26T09:30:00.000Z', registeredOn: '2026-11-26' });
    const closed = reg({ id: 'dr_done01', state: 'accepted', dealId: 'd_own001', registeredAt: '2026-11-20T09:30:00.000Z', registeredOn: '2026-11-20' });
    expect(earlierRegistration(bookWith([deal({ status: 'won', closedOn: '2026-12-01' })], waiting, closed), LENA)).toBe(waiting);
    expect(earlierRegistration(bookWith([deal({})], waiting, closed), LENA)).toBe(closed);
  });
  it('ignores a declined one and another person’s', () => {
    expect(earlierRegistration(book(reg({ state: 'declined' })), LENA)).toBeNull();
    expect(earlierRegistration(book(reg({ registeredById: 'e_benk01' })), LENA)).toBeNull();
  });
});

describe('registrationConflicts', () => {
  const a = reg({ id: 'dr_a00001', state: 'accepted', dealId: 'd_own001' });
  const b = reg({ id: 'dr_b00001', partnerId: 'p_fab001', customer: 'Northwind GmbH', customerWebsite: '', state: 'declined', registeredAt: '2026-11-26T09:30:00.000Z' });
  const c = reg({ id: 'dr_c00001', customer: 'Contoso', customerWebsite: 'contoso.example' });
  const own = deal({ id: 'd_own001' });
  const tal = deal({ id: 'd_tal001', partnerId: 'p_tal001', customerWebsite: 'www.northwind.example', status: 'won', closedOn: '2026-10-01' });
  const con = deal({ id: 'd_con001', customer: 'Contoso', customerWebsite: 'contoso.example' });
  const full: DealBook = { companyId: 'co_test000001', deals: [own, tal, con], registrations: [a, b, c], dealFlows: [], crm: [] };

  it('lists the other deals and registrations of the same customer, not the deal it became', () => {
    expect(registrationConflicts(full, 'dr_a00001')).toEqual({ deals: [tal], registrations: [b] });
  });
  it('counts another partner’s accepted registration and the deal it became as one claim: the registration’s line', () => {
    const subject = reg({ id: 'dr_new001', partnerId: 'p_fab001', registeredById: 'e_sara01', registeredAt: '2026-11-27T10:00:00.000Z' });
    const theirs = reg({ id: 'dr_old001', state: 'accepted', dealId: 'd_tal001', registeredAt: '2026-11-20T09:30:00.000Z' });
    const out = registrationConflicts({ companyId: 'co_test000001', deals: [tal, con], registrations: [subject, theirs], dealFlows: [], crm: [] }, 'dr_new001');
    expect(out).toEqual({ deals: [], registrations: [theirs] });
  });
  it('is null for an unknown id', () => {
    expect(registrationConflicts(full, 'dr_zzzzzz')).toBeNull();
  });
  it('lists registrations earliest first', () => {
    const x = reg({ id: 'dr_x00001', registeredAt: '2026-11-25T09:30:00.000Z' });
    const y = reg({ id: 'dr_y00001', registeredAt: '2026-11-24T09:30:00.000Z' });
    const z = reg({ id: 'dr_z00001', registeredAt: '2026-11-27T09:30:00.000Z' });
    const out = registrationConflicts({ ...full, registrations: [z, x, y] }, 'dr_z00001');
    expect(out?.registrations.map((r) => r.id)).toEqual(['dr_y00001', 'dr_x00001']);
  });
});

describe('registrationOfDeal', () => {
  const a = reg({ id: 'dr_a00001', state: 'accepted', dealId: 'd_own001' });
  const full: DealBook = { companyId: 'co_test000001', deals: [deal({ id: 'd_own001' }), deal({ id: 'd_tal001' })], registrations: [a], dealFlows: [], crm: [] };
  it('finds the registration a deal came from', () => {
    expect(registrationOfDeal(full, 'd_own001')).toBe(a);
    expect(registrationOfDeal(full, 'd_tal001')).toBeNull();
  });
  it('a registration whose deal id was edited by hand to another partner’s deal is not that deal’s', () => {
    const edited = reg({ id: 'dr_e00001', state: 'accepted', dealId: 'd_fab001', protectedUntil: '2027-02-25' });
    const theirs = deal({ id: 'd_fab001', partnerId: 'p_fab001' });
    expect(registrationOfDeal({ companyId: 'co_test000001', deals: [theirs], registrations: [edited], dealFlows: [], crm: [] }, 'd_fab001')).toBeNull();
  });
});

describe('dealOfRegistration', () => {
  const accepted = reg({ state: 'accepted', dealId: 'd_own001', protectedUntil: '2027-02-25' });
  it('is the deal its own deal id names, of its own partner type', () => {
    const own = deal({});
    expect(dealOfRegistration(accepted, [deal({ id: 'd_tal001' }), own])).toBe(own);
  });
  it('is none for a deal id edited by hand to another partner’s deal, a deal removed, or a row not accepted', () => {
    expect(dealOfRegistration(accepted, [deal({ partnerId: 'p_fab001' })])).toBeNull();
    expect(dealOfRegistration(accepted, [])).toBeNull();
    expect(dealOfRegistration(reg({ dealId: 'd_own001' }), [deal({})])).toBeNull();
  });
});

describe('withShownProtection', () => {
  const accepted = reg({ state: 'accepted', dealId: 'd_own001', protectedUntil: '2027-02-25', extendedOn: '2027-01-10' });
  it('keeps the protection and its extension while the deal it became is open', () => {
    expect(withShownProtection(accepted, [deal({})])).toEqual(accepted);
  });
  it('answers none once that deal is won, lost or removed, or is another partner’s', () => {
    const none = { ...accepted, protectedUntil: null, extendedOn: null };
    expect(withShownProtection(accepted, [deal({ status: 'won', closedOn: '2027-01-05' })])).toEqual(none);
    expect(withShownProtection(accepted, [deal({ status: 'lost', closedOn: '2027-01-05' })])).toEqual(none);
    expect(withShownProtection(accepted, [])).toEqual(none);
    expect(withShownProtection(accepted, [deal({ partnerId: 'p_fab001' })])).toEqual(none);
  });
  it('leaves a waiting or declined registration as it is', () => {
    const waiting = reg({});
    expect(withShownProtection(waiting, [])).toEqual(waiting);
  });
});

describe('waitingRegistrations', () => {
  it('keeps the waiting ones, earliest answerBy first', () => {
    const late = reg({ id: 'dr_late01', answerBy: '2026-11-29T09:30:00.000Z' });
    const soon = reg({ id: 'dr_soon01', answerBy: '2026-11-28T09:30:00.000Z' });
    const done = reg({ id: 'dr_done01', state: 'declined', answerBy: '2026-11-27T09:30:00.000Z' });
    expect(waitingRegistrations(book(late, done, soon)).map((r) => r.id)).toEqual(['dr_soon01', 'dr_late01']);
  });
});

describe('waitingForAnswer', () => {
  const partners = { partners: [{ id: 'p_res001', accountId: 'a_lit001' }, { id: 'p_orph01', accountId: 'a_gone01' }], accounts: [{ id: 'a_lit001' }] };
  it('keeps the waiting ones of partner types still in Partners (with their company), earliest answerBy first', () => {
    const late = reg({ id: 'dr_late01', answerBy: '2026-11-29T09:30:00.000Z' });
    const soon = reg({ id: 'dr_soon01', answerBy: '2026-11-28T09:30:00.000Z' });
    const gone = reg({ id: 'dr_gone01', partnerId: 'p_gone01', answerBy: '2026-11-27T09:30:00.000Z' });
    const orphan = reg({ id: 'dr_orph01', partnerId: 'p_orph01' });
    const done = reg({ id: 'dr_done01', state: 'declined' });
    expect(waitingForAnswer(book(late, gone, orphan, done, soon), partners).map((r) => r.id)).toEqual(['dr_soon01', 'dr_late01']);
  });
});

describe('protectionOf', () => {
  const accepted = reg({ state: 'accepted', dealId: 'd_own001', protectedUntil: '2027-02-25' });
  const open = deal({});
  it('runs to the day it says and ends the day after', () => {
    expect(protectionOf(accepted, open, '2027-02-25')).toEqual({ until: '2027-02-25', ended: false, extended: false, canExtend: true });
    expect(protectionOf(accepted, open, '2027-02-26')).toEqual({ until: '2027-02-25', ended: true, extended: false, canExtend: true });
  });
  it('can be extended once', () => {
    const out = protectionOf({ ...accepted, extendedOn: '2027-01-10' }, open, '2027-02-01');
    expect(out).toMatchObject({ extended: true, canExtend: false });
  });
  it('no protection once the deal is won, lost or gone', () => {
    expect(protectionOf(accepted, deal({ status: 'won', closedOn: '2027-01-05' }), '2027-02-01')).toBeNull();
    expect(protectionOf(accepted, deal({ status: 'lost', closedOn: '2027-01-05' }), '2027-02-01')).toBeNull();
    expect(protectionOf(accepted, null, '2027-02-01')).toBeNull();
    expect(protectionOf(accepted, open, '2027-02-01')).not.toBeNull();
  });
  it('is null for a registration that is not accepted', () => {
    expect(protectionOf(reg({}), null, '2027-02-01')).toBeNull();
  });
  it('no protection on a deal that is not the one it became: another partner’s (a deal id edited by hand), or another id', () => {
    expect(protectionOf(accepted, deal({ partnerId: 'p_fab001' }), '2027-02-01')).toBeNull();
    expect(protectionOf(accepted, deal({ id: 'd_tal001' }), '2027-02-01')).toBeNull();
  });
});
