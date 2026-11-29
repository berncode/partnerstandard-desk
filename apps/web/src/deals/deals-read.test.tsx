// @vitest-environment jsdom
import { DEFAULT_REGISTRATION_RULES, type PartnerBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/problems/reconnect', () => ({ ReconnectButton: () => null }));
const { LoadProblem } = await import('@/markets/load-problem');
const { dealsPageData } = await import('./deals-read');

const refused = { ok: false as const, error: 'unavailable', message: 'Google could not be reached.' };
const book = {
  companyId: 'co_abcdefghij', accounts: [{ id: 'a_1', company: 'Northwind' }], partners: [{ id: 'p_1', accountId: 'a_1', partnerType: 'reseller' }],
  people: [{ id: 'e_1', accountId: 'a_1', name: 'Lena Ortiz', email: 'lena.ortiz@example.com', role: 'seller' }],
} as unknown as PartnerBook;
const dealsOk = { ok: true as const, value: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [], currency: undefined } };
const dealIssue = { tab: 'Deals', row: 3, message: 'Value isn’t a number' };
const partnerIssue = { tab: 'People', row: 2, message: 'Email isn’t an email' };

/** What the loader draws: the failure when there is one, else the (empty) list's own text. */
function draw(data: ReturnType<typeof dealsPageData>) {
  render(data.ok ? <p>{COPY.DEALS_EMPTY}</p> : <LoadProblem failure={data.failure} partnersFile={data.partnersFile} next="/deals" storage="google" />);
}

describe('dealsPageData', () => {
  it('a refused deals read shows why and never the empty state', () => {
    draw(dealsPageData(refused, { ok: true, value: { value: book, issues: [] } }));
    expect(screen.getByRole('alert')).toHaveTextContent(refused.message);
    expect(screen.queryByText(COPY.DEALS_EMPTY)).not.toBeInTheDocument();
  });

  it('a refused Partner book shows why and never the empty state', () => {
    const data = dealsPageData(dealsOk, refused);
    expect(data).toMatchObject({ ok: false, partnersFile: true });
    draw(data);
    expect(screen.getByRole('alert')).toHaveTextContent(refused.message);
    expect(screen.queryByText(COPY.DEALS_EMPTY)).not.toBeInTheDocument();
  });

  it('with both reads answered gives the deals, no currency as null, and the partners', () => {
    expect(dealsPageData(dealsOk, { ok: true, value: { value: book, issues: [] } })).toEqual({
      ok: true, deals: [], currency: null, partners: [{ id: 'p_1', accountId: 'a_1', company: 'Northwind', partnerType: 'reseller', active: true }],
      dealIssues: [], partnerIssues: [], registrations: [], flows: [], rules: DEFAULT_REGISTRATION_RULES, people: [{ id: 'e_1', name: 'Lena Ortiz' }],
    });
  });

  it('marks a partner type that is at Exit or marked exited as not running', () => {
    const ended = {
      ...book, partners: [
        { id: 'p_1', accountId: 'a_1', partnerType: 'reseller', stage: 'exit', exitedDate: null },
        { id: 'p_2', accountId: 'a_1', partnerType: 'referral', stage: 'onboarding', exitedDate: '2026-10-01' },
        { id: 'p_3', accountId: 'a_1', partnerType: 'technology', stage: 'onboarding', exitedDate: null },
      ],
    } as unknown as PartnerBook;
    const data = dealsPageData(dealsOk, { ok: true, value: { value: ended, issues: [] } });
    expect(data.ok && data.partners.map((p) => [p.id, p.active])).toEqual([['p_1', false], ['p_2', false], ['p_3', true]]);
  });

  it('gives the deal-flow agreements the read answered, for the board’s leads', () => {
    const flow = { id: 'df_aaaaaa', partnerId: 'p_1', registered: 'partner', first_call: null, demo: 'together', negotiation: null, updatedAt: null, updatedBy: '' };
    const deals = { ok: true as const, value: { value: { ...dealsOk.value.value, dealFlows: [flow] }, issues: [] } };
    expect(dealsPageData(deals as never, { ok: true, value: { value: book, issues: [] } })).toMatchObject({ ok: true, flows: [flow] });
  });

  it('gives the registrations and the rules the read answered, and only the people’s names and ids, never their addresses', () => {
    const rules = { protect: 60, extend: 15, answer: 24, conflict: 'case' as const };
    const row = { id: 'dr_a00001' };
    const deals = { ok: true as const, value: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [row], dealFlows: [], crm: [] }, issues: [], rules } };
    const data = dealsPageData(deals as never, { ok: true, value: { value: book, issues: [] } });
    expect(data).toMatchObject({ ok: true, registrations: [row], rules });
    expect(JSON.stringify(data)).not.toContain('example.com');
  });

  it('passes on the rows each file could not read', () => {
    const deals = { ok: true as const, value: { ...dealsOk.value, issues: [dealIssue] } };
    expect(dealsPageData(deals, { ok: true, value: { value: book, issues: [partnerIssue] } })).toMatchObject({
      ok: true, dealIssues: [dealIssue], partnerIssues: [partnerIssue],
    });
  });
});
