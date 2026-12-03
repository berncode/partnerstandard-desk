import type { CrmDeal } from '@partner-desk/core';
import { COPY, CRM_NAMES, DEAL_BROUGHT_BY_LABELS } from '@partner-desk/copy';
import { startFakeTwenty, type FakeTwenty } from '@partner-desk/platform/fake-twenty';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openPartnerTab } from './partner-tabs';
import { actionAnswer } from './saves';

// The Overview with Twenty connected (CRM numbers, Task 9), on the hosted edition: Twenty's test server runs in this
// process (the platform's stateful fake, on 127.0.0.1), and it adds up its own deals as the live Twenty did (GraphQL's
// group-by). The owner connects it and matches the one partner, Litware Group; Twenty holds deals with the partner and
// deals without one, won this quarter, won last quarter, open, one in dollars and one won with no close date. The block
// "In Twenty" shows Twenty's totals and, under each, Desk's partner deals by who brought them, with their share of the
// value; the won deal with no close date is one line, and a problem on Deals. Last quarter has its own totals, and a
// partner line opens its deals. The words come from the app's own copy; the helpers are crm.spec.ts's and
// joint-pipeline.spec.ts's, copied (a spec imports no other spec).

const TWENTY = CRM_NAMES.twenty;
/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;
const LITWARE = 'Litware Group';

/**
 * Today in Berlin, moved by `days`, as YYYY-MM-DD. Berlin is the owner's time zone (Settings' default), which the
 * Overview's periods follow, and the browser's in e2e (playwright.config.ts).
 */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return dayOf(d);
}
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The first day of this quarter, in Berlin. */
function quarterStart(): string {
  const today = iso(0);
  const month = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
  return `${today.slice(0, 4)}-${String(month).padStart(2, '0')}-01`;
}

/**
 * A day this quarter has had: today in Berlin. The CRM read and the totals both count in the owner's time zone (final
 * wave F2), so a deal won today counts on both sides, after Berlin's midnight too.
 */
const wonThisQuarter = (): string => iso(0);
/** A day in the middle of last quarter. */
function wonLastQuarter(): string {
  const [year, month] = quarterStart().split('-').map(Number);
  const d = new Date(year!, month! - 1, 1);
  d.setDate(d.getDate() - 45);
  return dayOf(d);
}

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

const main = (page: Page) => page.getByRole('main');
/** The block "In Twenty" on the Overview. */
const crmBlock = (page: Page) => main(page).getByRole('region', { name: COPY.OVERVIEW_CRM_TITLE(TWENTY), exact: true });
/** Each line of the block's table: its name, then its cells (crm-block.test.tsx's `lines`). The undated line has no name. */
const lines = (block: Locator) => block.getByRole('row').evaluateAll((rows) => rows
  .filter((row) => row.querySelector('th[scope="row"]') !== null)
  .map((row) => [row.querySelector('th[scope="row"]')!.textContent, ...[...row.querySelectorAll('td')].map((cell) => cell.textContent)]));
/** A count's button in the block: the total's line, then the partner line. */
const count = (block: Locator, total: string, line: string, n: number) => block.getByRole('button', { name: COPY.OVERVIEW_CELL(total, line, n), exact: true });
/** A deal's row in the partner's Deals section. */
const dealRow = (page: Page, customer: string) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE }).getByRole('listitem').filter({ hasText: customer });

const WON = COPY.OVERVIEW_CRM_WON(TWENTY);
const OPEN = COPY.OVERVIEW_CRM_OPEN(TWENTY);
const BY_PARTNER = COPY.OVERVIEW_CRM_BY_PARTNER;
const BY_US = COPY.OVERVIEW_CRM_BY_US;
const NOT_SET = COPY.OVERVIEW_CRM_NOT_SET;
/** Open today, whatever the period: Twenty's 2 open deals (€20,000), and Desk's one, brought by us (€4,000, 20%). */
const OPEN_LINES = [
  [OPEN, '2', '€20,000', ''],
  [BY_PARTNER, '0', '', '0%'],
  [BY_US, '1', '€4,000', '20%'],
  [NOT_SET, '0', '', ''],
];

