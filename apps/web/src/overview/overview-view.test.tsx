// @vitest-environment jsdom
import type { OverviewRead } from '@partner-desk/commands';
import {
  overviewOf, type Deal, type DealBook, type MarketLink, type OverviewInput, type OverviewMarket, type OverviewPeriod, type OverviewProgram,
  type OverviewReview, type Partner, type PartnerAccount,
} from '@partner-desk/core';
import { anAccount, aPartner, makeReviewNumber, marketLink, sampleBook } from '@partner-desk/core/test-builders';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registration } from '@/deals/registration-fixtures';
import { partnersAddress } from '@/partners/partners-model';

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const { OverviewView } = await import('./overview-view');
const { PeriodSelect } = await import('./period-select');

const TODAY = '2026-11-28';

interface Row { account: PartnerAccount; partner: Partner }
const company = (id: string, name: string, over: Partial<Partner> = {}): Row => ({
  account: anAccount({ id: `a_${id}`, company: name, website: `https://${id}.example` }),
  partner: aPartner({ id: `p_${id}`, accountId: `a_${id}`, ...over }),
});
const signed = (id: string, name: string, over: Partial<Partner> = {}) =>
  company(id, name, { stage: 'growth', step: null, signedDate: '2026-01-15', level: 'reg', ...over });
const review = (partnerId: string, heldOn: string, over: Partial<OverviewReview> = {}): OverviewReview => ({
  mapId: `map_${partnerId}`, partnerId, reviewId: `rv_${partnerId}`, heldOn, numbers: [], hypothesisAnswers: [], currency: 'EUR', caseUnread: false, ...over,
});
const won = (target: number, actual: number) => [makeReviewNumber({ id: 'rn_won', key: 'dealsWon', target, actual })];
const billed = (target: number, actual: number) => [makeReviewNumber({ id: 'rn_bill', key: 'weBill', target, actual })];
const deal = (id: string, partnerId: string, over: Partial<Deal> = {}): Deal => ({
  id, partnerId, customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', closedOn: null,
  broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', updatedAt: null, updatedBy: 'Lena Ortiz', ...over,
});
const dealBook = (deals: Deal[], registrations: DealBook['registrations'] = []): DealBook => ({ companyId: 'co_abcdefghij', deals, registrations });

/** An Overview as the command answers it: the numbers and checks from core, and the names of every partner and deal. */
function build({ rows = [], links = [], ...over }: { rows?: Row[]; links?: MarketLink[] } & Partial<OverviewInput> = {}): OverviewRead {
  const book = sampleBook({
    accounts: rows.map((r) => r.account), partners: rows.map((r) => r.partner), people: [], calls: [], qualifications: [], marketLinks: links,
  });
  const input: OverviewInput = {
    book, deals: null, dealsUnread: false, markets: [], programs: [], reviews: [], closedOn: {}, unreadMaps: 0, today: TODAY, period: 'quarter', ...over,
  };
  return {
    overview: overviewOf(input),
    partners: Object.fromEntries(rows.map((r) => [r.partner.id, { accountId: r.account.id, company: r.account.company, partnerType: r.partner.partnerType }])),
    deals: Object.fromEntries((input.deals?.deals ?? []).map((d) => [d.id, { customer: d.customer, name: d.name, partnerId: d.partnerId, value: d.value }])),
    dealsCurrency: 'EUR',
  };
}

const DACH: OverviewMarket = {
  marketId: 'm_1', displayName: 'DACH Reseller', hypotheses: [{ id: 'h_1', name: 'IT firms with a security practice', status: 'holds' }],
};
const PROGRAM: OverviewProgram = {
  programId: 'pg_1', displayName: 'Reseller · DACH', name: 'DACH resellers', partnerType: 'reseller', levels: { reg: 'Registered', pref: 'Preferred', prefOn: true },
};
const program = (programId: string, displayName: string, name: string, levels: OverviewProgram['levels'], partnerType: OverviewProgram['partnerType'] = 'reseller'): OverviewProgram =>
  ({ programId, displayName, name, partnerType, levels });

/**
 * Every check fires: six partners of DACH Reseller at Qualification and none signed (1); two reviews in the period say its
 * hypothesis doesn't hold (2); seven resellers of Reseller · DACH signed in January, two with a deal (3); four of their
 * reviews in the period with a deals won target, three below it (4).
 */
