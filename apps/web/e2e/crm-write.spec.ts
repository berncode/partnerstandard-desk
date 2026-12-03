import { COPY, CRM_NAMES, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import { startFakeTwenty, type FakeTwenty } from '@partner-desk/platform/fake-twenty';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { openPartnerTab, openPeopleList } from './partner-tabs';
import { actionAnswer } from './saves';

// Writing to Twenty end to end (connect a CRM, part 2, task 9), in both editions: a Twenty that runs in this process (the
// platform's stateful fake, on 127.0.0.1) is connected and matched; a person at the signed partner registers three deals
// at /p; Accept creates the first in Twenty and links the second to a deal there that names no partner; the person
// withdraws the third while it waits; Remove asks each time, and deletes one in Twenty (its trash) and keeps the other
// there without a partner; a deal Desk had before connecting is looked up and linked from "Deals not in Twenty yet";
// Disconnect lets a value change here, and connecting again brings Twenty's value back on the job's next run. What
// Twenty holds is read from the fake's own REST answers. The words come from the app's own copy; the helpers are
// joint-pipeline.spec.ts's and crm.spec.ts's, copied (a spec imports no other spec).

const TWENTY = CRM_NAMES.twenty;
const CRON = { authorization: 'Bearer e2e-cron-secret-0000000000' };
/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;
const LITWARE = 'Litware Group';

// Twenty's records, made up: the partner's company, and two customers with an open deal each that names no partner.
const PARTNER_COMPANY = { id: '11111111-1111-4111-8111-111111111111', name: LITWARE, website: 'litware.example' };
const SONNENHOF = { id: '33333333-3333-4333-8333-333333333341', name: 'Sonnenhof Hotels', website: 'sonnenhof.example' };
const LINDENHOF = { id: '33333333-3333-4333-8333-333333333342', name: 'Lindenhof Bakery', website: 'lindenhof.example' };
const SPA_DEAL = '22222222-2222-4222-8222-222222222241';
const OVENS_DEAL = '22222222-2222-4222-8222-222222222242';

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

/** A deal as Twenty's REST API answers it (depth=1: with its company). */
interface TwentyDeal {
  id: string; name: string; stage: string; companyId: string | null; partnerId: string | null; deletedAt: string | null;
  amount: { amountMicros: number | null; currencyCode: string | null };
  company: { id: string; name: string; domainName: { primaryLinkUrl: string } } | null;
}

/** What the fake Twenty holds now, read as Desk reads it: its live deals, or those in its trash. */
async function twentyDeals(twenty: FakeTwenty, where: 'live' | 'trash'): Promise<TwentyDeal[]> {
  const filter = where === 'trash' ? `&filter=${encodeURIComponent('deletedAt[is]:NOT_NULL')}` : '';
  const res = await fetch(`${twenty.url}/rest/opportunities?depth=1&limit=200${filter}`, { headers: { authorization: `Bearer ${twenty.key}` } });
  expect(res.ok).toBe(true);
  return ((await res.json()) as { data: { opportunities: TwentyDeal[] } }).data.opportunities;
}

/**
 * Today's date in Berlin, moved by `days`, as YYYY-MM-DD. Berlin is the owner's time zone (Settings' default), and the
 * browser's in e2e (playwright.config.ts).
 */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const main = (page: Page) => page.getByRole('main');
/** Twenty's side panel on Integrations (design issue 31). Exact: the Disconnect question's dialog names Twenty too. */
const crmPanel = (page: Page) => page.getByRole('dialog', { name: TWENTY, exact: true });
/** The owner's Deals page: the registrations that wait, and the list. */
const waiting = (page: Page) => main(page).getByRole('list', { name: COPY.REGISTRATIONS_WAITING, exact: true }).getByRole('listitem');
const listed = (page: Page, customer: string) => main(page).getByRole('list', { name: COPY.DEALS_LIST, exact: true }).getByRole('listitem').filter({ hasText: customer });
/** The partner's Deals tab: its section, and a deal's row there. */
const dealsArea = (page: Page) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE });
const dealRow = (page: Page, customer: string) => dealsArea(page).getByRole('listitem').filter({ hasText: customer });
/** The person's own registrations at /p. */
const myRows = (guest: Page) => main(guest).locator('section', { has: guest.getByRole('heading', { name: COPY.MY_REGISTRATIONS, exact: true }) }).getByRole('listitem');

