// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reviewPath } from '@/reviews/review-model';
import { build, company, deal, dealBook, PAGE, program, PROGRAM, review, signed, won, withChecks } from './overview-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

const { OverviewView } = await import('./overview-view');
const { ShortList } = await import('./short-list');

const region = (name: string) => screen.getByRole('region', { name });
const reseller = (name: string) => COPY.PARTNER_AS_TYPE(name, PARTNER_TYPE_LABELS.reseller);
const linksOf = (list: HTMLElement) => within(list).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

afterEach(() => vi.restoreAllMocks());

describe('the short lists behind the Overview’s numbers', () => {
  it('opens the partners behind a count below its row, each on the partner type it names', async () => {
    const user = userEvent.setup();
    const rows = [
      signed('c', 'Contoso', { signedDate: '2026-10-05' }),
      signed('f', 'Fabrikam', { signedDate: '2026-11-02', partnerType: 'technology' }),
      signed('t', 'Tailspin'),
    ];
    render(<OverviewView {...PAGE} read={build({ rows })} />);
    const stages = region('Stages');
    const count = within(stages).getByRole('button', { name: 'Signed: 2' });
    expect(count).toHaveAttribute('aria-expanded', 'false');
    expect(count).not.toHaveAttribute('aria-controls');
    expect(within(stages).queryByRole('list')).not.toBeInTheDocument();

    await user.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'true');
    const list = within(stages).getByRole('list', { name: 'Partners behind this number' });
    expect(count).toHaveAttribute('aria-controls', list.id);
    expect(linksOf(list)).toEqual([
      [reseller('Contoso'), '/partners/a_c?type=reseller'],
      [COPY.PARTNER_AS_TYPE('Fabrikam', PARTNER_TYPE_LABELS.technology), '/partners/a_f?type=technology'],
    ]);
    // Right below its row: after the period's name and its numbers, in the same row.
    const row = within(stages).getByText('This quarter').parentElement!;
    expect(row).toContainElement(count);
    expect(row).toContainElement(list);
    expect(count.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The focus stays on the number.
    expect(document.activeElement).toBe(count);

    await user.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'false');
    expect(count).not.toHaveAttribute('aria-controls');
    expect(within(stages).queryByRole('list')).not.toBeInTheDocument();
  });

  it('opens the reviews behind a sum', async () => {
    const user = userEvent.setup();
    const rows = [signed('c', 'Contoso'), signed('f', 'Fabrikam')];
    const reviews = [review('p_c', '2026-10-15', { numbers: won(4, 5) }), review('p_f', '2026-11-02', { numbers: won(3, 1) })];
    render(<OverviewView {...PAGE} read={build({ rows, reviews })} />);
    const block = region('Plan against result');
    const line = within(block).getByRole('row', { name: /^Deals won/ });
    const target = within(line).getByRole('button', { name: 'Deals won, Target: 7, from 2 reviews' });
    const actual = within(line).getByRole('button', { name: 'Deals won, Actual: 6, from 2 reviews' });

    await user.click(target);
    const list = within(block).getByRole('list', { name: 'Reviews behind this number' });
    expect(linksOf(list)).toEqual([
      [`${reseller('Contoso')}${COPY.REVIEW_HELD_ON('15 Oct')}`, reviewPath('map_p_c', 'rv_p_c')],
      [`${reseller('Fabrikam')}${COPY.REVIEW_HELD_ON('2 Nov')}`, reviewPath('map_p_f', 'rv_p_f')],
    ]);
    // In a row of its own, right below the line, as wide as the table.
    expect(line.nextElementSibling).toContainElement(list);
    expect(within(line.nextElementSibling as HTMLElement).getByRole('cell')).toHaveAttribute('colspan', '3');
    // Target and Actual open the same reviews: one list, open for both.
    for (const sum of [target, actual]) {
      expect(sum).toHaveAttribute('aria-expanded', 'true');
      expect(sum).toHaveAttribute('aria-controls', list.id);
    }
    await user.click(actual);
    expect(within(block).queryByRole('list')).not.toBeInTheDocument();
    expect(target).toHaveAttribute('aria-expanded', 'false');

    // The reviews held in the period open below the block's heading.
    const held = within(block).getByRole('button', { name: 'reviews held this quarter: 2' });
    await user.click(held);
    const all = within(block).getByRole('list', { name: 'Reviews behind this number' });
    expect(held).toHaveAttribute('aria-controls', all.id);
    expect(all.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens the deals behind a count', async () => {
    const user = userEvent.setup();
    const rows = [signed('t', 'Tailspin')];
    const deals = dealBook([
      deal('d_1', 'p_t', { customer: 'Northwind', name: 'Cloud move', value: 12000 }),
      deal('d_2', 'p_t', { customer: 'Fourth Coffee' }),
      deal('d_3', 'p_t', { status: 'won', closedOn: '2026-11-02', customer: 'Litware', value: 5000 }),
    ]);
    render(<OverviewView {...PAGE} read={build({ rows, deals })} />);
    const block = region('Deals');
    const open = within(block).getByRole('button', { name: 'Open: 2' });
    await user.click(open);
    const list = within(block).getByRole('list', { name: 'Deals behind this number' });
    expect(open).toHaveAttribute('aria-controls', list.id);
    const lines = within(list).getAllByRole('link');
    expect(lines.map((a) => a.getAttribute('href'))).toEqual(['/partners/a_t?type=reseller', '/partners/a_t?type=reseller']);
    expect(lines[0]).toHaveTextContent(/^Northwind · Cloud move/);
    expect(lines[0]).toHaveTextContent(`${reseller('Tailspin')} · €12,000`);
    expect(lines[1]).toHaveTextContent(/^Fourth Coffee/);
    expect(lines[1]).toHaveTextContent(new RegExp(`${reseller('Tailspin')}$`));
    // Below the row of Open, before the row of what was won and lost in the period.
    expect(list.compareDocumentPosition(within(block).getByText('This quarter')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Won in the period: its own row's list, while Open's stays open.
    const wonCount = within(block).getByRole('button', { name: 'Won: 1' });
    await user.click(wonCount);
    expect(within(block).getAllByRole('list', { name: 'Deals behind this number' })).toHaveLength(2);
    expect(open).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps a long list inside its card', async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 40 }, (_, i) => signed(`s${String(i).padStart(2, '0')}`, `Contoso ${String(i).padStart(2, '0')}`, { signedDate: '2026-10-05' }));
    render(<OverviewView {...PAGE} read={build({ rows })} />);
    const stages = region('Stages');
    await user.click(within(stages).getByRole('button', { name: 'Signed: 40' }));
    const list = within(stages).getByRole('list', { name: 'Partners behind this number' });
    expect(within(list).getAllByRole('link')).toHaveLength(40);
    // Every name wraps rather than widen the card (the page at 375 px is checked end to end).
    for (const link of within(list).getAllByRole('link')) expect(link.firstElementChild).toHaveClass('break-words');
  });

  it('opens a program’s partners in a row right below it, one list at a time', async () => {
    const user = userEvent.setup();
    render(<OverviewView {...PAGE} read={withChecks()} />);
    const block = region('Programs');
    const row = within(block).getByRole('row', { name: /^Reseller · DACH/ });
    const signed90 = within(row).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' });
    const withDeal = within(row).getByRole('button', { name: 'Reseller · DACH, With a deal: 2' });

    await user.click(signed90);
    const below = row.nextElementSibling as HTMLElement;
    const list = within(below).getByRole('list', { name: 'Partners behind this number' });
    expect(within(below).getByRole('cell')).toHaveAttribute('colspan', '4');
    expect(within(list).getAllByRole('link')).toHaveLength(7);
    expect(signed90).toHaveAttribute('aria-controls', list.id);

    // Another number of the same row takes the list over.
    await user.click(withDeal);
    expect(signed90).toHaveAttribute('aria-expanded', 'false');
    expect(withDeal).toHaveAttribute('aria-expanded', 'true');
    expect(linksOf(within(block).getByRole('list', { name: 'Partners behind this number' }))).toEqual([
      [reseller('Litware 1'), '/partners/a_s1?type=reseller'], [reseller('Litware 2'), '/partners/a_s2?type=reseller'],
    ]);
    await user.click(withDeal);
    expect(within(block).queryByRole('list')).not.toBeInTheDocument();
  });

  it('opens a check’s partners or reviews in its row', async () => {
    const user = userEvent.setup();
    render(<OverviewView {...PAGE} read={withChecks()} />);
    const [market, hypothesis] = within(region('To check')).getAllByRole('listitem');
    await user.click(within(market!).getByRole('button', { name: '6 partners' }));
    const partners = within(market!).getByRole('list', { name: 'Partners behind this number' });
    expect(linksOf(partners).map(([name]) => name)).toEqual([1, 2, 3, 4, 5, 6].map((n) => reseller(`Contoso ${n}`)));
    await user.click(within(hypothesis!).getByRole('button', { name: '2 reviews' }));
    const reviews = within(hypothesis!).getByRole('list', { name: 'Reviews behind this number' });
    expect(linksOf(reviews)).toEqual([
      [`${reseller('Fabrikam 7')}${COPY.REVIEW_HELD_ON('15 Oct')}`, reviewPath('map_p_h7', 'rv_p_h7')],
      [`${reseller('Fabrikam 8')}${COPY.REVIEW_HELD_ON('15 Oct')}`, reviewPath('map_p_h8', 'rv_p_h8')],
    ]);
  });

  it('closes when the page is hidden, as Next.js keeps a page it leaves', async () => {
    const user = userEvent.setup();
    const read = withChecks();
    const { rerender } = render(<Activity mode="visible"><OverviewView {...PAGE} read={read} /></Activity>);
    const count = within(region('Programs')).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' });
    await user.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'true');
    rerender(<Activity mode="hidden"><OverviewView {...PAGE} read={read} /></Activity>);
    rerender(<Activity mode="visible"><OverviewView {...PAGE} read={read} /></Activity>);
    expect(within(region('Programs')).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(region('Programs')).queryByRole('list')).not.toBeInTheDocument();
  });

  it('closes when the period changes, as for a new page', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<OverviewView {...PAGE} read={withChecks()} />);
    await user.click(within(region('Programs')).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' }));
    expect(within(region('Programs')).getByRole('list')).toBeInTheDocument();
    rerender(<OverviewView {...PAGE} read={withChecks('last-12-months')} />);
    expect(within(region('Programs')).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(region('Programs')).queryByRole('list')).not.toBeInTheDocument();
  });

  it('names each sum by the reviews behind it, and makes the reached line the number that opens them', async () => {
    const user = userEvent.setup();
    const rows = [signed('c', 'Contoso'), signed('f', 'Fabrikam')];
    const reviews = [review('p_c', '2026-10-15', { numbers: won(0, 0) }), review('p_f', '2026-11-02', { numbers: won(0, 1) })];
    render(<OverviewView {...PAGE} read={build({ rows, reviews })} />);
    const block = region('Plan against result');
    // A sum of 0 with reviews behind it still opens them, and says so.
    expect(within(block).getByRole('button', { name: 'Deals won, Target: 0, from 2 reviews' })).toHaveTextContent(/^0$/);
    // Reached the target: the line itself opens the reviews that reached it.
    const reached = within(block).getByRole('button', { name: 'Reached the target for deals won: 2 of 2 reviews' });
    expect(within(block).queryByRole('button', { name: /^\d+ reviews?$/ })).not.toBeInTheDocument();
    await user.click(reached);
    expect(within(within(block).getByRole('list', { name: 'Reviews behind this number' })).getAllByRole('link')).toHaveLength(2);
  });

  it('shows the reached line as text when no review reached its target', () => {
    const rows = [signed('c', 'Contoso')];
    render(<OverviewView {...PAGE} read={build({ rows, reviews: [review('p_c', '2026-10-15', { numbers: won(4, 1) })] })} />);
    const block = region('Plan against result');
    expect(within(block).getByText('Reached the target for deals won: 0 of 1 review').tagName).toBe('SPAN');
    expect(within(block).queryByRole('button', { name: /^Reached/ })).not.toBeInTheDocument();
  });

  it('keeps a program’s two levels apart when they have the same name', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rows = [signed('a', 'Contoso', { programId: 'pg_1' }), signed('b', 'Fabrikam', { programId: 'pg_1', level: 'pref' })];
    render(<OverviewView {...PAGE} read={build({ rows, programs: [program('pg_1', 'Reseller · DACH', 'DACH', { reg: 'Member', pref: 'Member', prefOn: true })] })} />);
    expect(within(region('Programs')).getAllByRole('button', { name: 'Reseller · DACH, Member: 1' })).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('ShortList', () => {
  it('keeps the dots between a deal’s parts out of what a screen reader reads', () => {
    const read = build({ rows: [signed('t', 'Tailspin')], deals: dealBook([deal('d_1', 'p_t', { customer: 'Northwind', name: 'Cloud move', value: 12000 })]) });
    render(<ShortList id="deals" list={{ kind: 'deals', ids: ['d_1'] }} read={read} />);
    const line = screen.getByRole('link');
    expect(line).toHaveTextContent(`Northwind · Cloud move${reseller('Tailspin')} · €12,000`);
    expect(line).not.toHaveAccessibleName(/·/);
    // The words keep their spaces: only the dot is hidden.
    expect(line).toHaveAccessibleName(/^Northwind Cloud move.* €12,000$/);
  });

  it('shows a deal whose partner is gone without a link, and a deal without a name or value as its customer', () => {
    const read = build({ rows: [signed('t', 'Tailspin')], programs: [PROGRAM], deals: dealBook([deal('d_1', 'p_t'), deal('d_2', 'p_gone', { customer: 'Litware', value: 900 })]) });
    render(<ShortList id="deals" list={{ kind: 'deals', ids: ['d_1', 'd_2'] }} read={read} />);
    const list = screen.getByRole('list', { name: 'Deals behind this number' });
    expect(list).toHaveAttribute('id', 'deals');
    const [first, second] = within(list).getAllByRole('listitem');
    expect(within(first!).getByRole('link')).toHaveTextContent(`Northwind${reseller('Tailspin')}`);
    // A deal opens the partner type it is with.
    expect(within(first!).getByRole('link')).toHaveAttribute('href', '/partners/a_t?type=reseller');
    expect(within(second!).queryByRole('link')).not.toBeInTheDocument();
    expect(second).toHaveTextContent(`Litware${COPY.DEALS_REMOVED_PARTNER} · €900`);
  });

  it('dates a review in the year of the period, with the year only when it differs', () => {
    const read = build({ rows: [company('c', 'Contoso')], period: 'last-12-months' });
    render(<ShortList id="reviews" list={{ kind: 'reviews', refs: [{ mapId: 'm', reviewId: 'r', partnerId: 'p_c', heldOn: '2025-12-02' }] }} read={read} />);
    expect(screen.getByRole('link')).toHaveTextContent(COPY.REVIEW_HELD_ON('2 Dec 2025'));
  });
});
