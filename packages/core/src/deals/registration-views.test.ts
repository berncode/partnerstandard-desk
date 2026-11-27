import { describe, expect, it } from 'vitest';
import { earlierRegistration, sameCustomer } from './registration-views';
import type { Registration } from './registrations';
import type { DealBook } from './types';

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
const book = (...registrations: Registration[]): DealBook => ({ companyId: 'co_test000001', deals: [], registrations });
const LENA = { registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example' };

describe('earlierRegistration', () => {
  it('finds the same person’s waiting registration of the customer', () => {
    const first = reg({});
    expect(earlierRegistration(book(first), LENA)).toBe(first);
  });
  it('finds an accepted one, the earliest', () => {
    const later = reg({ id: 'dr_bbbbbb', state: 'accepted', registeredAt: '2026-11-28T09:30:00.000Z' });
    const early = reg({ id: 'dr_cccccc', state: 'accepted', registeredAt: '2026-11-26T09:30:00.000Z' });
    expect(earlierRegistration(book(later, early), LENA)).toBe(early);
  });
  it('ignores a declined one and another person’s', () => {
    expect(earlierRegistration(book(reg({ state: 'declined' })), LENA)).toBeNull();
    expect(earlierRegistration(book(reg({ registeredById: 'e_benk01' })), LENA)).toBeNull();
  });
});