/** A tag for this test's addresses, so it finds only its own (the MAP spec's). */
const emailTag = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

/** Litware as a reseller, signed 5 days ago, with its MAP (joint-pipeline.spec.ts's signedPartner, with the account's deals tab). */
async function signedPartner(page: Page, name: string, tag: string): Promise<{ accountId: string; partnerId: string }> {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=/partners`);
  await expect(page).toHaveURL(/\/partners/);
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const partnerId = partnerIds[SAMPLE.litware]!;
  await seed(page, { fixture: 'map', partnerId, health: 'on_track', people: true, emailTag: tag });
  const accountId = accountIds[SAMPLE.litware]!;
  await page.goto(`/partners/${accountId}`);
  await page.getByRole('button', { name: COPY.MARK_SIGNED }).click();
  const dialog = page.getByRole('dialog', { name: COPY.SIGN_TITLE(LITWARE) });
  await dialog.getByLabel(COPY.FIELD_DATE_SIGNED).fill(iso(-5));
  await dialog.getByRole('button', { name: COPY.MARK_SIGNED }).click();
  const signed = actionAnswer(page, '"markSigned"');
  await dialog.getByRole('button', { name: COPY.GO_AHEAD_ANYWAY }).click();
  await expect(dialog).toBeHidden();
  await signed;
  return { accountId, partnerId };
}

/** Opens `url` in a fresh browser with no session, as the person the link went to. */
async function openAsGuest(browser: Browser, url: string): Promise<{ context: BrowserContext; guest: Page }> {
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(url);
  return { context, guest };
}

/** Copy link in `name`'s Access panel, where the browser refuses the clipboard: the link shows in a field (joint-pipeline.spec.ts's). */
async function copyLink(page: Page, accountId: string, name: string): Promise<string> {
  await page.goto(`/partners/${accountId}`);
  const people = page.getByTestId('people-line');
  await openPeopleList(page);
  await people.getByRole('button', { name: COPY.ACCESS_FOR(name) }).click();
  const panel = people.getByRole('group', { name: COPY.ACCESS_FOR(name) });
  await expect(panel.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.registerDeals })).toBeChecked();
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  });
  await panel.getByRole('button', { name: COPY.MAP_COPY_LINK }).click();
  const field = panel.getByLabel(COPY.MAP_LINK_FOR(name), { exact: true });
  await expect(field).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
  return field.inputValue();
}

/** Registers a deal on the form at /p, once the page's scripts run, and waits for its own answer. */
async function register(guest: Page, deal: { customer: string; website: string; name: string; value: number }) {
  await guest.waitForLoadState('networkidle');
  const at = main(guest);
  await at.getByLabel(COPY.DEAL_FIELD_CUSTOMER, { exact: true }).fill(deal.customer);
  await at.getByLabel(COPY.DEAL_FIELD_WEBSITE).fill(deal.website);
  await at.getByLabel(COPY.DEAL_FIELD_NAME, { exact: true }).fill(deal.name);
  await at.getByLabel(COPY.DEAL_FIELD_VALUE, { exact: true }).fill(String(deal.value));
  await at.getByLabel(COPY.REGISTER_FIELD_WORK).fill('One call so far.');
  const sent = actionAnswer(guest, `"customer":"${deal.customer}"`);
  await at.getByRole('button', { name: COPY.REGISTER_SUBMIT, exact: true }).click();
  await sent;
  await expect(myRows(guest).filter({ hasText: deal.customer })).toHaveCount(1);
}

test.describe('writing to Twenty', () => {
  let twenty: FakeTwenty;
  test.beforeEach(async () => { twenty = await startFakeTwenty(); });
  test.afterEach(async ({ page }) => {
    // A connection left behind is read by every later run of the job, at this fake once it is gone, and counts as failed
    // in the other CRM spec's runs: off, as Disconnect leaves it. Before any sign-in this does nothing.
    await page.request.post('/api/test-seed', { data: { fixture: 'crmDisconnect' } });
    await twenty.close();
  });

  test('accept creates and links in Twenty, Remove asks, an earlier deal is linked, Disconnect and connect again, and a partner withdraws', async ({ page, browser }) => {
    test.setTimeout(300_000);
    const tag = emailTag();
    const OWNER = 'Twenty Writer';

    // 1. Litware, signed, with Lena Ortiz a seller in People; a deal Desk has before Twenty is connected, at Lindenhof.
    const { accountId, partnerId } = await signedPartner(page, OWNER, tag);
    await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', title: 'Sales lead', role: 'seller', emailTag: tag });
    await seed(page, { fixture: 'deal', partnerId, customer: LINDENHOF.name, website: LINDENHOF.website, value: 8000 });

    // Twenty holds the partner as a company, and two customers with an open deal each that names no partner yet.
    const base = { partnerCompanyIds: [], stageChangedAt: null, closeDate: null, ownerName: 'Pat Doe', deletedAt: null, updatedAt: '2026-11-01T09:00:00.000Z' };
    await twenty.seed.company(PARTNER_COMPANY);
    await twenty.seed.putDeal({ ...base, id: SPA_DEAL, name: 'Spa booking system', company: SONNENHOF, stage: 'SCREENING', amount: { value: 20000, currency: 'EUR' } });
    await twenty.seed.putDeal({ ...base, id: OVENS_DEAL, name: 'Bakery ovens', company: LINDENHOF, stage: 'NEW', amount: { value: 9000, currency: 'EUR' } });

    // 2. On Integrations, connect, add the field Partner, match the stages (every one proposed) and the one partner, as
    // part 1's spec does.
    await page.goto('/integrations');
    await main(page).getByRole('button', { name: COPY.INTEGRATION_ACTION_NAMED(COPY.INTEGRATION_CONNECT, TWENTY) }).click();
    const crm = crmPanel(page);
    await crm.getByLabel(COPY.CRM_ADDRESS_LABEL).fill(twenty.url);
    await crm.getByLabel(COPY.CRM_KEY_LABEL).fill(twenty.key);
    await crm.getByRole('button', { name: COPY.CRM_CONNECT }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty) })).toBeVisible();
    await crm.getByLabel(COPY.CRM_PREVIEW_LOST).check();
    await crm.getByRole('button', { name: COPY.CRM_SET_UP(CRM_NAMES.twenty) }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toBeVisible();
    for (const stage of ['New', 'Screening', 'Meeting', 'Proposal', 'Customer', 'Lost']) {
      await expect(crm.getByLabel(stage, { exact: true }), stage).not.toHaveValue('');
    }
    await crm.getByRole('button', { name: COPY.CRM_STAGES_SAVE }).click();
    await expect(crm.getByRole('heading', { name: COPY.CRM_PARTNERS_TITLE })).toBeVisible();
    await expect(crm.getByLabel(LITWARE, { exact: true })).not.toHaveValue('');
    await crm.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(TWENTY))).toBeVisible();
    // No deal in Twenty names Litware yet.
    await expect(crm.getByText(COPY.CRM_FIRST_READ(CRM_NAMES.twenty, 0, 0))).toBeVisible();

    // 3. Lena registers three deals at /p.
    const lenaLink = await copyLink(page, accountId, 'Lena Ortiz');
    const { guest } = await openAsGuest(browser, lenaLink);
    await expect(guest).toHaveURL(/\/p$/);
    await register(guest, { customer: 'Nordlicht Optik', website: 'nordlicht.example', name: 'Store rollout', value: 15000 });
    await register(guest, { customer: SONNENHOF.name, website: SONNENHOF.website, name: 'Spa booking', value: 20000 });
    await register(guest, { customer: 'Kiefer Druck', website: 'kieferdruck.example', name: 'Press upgrade', value: 5000 });

    // 4. Accept with Create: Twenty has no company at nordlicht.example, so Create is the one way, picked.
    await page.goto('/deals');
    await expect(waiting(page)).toHaveCount(3);
    await waiting(page).filter({ hasText: 'Nordlicht Optik' }).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }).click();
    const first = page.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Nordlicht Optik') });
    await expect(first.getByText(COPY.REGISTRATION_CRM_NONE(TWENTY))).toBeVisible();
    await expect(first.getByRole('radio', { name: COPY.REGISTRATION_CRM_CREATE(TWENTY) })).toBeChecked();
    const created = actionAnswer(page, '"mode":"create"');
    await first.getByRole('button', { name: COPY.REGISTRATION_ACCEPT, exact: true }).click();
    await created;
    await expect(first).toBeHidden();
    // Twenty has the deal at New, with Litware as partner, the value in euros, and the customer as a new company.
    const made = (await twentyDeals(twenty, 'live')).find((d) => d.name === 'Store rollout');
    expect(made).toBeDefined();
    expect(made).toMatchObject({
      stage: 'NEW', partnerId: PARTNER_COMPANY.id, amount: { amountMicros: 15_000_000_000, currencyCode: 'EUR' },
      company: { name: 'Nordlicht Optik', domainName: { primaryLinkUrl: 'nordlicht.example' } },
    });
    // Deals shows it with its link into Twenty.
    await page.reload();
    await expect(listed(page, 'Nordlicht Optik').getByRole('link', { name: COPY.CRM_OPEN(TWENTY) })).toHaveAttribute('href', new RegExp(`/object/opportunity/${made!.id}$`));

    // 5. Accept by Link: Twenty has an open deal at sonnenhof.example that names no partner. Nothing is picked until Lena's
    // deal is linked to it.
    await waiting(page).filter({ hasText: SONNENHOF.name }).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }).click();
    const second = page.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE(SONNENHOF.name) });
    const matches = second.getByRole('list', { name: COPY.REGISTRATION_CRM_TITLE(TWENTY) });
    await expect(matches).toContainText('Spa booking system');
    await expect(matches).toContainText(COPY.REGISTRATION_CRM_NO_PARTNER);
    const accept = second.getByRole('button', { name: COPY.REGISTRATION_ACCEPT, exact: true });
    await expect(accept).toBeDisabled();
    await second.getByRole('radio', { name: COPY.REGISTRATION_CRM_LINK(TWENTY, 'Spa booking system') }).check();
    const linked = actionAnswer(page, `"crmDealId":"${SPA_DEAL}"`);
    await accept.click();
    await linked;
    await expect(second).toBeHidden();
    // Twenty's deal names Litware now, and no second deal was made there.
    const spa = (await twentyDeals(twenty, 'live')).filter((d) => d.company?.id === SONNENHOF.id);
    expect(spa.map((d) => ({ id: d.id, partnerId: d.partnerId }))).toEqual([{ id: SPA_DEAL, partnerId: PARTNER_COMPANY.id }]);
    await page.reload();
    await expect(listed(page, SONNENHOF.name).getByRole('link', { name: COPY.CRM_OPEN(TWENTY) })).toHaveAttribute('href', new RegExp(`/object/opportunity/${SPA_DEAL}$`));

    // 6. Lena withdraws the third while it waits: it leaves her list and the owner's.
    await guest.reload();
    await guest.waitForLoadState('networkidle');
    const third = myRows(guest).filter({ hasText: 'Kiefer Druck' });
    await third.getByRole('button', { name: COPY.MY_REGISTRATION_WITHDRAW }).click();
    await third.getByRole('group', { name: COPY.MY_REGISTRATION_WITHDRAW }).getByRole('button', { name: COPY.MY_REGISTRATION_WITHDRAW }).click();
    await expect(guest.getByText(COPY.MY_REGISTRATION_WITHDRAWN)).toBeVisible();
    await expect(myRows(guest).filter({ hasText: 'Kiefer Druck' })).toHaveCount(0);
    await page.reload();
    await expect(listed(page, SONNENHOF.name)).toBeVisible();
    await expect(waiting(page)).toHaveCount(0);

    // 7. Remove asks every time. The deal Desk made: also delete it in Twenty, which moves it to Twenty's trash.
    await page.goto(`/partners/${accountId}`);
    await openPartnerTab(page, 'deals');
    await dealRow(page, 'Nordlicht Optik').getByRole('button', { name: COPY.REMOVE, exact: true }).click();
    const removeMade = page.getByRole('dialog', { name: COPY.REMOVE_CRM_TITLE('Store rollout') });
    await expect(removeMade).toContainText(COPY.REMOVE_CRM_MADE(TWENTY));
    const deleted = actionAnswer(page, '"inCrm":"delete"');
    await removeMade.getByRole('button', { name: COPY.REMOVE_CRM_DELETE(TWENTY) }).click();
    await deleted;
    await expect(removeMade).toBeHidden();
    await expect(dealRow(page, 'Nordlicht Optik')).toHaveCount(0);
    expect((await twentyDeals(twenty, 'trash')).map((d) => d.id)).toEqual([made!.id]);
    expect((await twentyDeals(twenty, 'live')).some((d) => d.id === made!.id)).toBe(false);

    // The linked deal: keep it in Twenty, without a partner.
    await dealRow(page, SONNENHOF.name).getByRole('button', { name: COPY.REMOVE, exact: true }).click();
    const removeLinked = page.getByRole('dialog', { name: COPY.REMOVE_CRM_TITLE('Spa booking system') });
    await expect(removeLinked).not.toContainText(COPY.REMOVE_CRM_MADE(TWENTY));
    const kept = actionAnswer(page, '"inCrm":"keep"');
    await removeLinked.getByRole('button', { name: COPY.REMOVE_CRM_KEEP(TWENTY) }).click();
    await kept;
    await expect(removeLinked).toBeHidden();
    await expect(dealRow(page, SONNENHOF.name)).toHaveCount(0);
    expect((await twentyDeals(twenty, 'live')).find((d) => d.id === SPA_DEAL)).toMatchObject({ partnerId: null, deletedAt: null });

    // 8. The deal Desk had before connecting: Look up in Twenty, then Link to its deal at Lindenhof there.
    await page.goto('/deals');
    const earlier = main(page).getByRole('region', { name: COPY.EARLIER_TITLE(TWENTY) });
    const before = earlier.getByTestId('earlier-deal').filter({ hasText: LINDENHOF.name });
    // Create waits for the lookup (ruling F4): before it, nothing says what Twenty has at the customer.
    await expect(before).toBeVisible();
    await expect(before.getByRole('button', { name: COPY.EARLIER_CREATE(TWENTY) })).toHaveCount(0);
    await earlier.getByRole('button', { name: COPY.EARLIER_LOOK_UP(TWENTY) }).click();
    await expect(before.getByRole('button', { name: COPY.EARLIER_CREATE(TWENTY) })).toBeVisible();
    const match = before.getByRole('listitem').filter({ hasText: 'Bakery ovens' });
    const linkedEarlier = actionAnswer(page, `"crmDealId":"${OVENS_DEAL}"`);
    await match.getByRole('button', { name: COPY.EARLIER_LINK, exact: true }).click();
    await linkedEarlier;
    // No deal is left to link, so the panel goes; the deal shows Twenty's deal, and its value comes from there.
    await expect(earlier).toHaveCount(0);
    expect((await twentyDeals(twenty, 'live')).find((d) => d.id === OVENS_DEAL)?.partnerId).toBe(PARTNER_COMPANY.id);
    await page.reload();
    await expect(listed(page, LINDENHOF.name).getByRole('link', { name: COPY.CRM_OPEN(TWENTY) })).toHaveAttribute('href', new RegExp(`/object/opportunity/${OVENS_DEAL}$`));
    await expect(listed(page, LINDENHOF.name)).toContainText('9,000');

    // 9. Disconnect, in Twenty's panel: the deal's value is changed here again.
    await page.goto('/integrations#crm');
    await crm.getByRole('button', { name: COPY.CRM_DISCONNECT }).click();
    const confirm = page.getByRole('dialog', { name: COPY.CRM_DISCONNECT_TITLE(TWENTY) });
    await confirm.getByRole('button', { name: COPY.CRM_DISCONNECT }).click();
    await expect(page.getByText(COPY.CRM_DISCONNECTED(TWENTY))).toBeVisible();
    await expect(crm.getByText(COPY.CRM_OFF(TWENTY))).toBeVisible();
    await page.goto(`/partners/${accountId}`);
    await openPartnerTab(page, 'deals');
    const ovens = dealRow(page, LINDENHOF.name);
    await expect(ovens.getByText(COPY.CRM_HELD(TWENTY))).toHaveCount(0);
    const value = ovens.getByLabel(COPY.DEAL_FIELD_VALUE, { exact: true });
    await expect(value).toHaveValue('9,000');
    const changed = actionAnswer(page, '"value":9500');
    await value.fill('9500');
    await value.press('Tab');
    await changed;
    await page.reload();
    await openPartnerTab(page, 'deals');
    await expect(dealRow(page, LINDENHOF.name).getByLabel(COPY.DEAL_FIELD_VALUE, { exact: true })).toHaveValue('9,500');
    // Nothing in Twenty changed.
    expect((await twentyDeals(twenty, 'live')).find((d) => d.id === OVENS_DEAL)?.amount.amountMicros).toBe(9_000_000_000);

    // 10. Connect again with a key at the same address: the match stays, and the job's next run brings Twenty's value back.
    // #crm still opens Twenty: a CRM turned off binds nothing, but it is the one the company had.
    await page.goto('/integrations#crm');
    await crm.getByLabel(COPY.CRM_KEY_LABEL).fill(twenty.key);
    await crm.getByRole('button', { name: COPY.CRM_CONNECT_AGAIN }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(TWENTY))).toBeVisible();
    await expect(crm.getByRole('heading', { name: COPY.CRM_STAGES_TITLE })).toHaveCount(0);
    // Connected again, the deal is Twenty's to change again, and keeps the value it had here until the next read.
    await page.goto(`/partners/${accountId}`);
    await openPartnerTab(page, 'deals');
    await expect(dealRow(page, LINDENHOF.name).getByText(COPY.CRM_HELD(TWENTY))).toBeVisible();
    await expect(dealRow(page, LINDENHOF.name)).toContainText('9,500');
    const read = await tick(page, new Date(Date.now() + 16 * 60_000));
    expect(read.crmRead).toBeGreaterThanOrEqual(1);
    expect(read.crmFailed).toBe(0);
    await page.goto(`/partners/${accountId}`);
    await openPartnerTab(page, 'deals');
    const back = dealRow(page, LINDENHOF.name);
    await expect(back.getByText(COPY.CRM_HELD(TWENTY))).toBeVisible();
    await expect(back).toContainText('9,000');
    await expect(back.getByLabel(COPY.DEAL_FIELD_VALUE, { exact: true })).toHaveCount(0);
  });
});
