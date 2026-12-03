// @vitest-environment jsdom
import type { CrmProblem, DealBroughtBy, Registration } from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DealsCrm } from './crm-info';
import type { DealPartner } from './deals-page';
import { registration } from './registration-fixtures';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const { CrmProblems, problemsOfDeals } = await import('./crm-problems');

const LIT_RES: DealPartner = { id: 'p_lit001', accountId: 'a_lit001', company: 'Litware Group', partnerType: 'reseller' };
const LIT_REF: DealPartner = { id: 'p_lit002', accountId: 'a_lit001', company: 'Litware Group', partnerType: 'referral', active: false };
const LIT_TECH: DealPartner = { id: 'p_lit003', accountId: 'a_lit001', company: 'Litware Group', partnerType: 'technology' };
const OTHER: DealPartner = { id: 'p_fab001', accountId: 'a_fab001', company: 'Fabrikam', partnerType: 'reseller' };
const DEALS: Array<{ id: string; customer: string; name: string; broughtBy: DealBroughtBy; partnerId: string }> = [
  { id: 'd_old001', customer: 'Northwind', name: 'Support plan', broughtBy: 'partner', partnerId: 'p_lit001' },
  { id: 'd_old002', customer: 'Contoso', name: '', broughtBy: 'us', partnerId: 'p_fab001' },
];

const problem = (kind: CrmProblem['kind'], detail = '', dealName = 'Rollout', crmDealId = 'crm-1'): CrmProblem => ({ crmDealId, dealName, kind, detail });
const crm = (problems: CrmProblem[], stageLabels: Record<string, string> = {}, kind: DealsCrm['kind'] = 'twenty'): Pick<DealsCrm, 'kind' | 'name' | 'problems' | 'stageLabels'> => ({
  kind, name: CRM_NAMES[kind], problems, stageLabels,
});

function show(problems: CrmProblem[], over: {
  deals?: typeof DEALS; stageLabels?: Record<string, string>; canPick?: boolean; pick?: ReturnType<typeof vi.fn>; onPicked?: () => void;
  registrations?: Registration[]; today?: string; kind?: DealsCrm['kind'];
} = {}) {
  const pick = over.pick ?? vi.fn(async () => ({ ok: true as const }));
  const onPicked = over.onPicked ?? vi.fn();
  render(<CrmProblems crm={crm(problems, over.stageLabels, over.kind)} deals={over.deals ?? DEALS} partners={[LIT_RES, LIT_REF, LIT_TECH, OTHER]} canPick={over.canPick ?? true}
    pick={pick as never} onPicked={onPicked} registrations={over.registrations ?? []} today={over.today ?? '2026-12-01'} />);
  return { pick, onPicked, user: userEvent.setup() };
}

beforeEach(() => {
  toast.error.mockClear();
});

describe('CrmProblems: a deal nobody has said who brought', () => {
  const unset = [{ ...DEALS[0]!, broughtBy: 'unset' as const }, { ...DEALS[1]!, id: 'd_old003', broughtBy: 'unset' as const, partnerId: 'p_nobody' }];

  it('is a problem with no CRM row, linked to that partner’s Deals tab', () => {
    show([], { deals: unset });
    expect(screen.getByRole('region', { name: COPY.CRM_PROBLEMS_TITLE('Twenty') })).toBeInTheDocument();
    const row = screen.getByText(COPY.CRM_PROBLEM_BROUGHT_BY('Support plan')).closest('li')!;
    expect(within(row).getByRole('link')).toHaveAttribute('href', '/partners/a_lit001?type=reseller&tab=deals');
    // A deal of a partner this page doesn't know is still asked about, without a link.
    const other = screen.getByText(COPY.CRM_PROBLEM_BROUGHT_BY('Contoso')).closest('li')!;
    expect(within(other).queryByRole('link')).toBeNull();
  });

  it('is none for a deal that says who brought it', () => {
    show([]);
    expect(screen.queryByText(/Who brought/)).toBeNull();
  });
});

