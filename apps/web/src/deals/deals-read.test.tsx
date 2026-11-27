// @vitest-environment jsdom
import type { PartnerBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/problems/reconnect', () => ({ ReconnectButton: () => null }));
const { LoadProblem } = await import('@/markets/load-problem');
const { dealsPageData } = await import('./deals-read');

const refused = { ok: false as const, error: 'unavailable', message: 'Google could not be reached.' };
const book = { companyId: 'co_abcdefghij', accounts: [{ id: 'a_1', company: 'Northwind' }], partners: [{ id: 'p_1', accountId: 'a_1', partnerType: 'reseller' }] } as unknown as PartnerBook;
const dealsOk = { ok: true as const, value: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [] }, issues: [], currency: undefined } };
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
      ok: true, deals: [], currency: null, partners: [{ id: 'p_1', accountId: 'a_1', company: 'Northwind', partnerType: 'reseller' }],
      dealIssues: [], partnerIssues: [],
    });
  });

  it('passes on the rows each file could not read', () => {
    const deals = { ok: true as const, value: { ...dealsOk.value, issues: [dealIssue] } };
    expect(dealsPageData(deals, { ok: true, value: { value: book, issues: [partnerIssue] } })).toMatchObject({
      ok: true, dealIssues: [dealIssue], partnerIssues: [partnerIssue],
    });
  });
});
