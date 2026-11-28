// @vitest-environment jsdom
import type { ReviewRead } from '@partner-desk/commands';
import type { SellerLine } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { OPERATING_MODELS } from '@partner-desk/method';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { reviewRead } from '@/test/review-fixtures';
import { ReviewContext } from './review-context';
import { SellersList } from './sellers-list';

afterEach(cleanup);

const line = (over: Partial<SellerLine> = {}): SellerLine => ({
  personId: 'e_lena01', name: 'Lena Ortiz', activeSeller: true, registered: 0, open: [], won: [], lost: [], ...over,
});
const LIVE = (lines: SellerLine[]): ReviewRead['sellers'] => ({ kind: 'live', company: 'Litware Group', lines });

function show(sellers: ReviewRead['sellers'], partnerHref: string | null = '/partners/a_lit001?type=reseller') {
  const value = { read: reviewRead(undefined, undefined, { sellers }), partnerHref } as never;
  return render(<ReviewContext value={value}><SellersList /></ReviewContext>);
}
const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('the sellers of a channel review', () => {
  it('the heading, each seller’s line, and the link to People', () => {
    show(LIVE([
      line({ registered: 2, open: ['demo'] }),
      line({ personId: 'e_benk01', name: 'Ben Kim' }),
      line({ personId: 'e_samlee', name: 'Sam Lee', activeSeller: false, won: ['2026-10-10'] }),
    ]));
    expect(screen.getByRole('heading', { name: 'Sellers at Litware Group · 3 named' })).toBeInTheDocument();
    expect(rows()).toEqual([
      'Lena Ortiz · Active seller · registered 2 deals, owns 1 open deal (Demo)',
      'Ben Kim · Active seller · no deal in this period',
      'Sam Lee · owns 1 deal won on 10 Oct 2026',
    ]);
    expect(screen.getByText('Lena Ortiz')).toHaveClass('font-medium');
    expect(screen.getByRole('link', { name: 'Change on People' })).toHaveAttribute('href', '/partners/a_lit001?type=reseller');
  });

  it('two won say the last day; one registered says deal; lost the same as won; stages by name', () => {
    show(LIVE([
      line({ won: ['2026-10-10', '2026-09-01'] }),
      line({ personId: 'e_b', name: 'Ben Kim', registered: 1, lost: ['2026-09-15'], open: ['first_call', 'negotiation'] }),
    ]));
    expect(rows()).toEqual([
      'Lena Ortiz · Active seller · owns 2 deals won, the last on 10 Oct 2026',
      'Ben Kim · Active seller · registered 1 deal, owns 2 open deals (First call, Negotiation), owns 1 deal lost on 15 Sep 2026',
    ]);
  });

  it('the help line: the method’s definition and the Hub link', () => {
    show(LIVE([line()]));
    const channel = OPERATING_MODELS.channel.scorecard[0]!;
    expect(screen.getByText(channel.definition)).toBeInTheDocument();
    expect(screen.getByText(COPY.REVIEW_SELLERS_HELP)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.GUIDE_HUB })).toHaveAttribute('href', channel.hub);
    expect(channel.hub).toMatch(/\/glossary\/active-seller$/);
  });

  it('no value of a deal anywhere', () => {
    const { container } = show(LIVE([line({ open: ['demo'] })]));
    expect(container).not.toHaveTextContent(/[€$]|\d,\d{3}/);
  });

  it('unavailable: one line, no seller; none named: its line; null: nothing', () => {
    const view = show({ kind: 'unavailable' });
    expect(screen.getByText(COPY.REVIEW_SELLERS_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(COPY.REVIEW_SELLER_NOTHING)).toBeNull();
    view.unmount();
    const none = show(LIVE([]));
    expect(screen.getByText(COPY.REVIEW_SELLERS_NONE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change on People' })).toBeInTheDocument();
    none.unmount();
    const nothing = show(null);
    expect(nothing.container).toBeEmptyDOMElement();
  });

  it('without a partner page there is no link', () => {
    show(LIVE([line()]), null);
    expect(screen.queryByRole('link', { name: 'Change on People' })).toBeNull();
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1);
  });
});