// Hosted only: a company server reads the same totals through the same commands, and crm.spec.ts connects Twenty there.
// One test at a time, as the other CRM specs: each starts its own Twenty and leaves no connection behind.
test.describe('the Overview with Twenty (hosted only: a company server reads the same totals through the same commands)', { tag: '@drive-only' }, () => {
  test.describe.configure({ mode: 'serial' });
  let twenty: FakeTwenty;
  test.beforeEach(async () => { twenty = await startFakeTwenty(); });
  test.afterEach(async ({ page }) => {
    // A connection left behind is read by every later run of the job, at this fake once it is gone, and counts as failed
    // in the other CRM specs' runs: off, as Disconnect leaves it. Before any sign-in this does nothing. The fake closes
    // whatever happens.
    try {
      await page.request.post('/api/test-seed', { data: { fixture: 'crmDisconnect' } });
    } finally {
      await twenty.close();
    }
  });

  test('shows Twenty’s totals with the partner deals’ share, the undated deal, last quarter’s own totals, and opens a partner line’s deals', async ({ page }) => {
    // A signed-in owner with the sample book; Litware Group is the partner that has a company in Twenty. Company facts
    // say the company counts in euros, so the block's values show with their sign.
    await page.goto('/api/test-auth?name=Overview%20Twenty%20Owner&next=/partners');
    await expect(page).toHaveURL(/\/partners/);
    const { accountIds } = await seed<{ accountIds: string[] }>(page, { fixture: 'sample' });
    const litwareAccount = accountIds[SAMPLE.litware]!;
    await seed(page, { fixture: 'caseFacts' });

    // Twenty: the partner as a company, and nine deals at made-up customers. Four name the partner: won this quarter
    // (€10,000), open at Meeting (€4,000), won with no close date (€2,000) and won last quarter (€6,000). Five name none:
    // won this quarter (€30,000), won this quarter in dollars ($5,000), open at Screening (€16,000), won last quarter
    // (€14,000), and, once Desk has added the stage Lost, lost this quarter (€9,000), which counts nowhere.
    const partnerCompany = { id: '11111111-1111-4111-8111-111111111111', name: LITWARE, website: 'litware.example' };
    let n = 0;
    const deal = (name: string, customer: string, withPartner: boolean, stage: string, amount: CrmDeal['amount'], closeDate: string | null): CrmDeal => {
      n += 1;
      const tail = String(n).padStart(2, '0');
      return {
        id: `22222222-2222-4222-8222-2222222222${tail}`, name, company: { id: `33333333-3333-4333-8333-3333333333${tail}`, name: customer, website: `${customer.toLowerCase()}.example` },
        partnerCompanyIds: withPartner ? [partnerCompany.id] : [], stage, stageChangedAt: null, amount, closeDate, ownerName: 'Pat Doe',
        updatedAt: '2026-11-01T09:00:00.000Z', deletedAt: null,
      };
    };
    const eur = (value: number) => ({ value, currency: 'EUR' });
    await twenty.seed.company(partnerCompany);
    for (const d of [
      deal('Alpine rollout', 'Alpenwerk', true, 'CUSTOMER', eur(10_000), wonThisQuarter()),
      deal('Harbor upgrade', 'Hafenbau', true, 'MEETING', eur(4_000), null),
      deal('Lakeside deal', 'Seeblick', true, 'CUSTOMER', eur(2_000), null),
      deal('Summit renewal', 'Gipfelhaus', true, 'CUSTOMER', eur(6_000), wonLastQuarter()),
      deal('Direct license', 'Nordlicht', false, 'CUSTOMER', eur(30_000), wonThisQuarter()),
      deal('Boston pilot', 'Bayview', false, 'CUSTOMER', { value: 5_000, currency: 'USD' }, wonThisQuarter()),
      deal('Second site', 'Talblick', false, 'SCREENING', eur(16_000), null),
      deal('Spring order', 'Waldrand', false, 'CUSTOMER', eur(14_000), wonLastQuarter()),
    ]) await twenty.seed.putDeal(d);
    const lostBid = deal('Lost bid', 'Moorfeld', false, 'LOST', eur(9_000), wonThisQuarter());

    // On Integrations, connect, add the field Partner and the stage Lost, match the stages Desk proposes and the one partner.
    await page.goto('/integrations');
    await main(page).getByRole('button', { name: COPY.INTEGRATION_ACTION_NAMED(COPY.INTEGRATION_CONNECT, TWENTY) }).click();
    const crm = page.getByRole('dialog', { name: TWENTY, exact: true });
    await crm.getByLabel(COPY.CRM_ADDRESS_LABEL).fill(twenty.url);
    await crm.getByLabel(COPY.CRM_KEY_LABEL).fill(twenty.key);
    await crm.getByRole('button', { name: COPY.CRM_CONNECT }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_PREVIEW_TITLE(TWENTY) })).toBeVisible();
    await crm.getByLabel(COPY.CRM_PREVIEW_LOST).check();
    await crm.getByRole('button', { name: COPY.CRM_SET_UP(TWENTY) }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toBeVisible();
    await twenty.seed.putDeal(lostBid);
    for (const stage of ['New', 'Screening', 'Meeting', 'Proposal', 'Customer', 'Lost']) {
      await expect(crm.getByLabel(stage, { exact: true }), stage).not.toHaveValue('');
    }
    await crm.getByRole('button', { name: COPY.CRM_STAGES_SAVE }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_PARTNERS_TITLE })).toBeVisible();
    await expect(crm.getByLabel(LITWARE, { exact: true })).not.toHaveValue('');
    await crm.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(TWENTY))).toBeVisible();
    // The first read: the four deals that name Litware; the one won with no close date needs you.
    await expect(crm.getByText(COPY.CRM_FIRST_READ(TWENTY, 4, 1))).toBeVisible();

    // Who brought the deals is Desk's to say: the won one by the partner, the open one by us. The other two stay Not set yet.
    await page.goto(`/partners/${litwareAccount}?type=reseller&tab=deals`);
    await openPartnerTab(page, 'deals');
    for (const [customer, broughtBy] of [['Alpenwerk', 'partner'], ['Hafenbau', 'us']] as const) {
      const saved = actionAnswer(page, `"broughtBy":"${broughtBy}"`);
      await dealRow(page, customer).getByLabel(COPY.DEAL_FIELD_BROUGHT_BY, { exact: true }).selectOption({ label: DEAL_BROUGHT_BY_LABELS[broughtBy] });
      await saved;
    }

    // The won deal with no close date is a problem on Deals: a person sets the date in Twenty.
    await page.goto('/deals');
    await expect(main(page).getByText(COPY.CRM_PROBLEMS_TITLE(TWENTY))).toBeVisible();
    await expect(main(page).getByText(COPY.CRM_PROBLEM_CLOSE_DATE(TWENTY, 'Lakeside deal'))).toBeVisible();

    // The Overview: opening it reads Twenty's totals (none are kept yet), then shows them. Only the totals' own requests
    // count: Twenty's group-bys.
    const asked = () => twenty.requests.filter((r) => r.method === 'POST' && r.path === '/graphql'
      && typeof (r.body as { query?: unknown } | null)?.query === 'string' && (r.body as { query: string }).query.includes('opportunitiesGroupBy')).length;
    const before = asked();
    await page.goto('/overview');
    const block = crmBlock(page);
    await expect(block).toBeVisible();
    await expect.poll(asked).toBeGreaterThan(before);
    await expect(block.getByRole('status')).toHaveText(/^totals of \d{1,2}:\d{2}$/);
    // This quarter: Twenty won 3 deals, €40,000 in euros (the one in dollars counts in the number only); Desk's partner
    // deal brought by the partner is €10,000 of it, 25%. The deal with no close date counts on neither side.
    await expect.poll(() => lines(block)).toEqual([
      [WON, '3', '€40,000', ''],
      [BY_PARTNER, '1', '€10,000', '25%'],
      [BY_US, '0', '', '0%'],
      [NOT_SET, '0', '', ''],
      ...OPEN_LINES,
    ]);
    await expect(block.getByText(COPY.OVERVIEW_CRM_UNDATED(TWENTY, 1), { exact: true })).toBeVisible();
    await expect(block.getByText(COPY.OVERVIEW_CRM_OTHER_CURRENCY(1), { exact: true })).toBeVisible();

    // The partner line opens its deal, right below it.
    const byPartner = count(block, WON, BY_PARTNER, 1);
    await byPartner.click();
    await expect(byPartner).toHaveAttribute('aria-expanded', 'true');
    const deals = block.getByRole('list', { name: COPY.OVERVIEW_LIST_LABELS.deals }).getByRole('link');
    await expect(deals).toHaveCount(1);
    await expect(deals.first()).toContainText('Alpenwerk');
    await expect(deals.first()).toContainText('Alpine rollout');
    await expect(deals.first()).toHaveAttribute('href', `/partners/${litwareAccount}?type=reseller`);

    // Last quarter has its own totals: Twenty won 2 deals, €20,000; Desk's partner deal there has no Brought by yet,
    // so it shows with no share. Open today stays as it was; no deal in dollars was won last quarter.
    const period = main(page).getByRole('combobox', { name: COPY.OVERVIEW_PERIOD });
    await period.selectOption({ label: COPY.OVERVIEW_PERIOD_CHOICES['last-quarter'] });
    await expect(page).toHaveURL(/\/overview\?period=last-quarter$/);
    await expect.poll(() => lines(block)).toEqual([
      [WON, '2', '€20,000', ''],
      [BY_PARTNER, '0', '', '0%'],
      [BY_US, '0', '', '0%'],
      [NOT_SET, '1', '€6,000', ''],
      ...OPEN_LINES,
    ]);
    await expect(block.getByRole('status')).toHaveText(/^totals of \d{1,2}:\d{2}$/);
    await expect(block.getByText(COPY.OVERVIEW_CRM_UNDATED(TWENTY, 1), { exact: true })).toBeVisible();
    await expect(block.getByText(COPY.OVERVIEW_CRM_OTHER_CURRENCY(1), { exact: true })).toHaveCount(0);

    // Its partner line opens its deal, and the deal opens the partner.
    await count(block, WON, NOT_SET, 1).click();
    const lastQuarter = block.getByRole('list', { name: COPY.OVERVIEW_LIST_LABELS.deals }).getByRole('link');
    await expect(lastQuarter).toHaveCount(1);
    await expect(lastQuarter.first()).toContainText('Gipfelhaus');
    await expect(lastQuarter.first()).toContainText('Summit renewal');
    await lastQuarter.first().click();
    await expect(page).toHaveURL(new RegExp(`/partners/${litwareAccount}\\?type=reseller$`));
    await expect(main(page).getByRole('heading', { level: 1 })).toContainText(LITWARE);
  });
});