function withChecks(period: OverviewPeriod = 'quarter', heldOn = '2026-10-15'): OverviewRead {
  const reached = [1, 2, 3, 4, 5, 6].map((n) => company(`q${n}`, `Contoso ${n}`, { step: 'qualification' }));
  const doubters = [7, 8].map((n) => company(`h${n}`, `Fabrikam ${n}`));
  const sellers = [1, 2, 3, 4, 5, 6, 7].map((n) => signed(`s${n}`, `Litware ${n}`, { programId: 'pg_1' }));
  const links = [
    ...reached.map((r, i) => marketLink({ id: `l_q${i}`, partnerId: r.partner.id, marketId: 'm_1' })),
    ...doubters.map((r, i) => marketLink({ id: `l_h${i}`, partnerId: r.partner.id, marketId: 'm_1', hypothesisId: 'h_1' })),
  ];
  const doesntHold = { hypothesisAnswers: [{ hypothesisId: 'h_1', answer: 'doesnt_hold' as const }] };
  const reviews = [
    ...doubters.map((r) => review(r.partner.id, heldOn, doesntHold)),
    ...sellers.slice(0, 4).map((r, i) => review(r.partner.id, heldOn, { numbers: won(4, i === 0 ? 5 : 2) })),
  ];
  return build({
    rows: [...reached, ...doubters, ...sellers], links, markets: [DACH], programs: [PROGRAM], reviews, period,
    deals: dealBook([deal('d_1', 'p_s1'), deal('d_2', 'p_s2')]),
  });
}

const region = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  router.replace.mockReset();
});

