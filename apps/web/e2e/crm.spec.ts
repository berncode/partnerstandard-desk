import { COPY, CRM_NAMES } from '@partner-desk/copy';
import { startFakeTwenty, type FakeTwenty } from '@partner-desk/platform/fake-twenty';
import { expect, test, type Page } from '@playwright/test';

// Connecting Twenty end to end (connect a CRM, part 1, task 9), in both editions: connect a Twenty that runs in this
// process (the platform's stateful fake, on 127.0.0.1), let Desk add the field Partner and the stage Lost, match the
// stages and the one partner, read two deals on the Deals page, see a stage move on the job's next run, see the key
// line when the key is refused, and see a deal in another currency as a problem. The CRM's panel is Twenty's side panel
// on Integrations (design issue 31): the Deals page's link and an old Settings bookmark open it. Both servers may call
// 127.0.0.1 (WEBHOOKS_ALLOW_PRIVATE on hosted, the company server's own edition). The words come from the app's own copy.

const TWENTY = CRM_NAMES.twenty;
const CRON = { authorization: 'Bearer e2e-cron-secret-0000000000' };
/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;

const main = (page: Page) => page.getByRole('main');
/** Twenty's side panel on Integrations. Exact: the Disconnect question's dialog names Twenty too. */
const twentyPanel = (page: Page) => page.getByRole('dialog', { name: TWENTY, exact: true });

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

/** Runs the scheduled job as of `at`. */
async function tick(page: Page, at: Date) {
  const out = await page.request.get('/api/cron/tick', { headers: { ...CRON, 'x-pd-test-now': at.toISOString() } });
  expect(out.ok()).toBe(true);
  return out.json() as Promise<{ crmRead: number; crmFailed: number }>;
}

