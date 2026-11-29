import { describe, expect, it } from 'vitest';
import { addDays } from '../maps/dates';
import { makeActivity, makePlan, makeReview } from '../maps/test-builders';
import type { JoinedPlan } from '../maps/types';
import type { Deal } from '../deals/types';
import type { DealBook } from '../deals/types';
import type { Registration } from '../deals/registrations';
import { anAccount, aPartner } from '../test-builders';
import type { Partner, PartnerBook } from '../partners/types';
import { QUIET_DAYS, quietPartners, type QuietInput, type QuietMap } from './quiet';

const TODAY = '2026-12-01';
const ago = (days: number) => addDays(TODAY, -days);

const signedPartner = (over: Partial<Partner> = {}): Partner =>
  aPartner({ stage: 'onboarding', step: null, signedDate: '2026-08-01', ...over });
const bookOf = (partners: Partner[], accounts = [anAccount()]): PartnerBook =>
  ({ companyId: 'co_abcdefghij', accounts, partners } as unknown as PartnerBook);
const planWith = (startDate: string, rest: Partial<JoinedPlan> = {}): JoinedPlan => {
  const base = makePlan();
  return { ...base, ...rest, info: { ...base.info, startDate } };
};
const mapOf = (over: Partial<QuietMap> = {}): QuietMap => ({
  mapId: 'map_1', partnerId: 'p_abc123', plan: planWith(ago(100)), lastProgressAt: `${ago(100)}T09:00:00.000Z`, unreadable: false, ...over,
});
const deal = (over: Partial<Deal> = {}): Deal => ({
  id: 'd_abc123', partnerId: 'p_abc123', customer: 'Contoso', customerWebsite: '', name: '', value: null, status: 'open', stage: 'demo',
  stageSince: null, closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null,
  crmId: null, updatedAt: `${ago(120)}T09:00:00.000Z`, updatedBy: 'Someone', ...over,
});
const dealsOf = (deals: Deal[], registrations: Registration[] = []): DealBook =>
  ({ companyId: 'co_abcdefghij', deals, registrations, dealFlows: [], crm: [] } as unknown as DealBook);

const run = (over: Partial<QuietInput> = {}) =>
  quietPartners({ book: bookOf([signedPartner()]), maps: [], deals: null, dealsUnread: false, signedInDesk: {}, today: TODAY, ...over });

describe('quietPartners', () => {
  it('is 90 days', () => expect(QUIET_DAYS).toBe(90));

  it('lists a signed partner with no MAP, no deals and no event', () => {
    expect(run()).toEqual([{
      partnerId: 'p_abc123', accountId: 'a_abc123', name: 'Acme GmbH', partnerType: 'reseller', mapId: null, signedDate: '2026-08-01',
      mapChangedOn: null, lastDealOn: null, lastReviewOn: null, stage: 'onboarding', nextReviewDate: null,
    }]);
  });

  it('carries the partner row’s stage and the MAP’s next review date, for Undo on This week', () => {
    const plan = planWith(ago(100));
    const [line] = run({
      book: bookOf([signedPartner({ stage: 'growth' })]),
      maps: [mapOf({ plan: { ...plan, info: { ...plan.info, nextReviewDate: '2027-01-15' } } })],
    });
    expect(line).toMatchObject({ stage: 'growth', nextReviewDate: '2027-01-15' });
  });

  it('draws the line at exactly 90 days', () => {
    expect(run({ book: bookOf([signedPartner({ signedDate: '2026-09-02' })]) })).toHaveLength(1);
    expect(run({ book: bookOf([signedPartner({ signedDate: '2026-09-03' })]) })).toEqual([]);
  });

  it('counts from the day it was signed in Desk, not the signing date alone', () => {
    const out = run({ book: bookOf([signedPartner({ signedDate: '2025-01-10' })]), signedInDesk: { p_abc123: '2026-10-01T09:00:00Z' } });
    expect(out).toEqual([]);
  });

  it('leaves out an exit, an exited and an unsigned partner', () => {
    expect(run({ book: bookOf([signedPartner({ stage: 'exit' })]) })).toEqual([]);
    expect(run({ book: bookOf([signedPartner({ exitedDate: '2026-11-01' })]) })).toEqual([]);
    expect(run({ book: bookOf([aPartner()]) })).toEqual([]);
  });

  it('reads the MAP: recent activity keeps it off, old everything puts it on', () => {
    const recent = planWith(ago(100), { activities: [makeActivity({ updatedAt: `${ago(30)}T08:00:00.000Z` })] });
    expect(run({ maps: [mapOf({ plan: recent })] })).toEqual([]);
    const old = planWith(ago(100), { activities: [makeActivity({ updatedAt: `${ago(95)}T08:00:00.000Z` })] });
    const out = run({ maps: [mapOf({ plan: old, lastProgressAt: `${ago(97)}T09:00:00.000Z` })] });
    expect(out).toMatchObject([{ mapId: 'map_1', mapChangedOn: ago(95) }]);
  });

  it('leaves out a partner whose MAP could not be read', () => {
    expect(run({ maps: [mapOf({ unreadable: true })] })).toEqual([]);
  });

  it('reads deals and registrations', () => {
    const recentDeal = deal({ updatedAt: `${ago(10)}T09:00:00.000Z` });
    expect(run({ deals: dealsOf([recentDeal]) })).toEqual([]);
    expect(run({ deals: dealsOf([], [{ partnerId: 'p_abc123', registeredOn: ago(10) } as Registration]) })).toEqual([]);
    expect(run({ deals: dealsOf([deal()]) })).toMatchObject([{ lastDealOn: ago(120) }]);
    expect(run({ deals: dealsOf([deal({ updatedAt: null })]) })).toMatchObject([{ lastDealOn: null }]);
    expect(run({ deals: dealsOf([deal({ partnerId: 'p_other1' })]) })).toMatchObject([{ lastDealOn: null }]);
  });

  it('is empty when the Deals file could not be read', () => {
    expect(run({ deals: dealsOf([deal()]), dealsUnread: true })).toEqual([]);
  });

  it('counts a held review but not one in prep', () => {
    const held = planWith(ago(100), { reviews: [makeReview({ state: 'held', heldOn: ago(20) })] });
    expect(run({ maps: [mapOf({ plan: held })] })).toEqual([]);
    const prep = planWith(ago(100), { reviews: [makeReview({ state: 'prep', heldOn: ago(20) })] });
    expect(run({ maps: [mapOf({ plan: prep })] })).toMatchObject([{ lastReviewOn: null }]);
  });

  it('puts the oldest last seen first, then the company name', () => {
    const accounts = [
      anAccount({ id: 'a_one111', company: 'Zeta Ltd' }), anAccount({ id: 'a_two222', company: 'Alpha Ltd' }),
      anAccount({ id: 'a_thr333', company: 'Beta Ltd' }),
    ];
    const partners = [
      signedPartner({ id: 'p_one111', accountId: 'a_one111', signedDate: '2026-06-01' }),
      signedPartner({ id: 'p_two222', accountId: 'a_two222', signedDate: '2026-07-01' }),
      signedPartner({ id: 'p_thr333', accountId: 'a_thr333', signedDate: '2026-07-01' }),
    ];
    expect(run({ book: bookOf(partners, accounts) }).map((l) => l.name)).toEqual(['Zeta Ltd', 'Alpha Ltd', 'Beta Ltd']);
  });
});