describe('OverviewView', () => {
  it('shows the blocks in order', () => {
    render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'To check', 'Stages', 'Markets', 'Programs', 'Plan against result', 'Deals',
    ]);
  });

  it('shows a check’s row in the owner’s words', () => {
    render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    const checks = within(region('To check'));
    expect(checks.getByText('DACH Reseller: 6 partners reached Qualification, none signed.')).toBeInTheDocument();
    expect(checks.getByText('Check the market\'s partner hypotheses.')).toBeInTheDocument();
    expect(checks.getByText('DACH Reseller, hypothesis \'IT firms with a security practice\': 2 reviews this quarter say it doesn\'t hold.')).toBeInTheDocument();
    expect(checks.getByText('Check the hypothesis.')).toBeInTheDocument();
    expect(checks.getByText('Reseller · DACH: 2 of 7 partners signed over 90 days ago have a deal.')).toBeInTheDocument();
    expect(checks.getByText('Check the bar for signing and what onboarding asks for.')).toBeInTheDocument();
    expect(checks.getByText('Reseller · DACH: 3 of 4 reviews this quarter won fewer deals than their target.')).toBeInTheDocument();
    expect(checks.getByText('Check the business case\'s assumptions or the program\'s offer.')).toBeInTheDocument();
    // In the order 1 to 4, each with how many partners or reviews are behind it.
    expect(checks.getAllByRole('listitem').map((li) => within(li).getByRole('button').getAttribute('aria-label'))).toEqual([
      '6 partners', '2 reviews', '5 partners', '3 reviews',
    ]);
  });

  it('opens the market or the program a check is about from its row', () => {
    render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    const [market, hypothesis, signedNoDeal, belowTarget] = within(region('To check')).getAllByRole('listitem');
    const toMarket = within(market!).getByRole('link', { name: 'Open DACH Reseller' });
    expect(toMarket).toHaveAttribute('href', '/markets/m_1');
    expect(toMarket).toHaveTextContent('DACH Reseller ›');
    expect(within(hypothesis!).getByRole('link', { name: 'Open DACH Reseller' })).toHaveAttribute('href', '/markets/m_1');
    const toProgram = within(signedNoDeal!).getByRole('link', { name: 'Open Reseller · DACH' });
    expect(toProgram).toHaveAttribute('href', '/programs/pg_1/why');
    expect(toProgram).toHaveTextContent('Reseller · DACH ›');
    expect(within(belowTarget!).getByRole('link', { name: 'Open Reseller · DACH' })).toHaveAttribute('href', '/programs/pg_1/why');
  });

  it('says the period in the check rows', () => {
    const { unmount } = render(<OverviewView read={withChecks('last-quarter', '2026-08-15')} timeZone="Europe/Vienna" />);
    expect(screen.getByText('DACH Reseller, hypothesis \'IT firms with a security practice\': 2 reviews last quarter say it doesn\'t hold.')).toBeInTheDocument();
    expect(screen.getByText('Reseller · DACH: 3 of 4 reviews last quarter won fewer deals than their target.')).toBeInTheDocument();
    unmount();
    render(<OverviewView read={withChecks('last-12-months', '2026-08-15')} timeZone="Europe/Vienna" />);
    expect(screen.getByText('DACH Reseller, hypothesis \'IT firms with a security practice\': 2 reviews in the last 12 months say it doesn\'t hold.')).toBeInTheDocument();
    expect(screen.getByText('Reseller · DACH: 3 of 4 reviews in the last 12 months won fewer deals than their target.')).toBeInTheDocument();
  });

  it('says the period before what happened in it', () => {
    const { unmount } = render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    expect(within(region('Stages')).getByText('This quarter')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByRole('button', { name: 'reviews held this quarter: 6' })).toBeInTheDocument();
    unmount();
    const { unmount: again } = render(<OverviewView read={withChecks('last-quarter', '2026-08-15')} timeZone="Europe/Vienna" />);
    expect(within(region('Stages')).getByText('Last quarter')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByRole('button', { name: 'reviews held last quarter: 6' })).toBeInTheDocument();
    again();
    render(<OverviewView read={withChecks('last-12-months', '2026-08-15')} timeZone="Europe/Vienna" />);
    expect(within(region('Deals')).getByText('In the last 12 months')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByRole('button', { name: 'reviews held in the last 12 months: 6' })).toBeInTheDocument();
  });

  it('hides To check without markets and programs, and says when nothing is to check', () => {
    const { unmount } = render(<OverviewView read={build({ rows: [company('c1', 'Contoso')] })} timeZone="Europe/Vienna" />);
    expect(screen.queryByRole('heading', { name: 'To check' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Stages' })).toBeInTheDocument();
    unmount();
    const { unmount: again } = render(<OverviewView read={build({ markets: [DACH] })} timeZone="Europe/Vienna" />);
    expect(within(region('To check')).getByText('Nothing to check right now.')).toBeInTheDocument();
    again();
    render(<OverviewView read={build({ programs: [PROGRAM] })} timeZone="Europe/Vienna" />);
    expect(within(region('To check')).getByText('Nothing to check right now.')).toBeInTheDocument();
  });

  it('links a step’s count into Partners', () => {
    render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    const row = within(region('Markets')).getByRole('row', { name: /^DACH Reseller/ });
    expect(within(row).getByRole('link', { name: 'DACH Reseller' })).toHaveAttribute('href', '/markets/m_1');
    expect(within(row).getByRole('link', { name: 'DACH Reseller, Qualification: 6' }))
      .toHaveAttribute('href', partnersAddress({ view: 'potential', stage: 'qualification', market: 'm_1' }));
    expect(within(row).getByRole('link', { name: 'DACH Reseller, Researched: 2' }))
      .toHaveAttribute('href', partnersAddress({ view: 'potential', stage: 'researched', market: 'm_1' }));
    // A count of 0 is plain text: Discovery call, MAP, Signed and Closed.
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['2', '0', '6', '0', '0', '0']);
    expect(within(row).getAllByRole('link')).toHaveLength(3);
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();

    const stages = within(region('Stages'));
    expect(stages.getByRole('link', { name: 'Recruitment: 8' })).toHaveAttribute('href', partnersAddress({ view: 'potential' }));
    expect(stages.getByRole('link', { name: 'Qualification: 6' })).toHaveAttribute('href', partnersAddress({ view: 'potential', stage: 'qualification' }));
    expect(stages.getByRole('link', { name: 'Growth: 7' })).toHaveAttribute('href', partnersAddress({ view: 'active', stage: 'growth' }));
    expect(stages.queryByRole('link', { name: /^Onboarding/ })).not.toBeInTheDocument();
  });

  it('opens nothing yet for a count Partners cannot filter, but says whether it is open', async () => {
    const user = userEvent.setup();
    render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    const signed90 = within(region('Programs')).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' });
    expect(signed90).toHaveAttribute('aria-expanded', 'false');
    await user.click(signed90);
    expect(signed90).toHaveAttribute('aria-expanded', 'true');
    await user.click(signed90);
    expect(signed90).toHaveAttribute('aria-expanded', 'false');
    expect(within(region('Programs')).getByRole('link', { name: 'Reseller · DACH' })).toHaveAttribute('href', '/programs/pg_1/why');
  });

  it('shows a program’s own level names, and one level when Preferred is off', () => {
    const rows = [
      signed('a1', 'Contoso', { programId: 'pg_a' }), signed('a2', 'Fabrikam', { programId: 'pg_a' }), signed('a3', 'Tailspin', { programId: 'pg_a', level: 'pref' }),
      signed('b1', 'Litware', { programId: 'pg_b', partnerType: 'referral' }),
    ];
    const programs = [
      program('pg_a', 'Reseller · DACH', 'DACH', { reg: 'Member', pref: 'Gold', prefOn: true }),
      program('pg_b', 'Referral · Nordics', 'Nordics', { reg: 'Partner', pref: 'Preferred', prefOn: false }, 'referral'),
      program('pg_c', 'Reseller · Nordics', '', null),
    ];
    render(<OverviewView read={build({ rows, programs })} timeZone="Europe/Vienna" />);
    const block = within(region('Programs'));
    const dach = within(block.getByRole('row', { name: /^Reseller · DACH/ }));
    expect(dach.getByRole('button', { name: 'Reseller · DACH, Member: 2' })).toBeInTheDocument();
    expect(dach.getByRole('button', { name: 'Reseller · DACH, Gold: 1' })).toBeInTheDocument();
    const nordics = within(block.getByRole('row', { name: /^Referral · Nordics/ }));
    expect(nordics.getByText('Partner')).toBeInTheDocument();
    expect(nordics.queryByText('Preferred')).not.toBeInTheDocument();
    // A program whose file could not be read: the usual names, and the block says so.
    const unread = within(block.getByRole('row', { name: /^Reseller · Nordics/ }));
    expect(unread.getByText('Registered')).toBeInTheDocument();
    expect(unread.getByText('Preferred')).toBeInTheDocument();
    expect(block.getByText('1 program could not be read. Its levels show as Registered and Preferred.')).toBeInTheDocument();
    expect(block.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Program', 'Partners per level', 'Signed 90+ days', 'With a deal']);
  });

  it('tells two programs with the same label apart', () => {
    const programs = [
      program('pg_n', 'Reseller · DACH', 'North resellers', PROGRAM.levels),
      program('pg_s', 'Reseller · DACH', 'South resellers', PROGRAM.levels),
    ];
    render(<OverviewView read={build({ programs })} timeZone="Europe/Vienna" />);
    const block = within(region('Programs'));
    expect(block.getByRole('link', { name: 'Reseller · DACH · North resellers' })).toHaveAttribute('href', '/programs/pg_n/why');
    expect(block.getByRole('link', { name: 'Reseller · DACH · South resellers' })).toHaveAttribute('href', '/programs/pg_s/why');
  });

  it('shows a line per currency', () => {
    const rows = [signed('e', 'Contoso'), signed('u', 'Northwind'), signed('n', 'Tailspin')];
    const reviews = [
      review('p_e', '2026-10-15', { currency: 'EUR', numbers: billed(120000, 86000) }),
      review('p_u', '2026-10-16', { currency: 'USD', numbers: billed(50000, 40000) }),
      review('p_n', '2026-10-17', { currency: null, numbers: billed(1000, 900) }),
    ];
    render(<OverviewView read={build({ rows, reviews })} timeZone="Europe/Vienna" />);
    const block = within(region('Plan against result'));
    expect(block.getAllByRole('row', { name: /^What we bill/ }).map((row) => within(row).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['€120,000', '€86,000'], ['$50,000', '$40,000'], ['1,000', '900'],
    ]);
    expect(block.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Number', 'Target', 'Actual']);
  });

  it('adds up deals won and says how many reviews reached their target, per program when there are two', () => {
    render(<OverviewView read={withChecks()} timeZone="Europe/Vienna" />);
    const block = within(region('Plan against result'));
    const [all, ...rest] = block.getAllByRole('row', { name: /^Deals won/ });
    expect(within(all!).getAllByRole('cell').map((c) => c.textContent)).toEqual(['16', '11']);
    expect(block.getByText('Reached the target for deals won: 1 of 4 reviews')).toBeInTheDocument();
    // The reviews of Reseller · DACH, and of the partners in no program (their reviews have no numbers).
    expect(block.getByRole('rowheader', { name: 'Reseller · DACH' })).toBeInTheDocument();
    expect(rest.map((row) => within(row).getAllByRole('cell').map((c) => c.textContent))).toEqual([['16', '11']]);
  });

  it('shows the deals with their values', () => {
    const rows = [signed('t', 'Tailspin'), company('l', 'Litware')];
    const deals = dealBook([
      deal('d_1', 'p_t', { value: 12000 }), deal('d_2', 'p_t'),
      deal('d_3', 'p_t', { status: 'won', closedOn: '2026-11-02', value: 5000 }), deal('d_4', 'p_t', { status: 'won', closedOn: '2026-05-02', value: 1 }),
      deal('d_5', 'p_t', { status: 'lost', closedOn: '2026-10-20' }),
    ], [registration({ partnerId: 'p_t' })]);
    render(<OverviewView read={build({ rows, deals })} timeZone="Europe/Vienna" />);
    const block = within(region('Deals'));
    expect(block.getByRole('button', { name: 'Open: 2' })).toBeInTheDocument();
    expect(block.getByText('€12,000')).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Won: 1' })).toBeInTheDocument();
    expect(block.getByText('€5,000')).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Lost: 1' })).toBeInTheDocument();
    expect(block.getByRole('link', { name: 'Waiting for your answer: 1' })).toHaveAttribute('href', '/deals');
  });

  it('says what could not be read', () => {
    const rows = [signed('c', 'Contoso', { programId: 'pg_c' })];
    const read = build({
      rows, unreadMaps: 2, markets: [{ ...DACH, hypotheses: null }], programs: [program('pg_c', 'Reseller · Nordics', '', null)],
      reviews: [review('p_c', '2026-10-15', { currency: null, caseUnread: true, numbers: billed(10, 5) })], dealsUnread: true,
    });
    render(<OverviewView read={read} timeZone="Europe/Vienna" />);
    expect(within(region('Plan against result')).getByText('2 plans could not be read. Their reviews are not counted.')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByText('The business case of 1 review could not be read. Its money is not counted.')).toBeInTheDocument();
    expect(within(region('Markets')).getByText('1 market could not be read. Its partner hypotheses are not checked.')).toBeInTheDocument();
    expect(within(region('Programs')).getByText('1 program could not be read. Its levels show as Registered and Preferred.')).toBeInTheDocument();
    expect(within(region('Deals')).getByText('The deals list could not be read. Its deals are not counted.')).toBeInTheDocument();
    expect(within(region('Deals')).queryByText('No deals on the list yet.')).not.toBeInTheDocument();
    // Their plural forms.
    expect(screen.queryByText(/^1 plans/)).not.toBeInTheDocument();
  });

  it('shows the empty lines', () => {
    render(<OverviewView read={build()} timeZone="Europe/Vienna" />);
    expect(within(region('Markets')).getByText('No markets yet.')).toBeInTheDocument();
    expect(within(region('Programs')).getByText('No programs yet.')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByText('No business review was held in this period.')).toBeInTheDocument();
    expect(within(region('Deals')).getByText('No deals on the list yet.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'To check' })).not.toBeInTheDocument();
    // Without a Partners file, nothing is counted yet: the page says so and links to Partners.
    expect(screen.getByText('Nothing here yet. Add your partners, and the Overview counts them.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Partners' })).toHaveAttribute('href', '/partners');
  });

  it('says there are no programs yet above the partners in none', () => {
    render(<OverviewView read={build({ rows: [signed('c', 'Contoso')] })} timeZone="Europe/Vienna" />);
    const block = within(region('Programs'));
    expect(block.getByText('No programs yet.')).toBeInTheDocument();
    const none = within(block.getByRole('row', { name: /^No program/ }));
    expect(none.getByRole('button', { name: 'No program, Partners per level: 1' })).toBeInTheDocument();
    expect(screen.queryByText('Nothing here yet. Add your partners, and the Overview counts them.')).not.toBeInTheDocument();
  });
});

describe('PeriodSelect', () => {
  it('changes the period through the address', async () => {
    const user = userEvent.setup();
    render(<PeriodSelect period="quarter" />);
    const select = screen.getByRole('combobox', { name: 'Period' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['This quarter', 'Last quarter', 'Last 12 months']);
    expect(select).toHaveValue('quarter');
    await user.selectOptions(select, 'Last quarter');
    expect(router.replace).toHaveBeenCalledWith('/overview?period=last-quarter');
    await user.selectOptions(select, 'This quarter');
    expect(router.replace).toHaveBeenLastCalledWith('/overview');
  });

  it('keeps its focus, and follows the address, when the page reads the new period', () => {
    const { rerender } = render(<PeriodSelect period="quarter" />);
    const select = screen.getByRole('combobox', { name: 'Period' });
    select.focus();
    rerender(<PeriodSelect period="last-quarter" />);
    expect(screen.getByRole('combobox', { name: 'Period' })).toBe(select);
    expect(document.activeElement).toBe(select);
    expect(select).toHaveValue('last-quarter');
  });
});
