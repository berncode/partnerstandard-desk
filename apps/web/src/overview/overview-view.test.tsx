// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registration } from '@/deals/registration-fixtures';
import { partnersAddress } from '@/partners/partners-model';
import { billed, build, company, crmSample, DACH, deal, dealBook, PAGE, program, PROGRAM, review, signed, withChecks, won } from './overview-fixtures';

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const { OverviewView } = await import('./overview-view');
const { PeriodSelect } = await import('./period-select');

const region = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  router.replace.mockReset();
});

describe('OverviewView', () => {
  it('shows the blocks in order', () => {
    render(<OverviewView {...PAGE} read={withChecks()} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'To check', 'Stages', 'Markets', 'Programs', 'Plan against result', 'Deals',
    ]);
  });

  it('shows the connected CRM’s block beside Deals, and without a CRM one line to connect it', () => {
    const { unmount } = render(<OverviewView {...PAGE} read={crmSample()} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Stages', 'Markets', 'Programs', 'Plan against result', 'Deals', 'In HubSpot',
    ]);
    // Deals and the CRM's block side by side: Plan against result takes the whole row above them.
    expect(region('Plan against result')).toHaveClass('lg:col-span-2');
    expect(region('Deals')).not.toHaveClass('lg:col-span-2');
    expect(region('In HubSpot')).not.toHaveClass('lg:col-span-2');
    expect(within(region('In HubSpot')).getByRole('row', { name: /^Won in HubSpot/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Connect your CRM to see the share partners bring.' })).not.toBeInTheDocument();
    unmount();

    render(<OverviewView {...PAGE} read={withChecks()} />);
    expect(screen.getByRole('link', { name: 'Connect your CRM to see the share partners bring.' })).toHaveAttribute('href', '/integrations#crm');
    expect(region('Plan against result')).not.toHaveClass('lg:col-span-2');
  });

  it('shows a check’s row in the owner’s words', () => {
    render(<OverviewView {...PAGE} read={withChecks()} />);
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

  it('describes a check’s number by its row’s sentence', () => {
    render(<OverviewView {...PAGE} read={withChecks()} />);
    const [market, , , belowTarget] = within(region('To check')).getAllByRole('listitem');
    expect(within(market!).getByRole('button', { name: '6 partners' })).toHaveAccessibleDescription('DACH Reseller: 6 partners reached Qualification, none signed.');
    expect(within(belowTarget!).getByRole('button', { name: '3 reviews' }))
      .toHaveAccessibleDescription('Reseller · DACH: 3 of 4 reviews this quarter won fewer deals than their target.');
  });

  it('opens the market or the program a check is about from its row', () => {
    render(<OverviewView {...PAGE} read={withChecks()} />);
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
    const { unmount } = render(<OverviewView {...PAGE} read={withChecks('last-quarter', '2026-08-15')} />);
    expect(screen.getByText('DACH Reseller, hypothesis \'IT firms with a security practice\': 2 reviews last quarter say it doesn\'t hold.')).toBeInTheDocument();
    expect(screen.getByText('Reseller · DACH: 3 of 4 reviews last quarter won fewer deals than their target.')).toBeInTheDocument();
    unmount();
    render(<OverviewView {...PAGE} read={withChecks('last-12-months', '2026-08-15')} />);
    expect(screen.getByText('DACH Reseller, hypothesis \'IT firms with a security practice\': 2 reviews in the last 12 months say it doesn\'t hold.')).toBeInTheDocument();
    expect(screen.getByText('Reseller · DACH: 3 of 4 reviews in the last 12 months won fewer deals than their target.')).toBeInTheDocument();
  });

  it('says the period before what happened in it', () => {
    const { unmount } = render(<OverviewView {...PAGE} read={withChecks()} />);
    expect(within(region('Stages')).getByText('This quarter')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByRole('button', { name: 'reviews held this quarter: 6' })).toBeInTheDocument();
    unmount();
    const { unmount: again } = render(<OverviewView {...PAGE} read={withChecks('last-quarter', '2026-08-15')} />);
    expect(within(region('Stages')).getByText('Last quarter')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByRole('button', { name: 'reviews held last quarter: 6' })).toBeInTheDocument();
    again();
    render(<OverviewView {...PAGE} read={withChecks('last-12-months', '2026-08-15')} />);
    expect(within(region('Deals')).getByText('In the last 12 months')).toBeInTheDocument();
    expect(within(region('Plan against result')).getByRole('button', { name: 'reviews held in the last 12 months: 6' })).toBeInTheDocument();
  });

  describe('the check for partners with no activity for 90 days', () => {
    const quiet = () => build({ rows: [signed('q1', 'Contoso'), signed('q2', 'Fabrikam'), signed('q3', 'Litware')], quiet: ['p_q1', 'p_q2'] });

    it('shows its row after the four: what Desk sees, what to check, the number and the link to Partners', async () => {
      render(<OverviewView {...PAGE} read={quiet()} />);
      const checks = within(region('To check'));
      expect(checks.getByText('2 partners with no activity for 90 days')).toBeInTheDocument();
      expect(checks.getByText('Pick one step for each on This week.')).toBeInTheDocument();
      const [row] = checks.getAllByRole('listitem');
      const count = within(row!).getByRole('button', { name: '2 partners' });
      expect(count).toHaveAccessibleDescription('2 partners with no activity for 90 days');
      const link = within(row!).getByRole('link', { name: 'Open Partners' });
      expect(link).toHaveAttribute('href', '/partners?view=active&activity=none');
      expect(link).toHaveAttribute('href', partnersAddress({ view: 'active', activity: 'none' }));
    });

    it('opens the two partners behind its number', async () => {
      const user = userEvent.setup();
      render(<OverviewView {...PAGE} read={quiet()} />);
      const [row] = within(region('To check')).getAllByRole('listitem');
      await user.click(within(row!).getByRole('button', { name: '2 partners' }));
      expect(within(row!).getByRole('link', { name: /Contoso/ })).toBeInTheDocument();
      expect(within(row!).getByRole('link', { name: /Fabrikam/ })).toBeInTheDocument();
      expect(within(row!).queryByRole('link', { name: /Litware/ })).not.toBeInTheDocument();
    });

    it('comes after the four checks', () => {
      render(<OverviewView {...PAGE} read={withChecks('quarter', '2026-10-15', ['p_s1', 'p_s2'])} />);
      expect(within(region('To check')).getAllByRole('listitem').map((li) => within(li).getByRole('button').getAttribute('aria-label'))).toEqual([
        '6 partners', '2 reviews', '5 partners', '3 reviews', '2 partners',
      ]);
    });

    it('shows To check for a company with no market and no program', () => {
      render(<OverviewView {...PAGE} read={quiet()} />);
      expect(screen.getByRole('heading', { name: 'To check' })).toBeInTheDocument();
      expect(within(region('To check')).queryByText('Nothing to check right now.')).not.toBeInTheDocument();
    });
  });

  it('hides To check without markets and programs, and says when nothing is to check', () => {
    const { unmount } = render(<OverviewView {...PAGE} read={build({ rows: [company('c1', 'Contoso')] })} />);
    expect(screen.queryByRole('heading', { name: 'To check' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Stages' })).toBeInTheDocument();
    unmount();
    const { unmount: again } = render(<OverviewView {...PAGE} read={build({ markets: [DACH] })} />);
    expect(within(region('To check')).getByText('Nothing to check right now.')).toBeInTheDocument();
    again();
    render(<OverviewView {...PAGE} read={build({ programs: [PROGRAM] })} />);
    expect(within(region('To check')).getByText('Nothing to check right now.')).toBeInTheDocument();
  });

  it('links a step’s count into Partners', () => {
    render(<OverviewView {...PAGE} read={withChecks()} />);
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

  it('counts the partners at Exit not yet marked exited, linked into Partners', () => {
    const rows = [signed('x1', 'Contoso', { stage: 'exit' }), signed('x2', 'Northwind', { stage: 'exit', exitedDate: '2026-06-01' })];
    render(<OverviewView {...PAGE} read={build({ rows })} />);
    const stages = within(region('Stages'));
    expect(stages.getByRole('link', { name: 'Exit: 1' })).toHaveAttribute('href', partnersAddress({ view: 'active', stage: 'exit' }));
    // After Expansion, on the same row.
    const row = stages.getByRole('link', { name: 'Exit: 1' }).closest('dl')!;
    expect(within(row).getAllByRole('term').map((t) => t.textContent)).toEqual(['Onboarding', 'Growth', 'Expansion', 'Exit']);
  });

  it('opens the partners behind a count Partners cannot filter, and says whether they are open', async () => {
    const user = userEvent.setup();
    render(<OverviewView {...PAGE} read={withChecks()} />);
    const signed90 = within(region('Programs')).getByRole('button', { name: 'Reseller · DACH, Signed 90+ days: 7' });
    expect(signed90).toHaveAttribute('aria-expanded', 'false');
    await user.click(signed90);
    expect(signed90).toHaveAttribute('aria-expanded', 'true');
    expect(within(region('Programs')).getByRole('list', { name: 'Partners behind this number' })).toBeInTheDocument();
    await user.click(signed90);
    expect(signed90).toHaveAttribute('aria-expanded', 'false');
    expect(within(region('Programs')).queryByRole('list')).not.toBeInTheDocument();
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
    render(<OverviewView {...PAGE} read={build({ rows, programs })} />);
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
    render(<OverviewView {...PAGE} read={build({ programs })} />);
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
    render(<OverviewView {...PAGE} read={build({ rows, reviews })} />);
    const block = within(region('Plan against result'));
    expect(block.getAllByRole('row', { name: /^What we bill/ }).map((row) => within(row).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['€120,000', '€86,000'], ['$50,000', '$40,000'], ['1,000', '900'],
    ]);
    expect(block.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Number', 'Target', 'Actual']);
  });

  it('adds up deals won and says how many reviews reached their target, per program when two have numbers', () => {
    const rows = [
      signed('s1', 'Contoso', { programId: 'pg_1' }), signed('s2', 'Fabrikam', { programId: 'pg_1' }),
      signed('n1', 'Litware', { programId: 'pg_2', partnerType: 'referral' }),
    ];
    const programs = [PROGRAM, program('pg_2', 'Referral · Nordics', 'Nordics resellers', PROGRAM.levels, 'referral')];
    const reviews = [
      review('p_s1', '2026-10-15', { numbers: won(4, 5) }), review('p_s2', '2026-10-16', { numbers: won(4, 2) }),
      review('p_n1', '2026-10-17', { numbers: won(3, 1) }),
    ];
    render(<OverviewView {...PAGE} read={build({ rows, programs, reviews })} />);
    const block = within(region('Plan against result'));
    const [all, ...rest] = block.getAllByRole('row', { name: /^Deals won/ });
    expect(within(all!).getAllByRole('cell').map((c) => c.textContent)).toEqual(['11', '8']);
    expect(block.getByText('Reached the target for deals won: 1 of 3 reviews')).toBeInTheDocument();
    // Each group's heading, then its own line.
    expect(block.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Deals won', 'Reseller · DACH', 'Deals won', 'Referral · Nordics', 'Deals won']);
    expect(rest.map((row) => within(row).getAllByRole('cell').map((c) => c.textContent))).toEqual([['8', '7'], ['3', '1']]);
  });

  it('shows no group per program when only one has numbers, as it would repeat the total', () => {
    render(<OverviewView {...PAGE} read={withChecks()} />);
    const block = within(region('Plan against result'));
    // Reviews of Reseller · DACH, and of the partners in no program, whose reviews have no numbers: one group left.
    expect(block.getAllByRole('row', { name: /^Deals won/ }).map((row) => within(row).getAllByRole('cell').map((c) => c.textContent))).toEqual([['16', '11']]);
    expect(block.queryByRole('rowheader', { name: 'Reseller · DACH' })).not.toBeInTheDocument();
    expect(block.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Deals won']);
    expect(block.getByText('Reached the target for deals won: 1 of 4 reviews')).toBeInTheDocument();
  });

  it('shows the deals with their values', () => {
    const rows = [signed('t', 'Tailspin'), company('l', 'Litware')];
    const deals = dealBook([
      deal('d_1', 'p_t', { value: 12000 }), deal('d_2', 'p_t'),
      deal('d_3', 'p_t', { status: 'won', closedOn: '2026-11-02', value: 5000 }), deal('d_4', 'p_t', { status: 'won', closedOn: '2026-05-02', value: 1 }),
      deal('d_5', 'p_t', { status: 'lost', closedOn: '2026-10-20' }),
    ], [registration({ partnerId: 'p_t' })]);
    render(<OverviewView {...PAGE} read={build({ rows, deals })} />);
    const block = within(region('Deals'));
    expect(block.getByRole('button', { name: 'Open: 2' })).toBeInTheDocument();
    expect(block.getByText('€12,000')).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Won: 1' })).toBeInTheDocument();
    expect(block.getByText('€5,000')).toBeInTheDocument();
    expect(block.getByRole('button', { name: 'Lost: 1' })).toBeInTheDocument();
    expect(block.getByRole('link', { name: 'Waiting for your answer: 1' })).toHaveAttribute('href', '/deals');
  });

  it('shows no sum for deals that have no value', () => {
    const rows = [signed('t', 'Tailspin')];
    const deals = dealBook([deal('d_1', 'p_t'), deal('d_2', 'p_t', { status: 'lost', closedOn: '2026-10-20' })]);
    render(<OverviewView {...PAGE} read={build({ rows, deals })} />);
    const block = within(region('Deals'));
    expect(block.getByRole('button', { name: 'Open: 1' }).closest('dd')).toHaveTextContent(/^1$/);
    expect(block.getByRole('button', { name: 'Lost: 1' }).closest('dd')).toHaveTextContent(/^1$/);
    expect(block.queryByText('€0')).not.toBeInTheDocument();
  });

  it('shows the open deals per stage, each count opening its deals', async () => {
    const user = userEvent.setup();
    const rows = [signed('t', 'Tailspin'), signed('f', 'Fabrikam')];
    const deals = dealBook([
      deal('d_1', 'p_t', { stage: 'demo', customer: 'Northwind' }), deal('d_2', 'p_f', { stage: 'demo', customer: 'Litware' }),
      // No stage (saved before deals had one): counted at Registered, as the board shows it.
      deal('d_3', 'p_t', { customer: 'Contoso' }),
      // Won: its stage stays in the file, and it counts at none.
      deal('d_4', 'p_t', { status: 'won', closedOn: '2026-11-02', stage: 'negotiation' }),
    ]);
    render(<OverviewView {...PAGE} read={build({ rows, deals })} />);
    const block = within(region('Deals'));
    const registered = block.getByRole('button', { name: 'Registered: 1' });
    const demo = block.getByRole('button', { name: 'Demo: 2' });
    // Registered 1 · Demo 2: the stages that hold an open deal, in the pipeline's order, on a row of their own below Open.
    const row = registered.closest('dl')!;
    expect(within(row).getAllByRole('term').map((t) => t.textContent)).toEqual(['Registered', 'Demo']);
    expect(within(row).getAllByRole('button')).toEqual([registered, demo]);
    expect(row).not.toContainElement(block.getByRole('button', { name: 'Open: 3' }));
    expect(block.queryByText('First call')).not.toBeInTheDocument();
    expect(block.queryByText('Negotiation')).not.toBeInTheDocument();

    await user.click(demo);
    expect(demo).toHaveAttribute('aria-expanded', 'true');
    const list = block.getByRole('list', { name: 'Deals behind this number' });
    expect(demo).toHaveAttribute('aria-controls', list.id);
    // In the Overview's order, by the partner's company name: Fabrikam's deal first.
    const lines = within(list).getAllByRole('link');
    expect(lines.map((a) => a.textContent)).toEqual([expect.stringMatching(/^Litware/), expect.stringMatching(/^Northwind/)]);
    expect(row.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // One list at a time: Registered takes it over.
    await user.click(registered);
    expect(demo).toHaveAttribute('aria-expanded', 'false');
    expect(registered).toHaveAttribute('aria-expanded', 'true');
    const theirs = within(block.getByRole('list', { name: 'Deals behind this number' })).getAllByRole('link');
    expect(theirs.map((a) => a.textContent)).toEqual([expect.stringMatching(/^Contoso/)]);
  });

  it('shows no stage row without open deals', () => {
    const rows = [signed('t', 'Tailspin')];
    render(<OverviewView {...PAGE} read={build({ rows, deals: dealBook([deal('d_1', 'p_t', { status: 'won', closedOn: '2026-11-02', stage: 'demo' })]) })} />);
    const block = within(region('Deals'));
    expect(block.getByText('Open')).toBeInTheDocument();
    expect(block.queryByText('Registered')).not.toBeInTheDocument();
    expect(block.queryByText('Demo')).not.toBeInTheDocument();
  });

  it('says what could not be read', () => {
    const rows = [signed('c', 'Contoso', { programId: 'pg_c' })];
    const read = build({
      rows, unreadMaps: 2, markets: [{ ...DACH, hypotheses: null }], programs: [program('pg_c', 'Reseller · Nordics', '', null)],
      reviews: [review('p_c', '2026-10-15', { currency: null, caseUnread: true, numbers: billed(10, 5) })], dealsUnread: true,
    });
    render(<OverviewView {...PAGE} read={read} />);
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
    render(<OverviewView {...PAGE} read={build()} />);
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
    render(<OverviewView {...PAGE} read={build({ rows: [signed('c', 'Contoso')] })} />);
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