test.describe('connecting Twenty', () => {
  let twenty: FakeTwenty;
  test.beforeEach(async () => { twenty = await startFakeTwenty(); });
  test.afterEach(async ({ page }) => {
    // A connection left behind is read by every later run of the job, at this fake once it is gone, and counts as failed
    // in the other CRM spec's runs: off, as Disconnect leaves it. Before any sign-in this does nothing.
    await page.request.post('/api/test-seed', { data: { fixture: 'crmDisconnect' } });
    await twenty.close();
  });

  test('connect, add to Twenty, match, read the deals, follow a stage, lose the key, and show a value in another currency', async ({ page }) => {
    // A signed-in owner with the sample book; Litware Group is the partner that has a company in Twenty.
    await page.goto('/api/test-auth?name=Twenty%20Owner&next=/partners');
    await expect(page).toHaveURL(/\/partners/);
    const { accountIds } = await seed<{ accountIds: string[] }>(page, { fixture: 'sample' });
    const litwareAccount = accountIds[SAMPLE.litware]!;

    // Twenty holds the partner as a company, its customers, and three deals that name the partner.
    const partnerCompany = { id: '11111111-1111-4111-8111-111111111111', name: 'Litware Group', website: 'litware.example' };
    const customer = (id: string, name: string) => ({ id, name, website: `${name.toLowerCase()}.example` });
    const base = { partnerCompanyIds: [partnerCompany.id], stageChangedAt: null, closeDate: null, ownerName: 'Pat Doe', deletedAt: null };
    await twenty.seed.company(partnerCompany);
    await twenty.seed.putDeal({
      ...base, id: '22222222-2222-4222-8222-222222222221', name: 'Alpine rollout', company: customer('33333333-3333-4333-8333-333333333331', 'Alpenwerk'),
      stage: 'NEW', amount: { value: 12000, currency: 'EUR' }, updatedAt: '2026-11-01T09:00:00.000Z',
    });
    await twenty.seed.putDeal({
      ...base, id: '22222222-2222-4222-8222-222222222222', name: 'Harbor upgrade', company: customer('33333333-3333-4333-8333-333333333332', 'Hafenbau'),
      stage: 'SCREENING', amount: { value: 8000, currency: 'EUR' }, updatedAt: '2026-11-01T09:00:00.000Z',
    });
    await twenty.seed.putDeal({
      ...base, id: '22222222-2222-4222-8222-222222222223', name: 'Lakeside deal', company: customer('33333333-3333-4333-8333-333333333333', 'Seeblick'),
      stage: 'NEW', amount: { value: 5000, currency: 'USD' }, updatedAt: '2026-11-01T09:00:00.000Z',
    });

    // Connect, on Integrations: the address of the fake and its key.
    await page.goto('/integrations');
    await main(page).getByRole('button', { name: COPY.INTEGRATION_ACTION_NAMED(COPY.INTEGRATION_CONNECT, TWENTY) }).click();
    const crm = twentyPanel(page);
    await crm.getByLabel(COPY.CRM_ADDRESS_LABEL).fill(twenty.url);
    await crm.getByLabel(COPY.CRM_KEY_LABEL).fill(twenty.key);
    await crm.getByRole('button', { name: COPY.CRM_CONNECT }).click();

    // What Desk will add: the field Partner, and the stage Lost when ticked. The fake records both.
    await expect(crm.getByRole('heading', { name: COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty) })).toBeVisible();
    await crm.getByLabel(COPY.CRM_PREVIEW_LOST).check();
    await crm.getByRole('button', { name: COPY.CRM_SET_UP(CRM_NAMES.twenty) }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toBeVisible();
    const fields = await (await fetch(`${twenty.url}/rest/metadata/objects`, { headers: { authorization: `Bearer ${twenty.key}` } })).json() as {
      data: Array<{ nameSingular: string; fields: Array<{ name: string; options?: Array<{ value: string }> }> }>;
    };
    const opportunity = fields.data.find((o) => o.nameSingular === 'opportunity')!.fields;
    expect(opportunity.some((f) => f.name === 'partner')).toBe(true);
    expect(opportunity.find((f) => f.name === 'stage')!.options!.map((o) => o.value)).toContain('LOST');

    // Connected, not matched yet: the Deals page says where to finish, with no Read now, and its link, inside the app,
    // opens Twenty's panel on Integrations, which looks at Twenty again and goes on with the match.
    await page.goto('/deals');
    await expect(main(page).getByText(COPY.CRM_FINISH(TWENTY))).toBeVisible();
    await expect(main(page).getByRole('button', { name: COPY.CRM_READ_NOW })).toHaveCount(0);
    await main(page).getByRole('link', { name: COPY.NAV_INTEGRATIONS, exact: true }).click();
    await expect(page).toHaveURL(/\/integrations#crm$/);
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toBeVisible();
    // Closed, then to Deals and back by the same link, all inside the app: Next shows the Integrations page it kept from
    // this visit, and the link opens the panel again (final review, I1).
    await crm.getByRole('button', { name: COPY.CLOSE }).click();
    await expect(crm).toBeHidden();
    await page.getByRole('complementary').getByRole('link', { name: COPY.NAV_DEALS, exact: true }).click();
    await expect(page).toHaveURL(/\/deals$/);
    await main(page).getByRole('link', { name: COPY.NAV_INTEGRATIONS, exact: true }).click();
    await expect(page).toHaveURL(/\/integrations#crm$/);
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toBeVisible();
    // An old bookmark to Settings' CRM panel opens the same panel on Integrations.
    await page.goto('/settings#crm');
    await expect(page).toHaveURL(/\/integrations#crm$/);
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toBeVisible();

    // Match the stages with the proposals (every stage of Twenty is proposed), then the one partner.
    for (const stage of ['New', 'Screening', 'Meeting', 'Proposal', 'Customer', 'Lost']) {
      await expect(crm.getByLabel(stage, { exact: true }), stage).not.toHaveValue('');
    }
    await crm.getByRole('button', { name: COPY.CRM_STAGES_SAVE }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_PARTNERS_TITLE })).toBeVisible();
    await expect(crm.getByLabel('Litware Group', { exact: true })).not.toHaveValue('');
    await crm.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(TWENTY))).toBeVisible();
    // The first read: the three deals that name Litware, one of them in another currency.
    await expect(crm.getByText(COPY.CRM_FIRST_READ(CRM_NAMES.twenty, 3, 1))).toBeVisible();

    // The two deals fill the list; Twenty holds them: the value is text, with a link into Twenty.
    await page.goto('/deals');
    await expect(main(page).getByText(/^Stages and values come from Twenty, last read /)).toBeVisible();
    await expect(main(page).getByRole('button', { name: COPY.ADD_DEAL })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: COPY.DEALS_PASTE })).toHaveCount(0);
    for (const name of ['Alpenwerk', 'Hafenbau']) await expect(main(page).getByText(name, { exact: true }).first()).toBeVisible();
    await expect(main(page).getByText('12,000').first()).toBeVisible();
    await expect(main(page).getByText('8,000').first()).toBeVisible();
    await expect(main(page).getByRole('link', { name: COPY.CRM_OPEN(TWENTY) }).first()).toBeVisible();
    // A value in dollars when the company counts in euros: a problem line, no value.
    await expect(main(page).getByText(COPY.CRM_PROBLEMS_TITLE(TWENTY))).toBeVisible();
    await expect(main(page).getByText(COPY.CRM_PROBLEM_CURRENCY(CRM_NAMES.twenty, 'Lakeside deal', 'USD'))).toBeVisible();
    await expect(main(page).getByText('Negotiation')).toHaveCount(0);

    // Twenty moves Harbor upgrade to Proposal; the job, 16 minutes later, reads it: the deal is at Negotiation.
    await twenty.seed.update('22222222-2222-4222-8222-222222222222', { stage: 'PROPOSAL' });
    const seen = await tick(page, new Date(Date.now() + 16 * 60_000));
    expect(seen.crmRead).toBeGreaterThanOrEqual(1);
    await page.goto('/deals');
    await expect(main(page).getByText('Negotiation').first()).toBeVisible();
    // The partner's own Deals tab shows the same list.
    await page.goto(`/partners/${litwareAccount}?type=reseller&tab=deals`);
    await expect(main(page).getByText(COPY.CRM_ADD_THERE(TWENTY))).toBeVisible();
    await expect(main(page).getByText(COPY.CRM_HELD(TWENTY)).first()).toBeVisible();
    await expect(main(page).getByRole('button', { name: COPY.ADD_DEAL })).toHaveCount(0);

    // The key is revoked in Twenty: the next run finds it refused, and Twenty's panel on Integrations says so.
    await twenty.revokeKey();
    const refused = await tick(page, new Date(Date.now() + 32 * 60_000));
    expect(refused.crmFailed).toBeGreaterThanOrEqual(1);
    await page.goto('/integrations#crm');
    await expect(crm.getByText(COPY.CRM_KEY_REFUSED(TWENTY))).toBeVisible();

    // A new key, at the same address: the connection keeps its match, and the next run reads on from where it was.
    twenty.useKey('renewed-twenty-key-for-tests-0001');
    await twenty.seed.update('22222222-2222-4222-8222-222222222221', { stage: 'MEETING' });
    // With a refused key the form offers Disconnect too (ruling F5): "Connect" is named exactly beside it.
    await expect(crm.getByRole('button', { name: COPY.CRM_DISCONNECT, exact: true })).toBeVisible();
    await crm.getByLabel(COPY.CRM_KEY_LABEL).fill(twenty.key);
    await crm.getByRole('button', { name: COPY.CRM_CONNECT, exact: true }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(TWENTY))).toBeVisible();
    await expect(crm.getByText(COPY.CRM_KEY_SHOWN('0001'))).toBeVisible();
    await expect(crm.getByRole('heading', { name: COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty) })).toHaveCount(0);
    const renewed = await tick(page, new Date(Date.now() + 48 * 60_000));
    expect(renewed.crmRead).toBeGreaterThanOrEqual(1);
    expect(renewed.crmFailed).toBe(0);
    await page.goto(`/partners/${litwareAccount}?type=reseller&tab=deals`);
    await expect(main(page).getByRole('listitem').filter({ hasText: 'Alpenwerk' })).toContainText('Demo');
  });
});
