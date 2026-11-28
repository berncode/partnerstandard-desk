import { describe, expect, it } from 'vitest';
import { fieldUnit, formatShare, numberLabel, scoreLines } from './review-model';

describe('numberLabel', () => {
  it('names a model number by the method, whatever the category asking', () => {
    expect(numberLabel('sellersAtPartner', 'channel')).toBe('Sellers at the partner');
    expect(numberLabel('categoryNumber', 'channel')).toBe('Active sellers');
    expect(numberLabel('categoryNumber', 'product')).toBe('Customers using the integration');
    expect(numberLabel('integrationUptime', 'product')).toBe('Integration uptime (%)');
    // A number outside its own category's list still has the method's name, not the file's.
    expect(numberLabel('projectsDelivered', 'channel')).toBe('Projects delivered');
    expect(numberLabel('projectsDelivered', null)).toBe('Projects delivered');
  });

  it('names a deal number and Would recommend us by the app', () => {
    expect(numberLabel('dealsWon', 'channel')).toBe('Deals won');
    expect(numberLabel('weBill', null)).toBe('We bill');
    expect(numberLabel('recommend', 'service')).toBe('Would recommend us (0 to 10)');
  });

  it('names the category number of a type of Other by the file, as it has no model to name it', () => {
    expect(numberLabel('categoryNumber', null)).toBe('Number by partner category');
  });
});

describe('scoreLines', () => {
  const values: Record<string, { actual: number | null; target: number | null }> = {
    categoryNumber: { actual: 2, target: 4 }, sellersAtPartner: { actual: 4, target: 5 },
  };
  const valueOf = (key: string) => values[key] ?? { actual: null, target: null };

  it('lists a channel’s numbers, its share among them, then the deals and Would recommend us', () => {
    const lines = scoreLines('channel', valueOf as never);
    expect(lines.map((l) => `${l.kind}:${l.key}`)).toEqual([
      'number:categoryNumber', 'number:sellersAtPartner', 'share:activeSellerRate',
      'number:dealsWon', 'number:weBill', 'number:partnerEarns', 'number:openDeals', 'number:openValue', 'number:recommend',
    ]);
    expect(lines[2]).toEqual({
      kind: 'share', key: 'activeSellerRate', label: 'Active seller rate', hint: 'Active sellers out of sellers at the partner.', actual: 50, target: 80,
    });
  });

  it('a share has none without both numbers, or with a whole of 0', () => {
    const none = scoreLines('channel', ((key: string) => (key === 'categoryNumber' ? { actual: 2, target: null } : { actual: null, target: 0 })) as never);
    expect(none[2]).toMatchObject({ kind: 'share', actual: null, target: null });
  });

  it('Other has no share', () => {
    expect(scoreLines(null, valueOf as never).some((l) => l.kind === 'share')).toBe(false);
  });
});

describe('a number field’s unit and a share’s words', () => {
  it('money with the case’s sign (none without a case), a percent number, or none; a share whole with "%", empty without one', () => {
    expect(fieldUnit('weBill', 'EUR')).toEqual({ kind: 'money', sign: '€' });
    expect(fieldUnit('openValue', null)).toEqual({ kind: 'money', sign: null });
    expect(fieldUnit('integrationUptime', 'EUR')).toEqual({ kind: 'percent' });
    expect(fieldUnit('deliverySatisfaction', null)).toEqual({ kind: 'percent' });
    expect(fieldUnit('dealsWon', 'EUR')).toBeUndefined();
    expect(formatShare(50)).toBe('50%');
    expect(formatShare(0)).toBe('0%');
    expect(formatShare(null)).toBe('');
  });
});