describe('problemsOfDeals', () => {
  it('keeps the problems of the given deals: stage, currency and close date by CRM id, same by the Desk deal', () => {
    const own = [{ id: 'd_1', crmId: 'c-1' }, { id: 'd_2', crmId: null }];
    const all = [
      problem('stage', 'X', 'A', 'c-1'), problem('currency', 'USD', 'B', 'c-2'), problem('same', 'd_2', 'C', 'c-3'), problem('same', 'd_9', 'D', 'c-4'),
      problem('partner', 'y', 'E', 'c-1'), problem('type', 'a', 'F', 'c-1'), problem('close_date', '', 'G', 'c-1'), problem('close_date', '', 'H', 'c-2'),
    ];
    expect(problemsOfDeals(all, own).map((p) => p.dealName)).toEqual(['A', 'C', 'G']);
  });
});

describe('CrmProblems', () => {
  it('shows nothing without a problem', () => {
    show([]);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByText(COPY.CRM_PROBLEMS_TITLE('Twenty'))).toBeNull();
  });

  it('titles the list and says what each kind of problem is', () => {
    show([
      problem('stage', 'NEGOTIATION', 'Rollout A', 'c1'), problem('currency', 'USD', 'Rollout B', 'c2'), problem('partner', 'company-9', 'Rollout C', 'c3'),
      problem('type', 'a_lit001', 'Rollout D', 'c4'), problem('two_partners', '', 'Rollout E', 'c5'), problem('same', 'd_old001', 'Rollout F', 'c6'),
      problem('close_date', '', 'Rollout G', 'c7'),
    ], { stageLabels: { NEGOTIATION: 'Haggling' } });
    expect(screen.getByRole('region', { name: COPY.CRM_PROBLEMS_TITLE('Twenty') })).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_STAGE('Rollout A', 'Haggling'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_CURRENCY(CRM_NAMES.twenty, 'Rollout B', 'USD'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_PARTNER(CRM_NAMES.twenty, 'Rollout C'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_TYPE('Rollout D', 'Litware Group'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_TWO(CRM_NAMES.twenty, 'Rollout E'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_SAME('Rollout F', 'Support plan'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_CLOSE_DATE(CRM_NAMES.twenty, 'Rollout G'))).toBeInTheDocument();
  });

  it('names a stage by its value when the CRM tab has no label for it', () => {
    show([problem('stage', 'DISQUALIFIED')]);
    expect(screen.getByText(COPY.CRM_PROBLEM_STAGE('Rollout', 'DISQUALIFIED'))).toBeInTheDocument();
  });

  it('names a HubSpot stage by its label from the CRM tab, and never by HubSpot’s value for it', () => {
    // A ticked pipeline's stage has its label on the CRM tab; one of a pipeline that isn't ticked, or added since, has none.
    show([problem('stage', '9001:11', 'Rollout A', 'c1'), problem('stage', '9002:21', 'Rollout B', 'c2')], { kind: 'hubspot', stageLabels: { '9001:11': 'Renewal due' } });
    expect(screen.getByRole('region', { name: COPY.CRM_PROBLEMS_TITLE('HubSpot') })).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_STAGE('Rollout A', 'Renewal due'))).toBeInTheDocument();
    expect(screen.getByText(COPY.HUBSPOT_PROBLEM_STAGE('Rollout B'))).toBeInTheDocument();
    expect(screen.queryByText(/9001|9002/)).toBeNull();
    expect(screen.getAllByRole('link', { name: COPY.CRM_MATCH_STAGES })).toHaveLength(2);
  });

  it('names the same deal by its customer when it has no name, and leaves out one that is gone', () => {
    show([problem('same', 'd_old002', 'Rollout', 'c1'), problem('same', 'd_gone01', 'Lost deal', 'c2')]);
    expect(screen.getByText(COPY.CRM_PROBLEM_SAME('Rollout', 'Contoso'))).toBeInTheDocument();
    expect(screen.queryByText(/Lost deal/)).toBeNull();
  });

  it('links a stage problem to the stage match and a partner problem to the partner match on Integrations', () => {
    show([problem('stage', 'X', 'A', 'c1'), problem('partner', 'y', 'B', 'c2')]);
    expect(screen.getByRole('link', { name: COPY.CRM_MATCH_STAGES })).toHaveAttribute('href', '/integrations#crm');
    expect(screen.getByRole('link', { name: COPY.CRM_MATCH_PARTNERS })).toHaveAttribute('href', '/integrations#crm');
  });

  it('offers the account’s partner types for a type problem, the active ones first, and nobody else’s', () => {
    show([problem('type', 'a_lit001')]);
    const pick = screen.getByRole('combobox', { name: /Rollout/ });
    expect(within(pick).getAllByRole('option').map((o) => o.textContent)).toEqual([COPY.CRM_PICK_ONE, PARTNER_TYPE_LABELS.reseller, PARTNER_TYPE_LABELS.technology, PARTNER_TYPE_LABELS.referral]);
  });

  it('picks the partner type with the chosen partner, then lets the page read again', async () => {
    const { pick, onPicked, user } = show([problem('type', 'a_lit001', 'Rollout', 'crm-7')]);
    await user.selectOptions(screen.getByRole('combobox', { name: /Rollout/ }), PARTNER_TYPE_LABELS.technology);
    expect(pick).toHaveBeenCalledWith({ crmDealId: 'crm-7', partnerId: 'p_lit003' });
    await waitFor(() => expect(onPicked).toHaveBeenCalledTimes(1));
  });

  it('says why a pick failed after it was saved, and leaves the pick on screen', async () => {
    const pick = vi.fn(async () => ({ ok: false as const, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') }));
    const { onPicked, user } = show([problem('type', 'a_lit001')], { pick });
    await user.selectOptions(screen.getByRole('combobox', { name: /Rollout/ }), PARTNER_TYPE_LABELS.technology);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.CRM_UNREACHABLE('Twenty')));
    expect((screen.getByRole('combobox', { name: /Rollout/ }) as HTMLSelectElement).value).toBe('p_lit003');
    expect(onPicked).toHaveBeenCalledTimes(1);
  });

  describe('a registration that still protects a deal Twenty no longer names its partner on', () => {
    const accepted = registration({ id: 'dr_prot01', state: 'accepted', answeredOn: '2026-11-27', protectedUntil: '2027-03-12', dealId: 'd_old001' });
    const PROTECTED = problem('protected', 'dr_prot01', 'Northwind rollout', 'crm-5');

    it('names the registration’s partner, the deal and the registration’s last day', () => {
      show([PROTECTED], { registrations: [accepted] });
      expect(screen.getByText(COPY.CRM_PROBLEM_PROTECTED('Twenty', 'Litware Group', 'Northwind rollout', '12 Mar 2027'))).toBeInTheDocument();
    });

    it('still shows it on the last day of the protection, in the owner’s today', () => {
      show([PROTECTED], { registrations: [accepted], today: '2027-03-12' });
      expect(screen.getByText(/their registration protects it until 12 Mar 2027/)).toBeInTheDocument();
    });

    it('hides it once the protection ended, or when the registration is gone', () => {
      show([PROTECTED], { registrations: [accepted], today: '2027-03-13' });
      expect(screen.queryByText(/protects it/)).toBeNull();
      expect(screen.queryByRole('region')).toBeNull();
      cleanup();
      show([PROTECTED], { registrations: [] });
      expect(screen.queryByText(/protects it/)).toBeNull();
    });
  });

  it('shows the pick as text for someone who may not pick', () => {
    show([problem('type', 'a_lit001')], { canPick: false });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText(COPY.CRM_PROBLEM_TYPE('Rollout', 'Litware Group'))).toBeInTheDocument();
  });
});
