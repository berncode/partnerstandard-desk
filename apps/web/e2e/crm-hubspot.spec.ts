import type { CrmAccountField, CrmDeal } from '@partner-desk/core';
import { COPY, CRM_NAMES, DEAL_STAGE_LABELS, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import { startFakeHubSpot, type FakeHubSpot, type FakeHubSpotPipeline } from '@partner-desk/platform/fake-hubspot';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { openPartnerTab, openPeopleList } from './partner-tabs';
import { actionAnswer } from './saves';

// Connecting HubSpot end to end (design-hubspot-connection, Task 9), on the hosted edition: HubSpot's test server runs in
// this process (the platform's stateful fake, on 127.0.0.1:3810, where the e2e servers' HUBSPOT_API_URL points). Each
// test connects with a Service Key, sets up the field Partner, ticks the pipelines that hold partner deals (one of two,
// or both with the second for new deals), and matches the stages Desk proposes. With Desk's own field a seeded deal
// with Desk's choice comes in; with the account's own dropdown the matching step proposes its choice for the partner,
// and the deal with that choice comes in; accepting a registration puts the new deal in the pipeline for new deals,
// with the partner's choice. What HubSpot holds is read from the test server's own answers, with the key, as Desk
// reads it. The words come from the app's own copy; the helpers are crm-write.spec.ts's, copied (a spec imports no
// other spec).

const HUBSPOT = CRM_NAMES.hubspot;
/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { northwind: 0, litware: 4, lucerne: 9 } as const;
const LITWARE = 'Litware Group';
/** Where the test account opens (its account details: app.hubspot.com, portal 1234567); a deal's link adds its record. */
const HOME = 'https://app.hubspot.com/contacts/1234567';
const dealLink = (id: string) => `${HOME}/record/0-3/${id}`;

/** HubSpot's paths, date-versioned, as the adapter calls them. */
const DEALS = '/crm/objects/2026-09/deals';
const COMPANIES = '/crm/objects/2026-09/companies';
const PROPERTIES = '/crm/properties/2026-09/deals';
/** What Desk writes into the account (owner, point 4): its field's internal name, group and description. */
const DESK_FIELD = 'partnerstandard_desk_partner';
const DESK_GROUP = 'partnerstandard_desk';
const DESK_DESCRIPTION = 'Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.';

// The account's two pipelines, made up as the live check's: the sales pipeline (HubSpot's default) and renewals.
const SALES = 'Sales Pipeline';
const RENEWALS = 'Renewals';
const RENEWALS_ID = '4417676490';
const PIPELINES: FakeHubSpotPipeline[] = [
  {
    id: 'default', label: SALES, stages: [
      { id: 'appointmentscheduled', label: 'Appointment Scheduled', probability: 0.2 },
      { id: 'qualifiedtobuy', label: 'Qualified To Buy', probability: 0.4 },
      { id: 'presentationscheduled', label: 'Presentation Scheduled', probability: 0.6 },
      { id: 'decisionmakerboughtin', label: 'Decision Maker Bought-In', probability: 0.8 },
      { id: 'contractsent', label: 'Contract Sent', probability: 0.9 },
      { id: 'closedwon', label: 'Closed Won', probability: 1 },
      { id: 'closedlost', label: 'Closed Lost', probability: 0 },
    ],
  },
  {
    id: RENEWALS_ID, label: RENEWALS, stages: [
      { id: '6549073092', label: 'Open', probability: 0.5 },
      { id: '6549073093', label: 'Won', probability: 1 },
      { id: '6549073094', label: 'Lost', probability: 0 },
    ],
  },
];
/**
 * What Desk proposes for the sales pipeline's stages: by probability, 1 Won and 0 Lost; the open ones in their order
 * Registered, First call, Demo, then Negotiation for the rest.
 */
const SALES_PROPOSALS: ReadonlyArray<[string, string]> = [
  ['Appointment Scheduled', 'registered'], ['Qualified To Buy', 'first_call'], ['Presentation Scheduled', 'demo'],
  ['Decision Maker Bought-In', 'negotiation'], ['Contract Sent', 'negotiation'], ['Closed Won', 'won'], ['Closed Lost', 'lost'],
];

// HubSpot's records, made up: customers, and deals at them a seller marks with a partner.
const customer = (id: string, name: string) => ({ id, name, website: `${name.toLowerCase()}.example` });
const ALPENWERK = customer('475001900001', 'Alpenwerk');
const HAFENBAU = customer('475001900002', 'Hafenbau');
const SEEBLICK = customer('475001900003', 'Seeblick');
const BASE: Omit<CrmDeal, 'id' | 'name' | 'company' | 'partnerCompanyIds' | 'stage' | 'amount'> = {
  stageChangedAt: null, closeDate: null, ownerName: 'Pat Doe', updatedAt: '2026-11-01T09:00:00.000Z', deletedAt: null,
};

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

/** A call to HubSpot's test server with the key, as Desk makes it: what HubSpot holds now, or a seller's change there. */
async function hubspotApi<T>(hubspot: FakeHubSpot, method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${hubspot.url}${path}`, {
    method, headers: { authorization: `Bearer ${hubspot.key}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(res.ok, `${method} ${path}: ${res.status}`).toBe(true);
  return res.json() as Promise<T>;
}

/** A deal property as HubSpot answers it: a dropdown's choices with their place. */
interface HubSpotProperty {
  name: string; label: string; type: string; fieldType: string; groupName: string; description: string;
  options: Array<{ label: string; value: string; hidden: boolean; displayOrder: number }>;
}

const main = (page: Page) => page.getByRole('main');
/** HubSpot's side panel on Integrations (design issue 31). Exact: a question's dialog may name HubSpot too. */
const crmPanel = (page: Page) => page.getByRole('dialog', { name: HUBSPOT, exact: true });
/** The owner's Deals page: the registrations that wait, and the list. */
const waiting = (page: Page) => main(page).getByRole('list', { name: COPY.REGISTRATIONS_WAITING, exact: true }).getByRole('listitem');
const listed = (page: Page, name: string) => main(page).getByRole('list', { name: COPY.DEALS_LIST, exact: true }).getByRole('listitem').filter({ hasText: name });
/** The partner's Deals tab: a deal's row there. */
const dealRow = (page: Page, name: string) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE }).getByRole('listitem').filter({ hasText: name });
/** A stage's match on the CRM panel: named with its pipeline's name (two pipelines may share a stage's name). */
const stageMatch = (crm: Locator, pipeline: string, stage: string) => crm.getByRole('combobox', { name: `${pipeline} ${stage}`, exact: true });

/** Integrations: HubSpot's own row opens its side panel; paste the test server's Service Key, Connect. */
async function connectHubSpot(page: Page, hubspot: FakeHubSpot): Promise<Locator> {
  await page.goto('/integrations');
  await main(page).getByRole('button', { name: COPY.INTEGRATION_ACTION_NAMED(COPY.INTEGRATION_CONNECT, HUBSPOT) }).click();
  const crm = crmPanel(page);
  await crm.getByLabel(COPY.HUBSPOT_KEY_LABEL).fill(hubspot.key);
  await crm.getByRole('button', { name: COPY.CRM_CONNECT, exact: true }).click();
  return crm;
}

/**
 * Ticks and unticks the pipelines by name, whatever was ticked before (the default only, as proposed before a match, or
 * as saved), and picks the one new deals go to when `forNew` names one.
 */
async function pickPipelines(crm: Locator, pick: { ticked: string[]; unticked: string[]; forNew?: string }) {
  const pipelines = crm.getByRole('region', { name: COPY.HUBSPOT_PIPELINES_TITLE, exact: true });
  await expect(pipelines.getByRole('checkbox')).toHaveCount(PIPELINES.length);
  for (const name of pick.ticked) await pipelines.getByRole('checkbox', { name, exact: true }).check();
  for (const name of pick.unticked) await pipelines.getByRole('checkbox', { name, exact: true }).uncheck();
  if (pick.forNew !== undefined) {
    await pipelines.getByRole('listitem').filter({ hasText: pick.forNew }).getByRole('radio', { name: COPY.HUBSPOT_PIPELINE_FOR_NEW }).check();
  }
}

/** The sales pipeline's stages, each with Desk's proposal. */
async function expectSalesProposals(crm: Locator) {
  for (const [stage, desk] of SALES_PROPOSALS) await expect(stageMatch(crm, SALES, stage), stage).toHaveValue(desk);
}

/** A tag for this test's addresses, so it finds only its own (the MAP spec's). */
const emailTag = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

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

/** Litware as a reseller, signed 5 days ago, with its MAP (crm-write.spec.ts's signedPartner). */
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

/** Copy link in `name`'s Access panel, where the browser refuses the clipboard: the link shows in a field (crm-write.spec.ts's). */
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

/** Registers a deal on the form at /p, once the page's scripts run, and waits for its own answer (crm-write.spec.ts's). */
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
  await expect(main(guest).locator('section', { has: guest.getByRole('heading', { name: COPY.MY_REGISTRATIONS, exact: true }) })
    .getByRole('listitem').filter({ hasText: deal.customer })).toHaveCount(1);
}

// Hosted only: a company server runs the same CRM commands on its own database, and crm.spec.ts and crm-write.spec.ts
// check them there with Twenty. One test at a time, in order: each starts HubSpot's test server on the one port the
// e2e servers know.
test.describe('connecting HubSpot (hosted only: a company server runs the same CRM commands, checked there with Twenty)', { tag: '@drive-only' }, () => {
  test.describe.configure({ mode: 'serial' });
  let hubspot: FakeHubSpot;
  test.beforeEach(async () => {
    hubspot = await startFakeHubSpot({ port: 3810 });
    hubspot.seed.pipelines(PIPELINES);
  });
  test.afterEach(async ({ page }) => {
    // A connection left behind is read by every later run of the job, at this test server once it is gone, and counts
    // as failed in the other CRM specs' runs: off, as Disconnect leaves it. Before any sign-in this does nothing. The
    // test server closes whatever happens, so the next test can start its own on the one port (fix wave S10).
    try {
      await page.request.post('/api/test-seed', { data: { fixture: 'crmDisconnect' } });
    } finally {
      await hubspot.close();
    }
  });

  test('connect with a key, add the field Partner, tick one of two pipelines, match the proposed stages, and read a deal with Desk’s choice', async ({ page }) => {
    // A signed-in owner with the sample book: Litware Group is the partner the seller picks, Lucerne Publishing has exited.
    await page.goto('/api/test-auth?name=HubSpot%20Owner&next=/partners');
    await expect(page).toHaveURL(/\/partners/);
    const { accountIds } = await seed<{ accountIds: string[] }>(page, { fixture: 'sample' });
    const litwareAccount = accountIds[SAMPLE.litware]!;

    // Connect with the Service Key: HubSpot has no field labeled Partner, so the panel says what Desk adds.
    const crm = await connectHubSpot(page, hubspot);
    await expect(crm.getByRole('heading', { name: COPY.CRM_PREVIEW_TITLE(HUBSPOT) })).toBeVisible();
    await expect(crm.getByText(COPY.HUBSPOT_PREVIEW_FIELD(COPY.HUBSPOT_FIELD_LABEL))).toBeVisible();
    await crm.getByRole('button', { name: COPY.CRM_SET_UP(HUBSPOT) }).click();
    await expect(crm.getByRole('heading', { name: COPY.HUBSPOT_PIPELINES_TITLE, exact: true })).toBeVisible();

    // HubSpot has the field now, in Desk's words and group: one choice per partner company, its value the account's id,
    // and the company whose every partner type has ended hidden.
    const field = await hubspotApi<HubSpotProperty>(hubspot, 'GET', `${PROPERTIES}/${DESK_FIELD}`);
    expect(field).toMatchObject({
      label: COPY.HUBSPOT_FIELD_LABEL, type: 'enumeration', fieldType: 'select', groupName: DESK_GROUP, description: DESK_DESCRIPTION,
    });
    expect(field.options).toContainEqual(expect.objectContaining({ label: LITWARE, value: litwareAccount, hidden: false }));
    expect(field.options).toContainEqual(expect.objectContaining({ label: 'Lucerne Publishing', value: accountIds[SAMPLE.lucerne]!, hidden: true }));

    // A seller picks Litware on a deal in HubSpot: Desk's choice, in the sales pipeline.
    await hubspot.seed.putDeal({
      ...BASE, id: '549684900001', name: 'Alpine rollout', company: ALPENWERK, partnerCompanyIds: [litwareAccount],
      stage: 'default:qualifiedtobuy', amount: { value: 12000, currency: 'EUR' },
    });

    // Two pipelines: before a match Desk proposes HubSpot's own, the sales pipeline, ticked and for new deals (Ruling 29).
    const proposed = crm.getByRole('region', { name: COPY.HUBSPOT_PIPELINES_TITLE, exact: true });
    await expect(proposed.getByRole('checkbox', { name: SALES, exact: true })).toBeChecked();
    await expect(proposed.getByRole('checkbox', { name: RENEWALS, exact: true })).not.toBeChecked();
    // The sales pipeline holds partner deals, the renewals don't. Only the ticked one's stages are matched, each with
    // Desk's proposal.
    await pickPipelines(crm, { ticked: [SALES], unticked: [RENEWALS] });
    await expectSalesProposals(crm);
    await expect(crm.getByRole('combobox', { name: new RegExp(`^${RENEWALS} `) })).toHaveCount(0);
    await crm.getByRole('button', { name: COPY.CRM_STAGES_SAVE }).click();

    // Desk's own field: no partner to match; Desk keeps the choices up to date.
    await expect(crm.getByRole('heading', { name: COPY.CRM_PARTNERS_TITLE })).toBeVisible();
    await expect(crm.getByText(COPY.HUBSPOT_PARTNERS_OURS(COPY.HUBSPOT_FIELD_LABEL))).toBeVisible();
    await crm.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(HUBSPOT))).toBeVisible();
    await expect(crm.getByText(COPY.CRM_FIRST_READ(HUBSPOT, 1, 0))).toBeVisible();
    await expect(crm.getByRole('link', { name: HOME, exact: true })).toHaveAttribute('href', HOME);

    // The deal fills the list, from HubSpot: its value, the stage its HubSpot stage is matched to, and its link there.
    await page.goto('/deals');
    await expect(main(page).getByText(/^Stages and values come from HubSpot, last read /)).toBeVisible();
    await expect(main(page).getByRole('button', { name: COPY.ADD_DEAL })).toHaveCount(0);
    const alpine = listed(page, ALPENWERK.name);
    await expect(alpine).toContainText('12,000');
    await expect(alpine).toContainText(DEAL_STAGE_LABELS.first_call);
    await expect(alpine.getByRole('link', { name: COPY.CRM_OPEN(HUBSPOT) })).toHaveAttribute('href', dealLink('549684900001'));
    // The partner's own Deals tab: HubSpot wrote it last, and holds it.
    await page.goto(`/partners/${litwareAccount}?type=reseller&tab=deals`);
    await expect(dealRow(page, ALPENWERK.name).getByText(COPY.DEAL_LAST_UPDATED_BY(COPY.CRM_STAMP(HUBSPOT)))).toBeVisible();
    await expect(main(page).getByText(COPY.CRM_HELD(HUBSPOT)).first()).toBeVisible();
  });

  test('the account’s own dropdown: use this field, the matching step proposes the choice with the partner’s name, and the deal with it comes in', async ({ page }) => {
    await page.goto('/api/test-auth?name=HubSpot%20Matcher&next=/partners');
    await expect(page).toHaveURL(/\/partners/);
    const { accountIds } = await seed<{ accountIds: string[] }>(page, { fixture: 'sample' });

    // HubSpot has a dropdown Partner the account made: a choice for Litware Group and one for a partner Desk doesn't
    // have. A seller picked each on a deal.
    const theirs: CrmAccountField = {
      name: 'partner', label: 'Partner', type: 'select', choices: [
        { value: 'litware_group', label: LITWARE, hidden: false }, { value: 'blue_yonder', label: 'Blue Yonder Partners', hidden: false },
      ],
    };
    await hubspot.seed.accountField(theirs);
    for (const [id, name, company, stage, choice] of [
      ['549684900002', 'Harbor upgrade', HAFENBAU, 'default:presentationscheduled', 'litware_group'],
      ['549684900003', 'Lakeside deal', SEEBLICK, 'default:appointmentscheduled', 'blue_yonder'],
    ] as const) {
      await hubspot.seed.putDeal({ ...BASE, id, name, company, partnerCompanyIds: [], stage, amount: { value: 8000, currency: 'EUR' } });
      await hubspotApi(hubspot, 'PATCH', `${DEALS}/${id}`, { properties: { partner: choice } });
    }

    // Connect: the panel offers the account's dropdown, or a new field. Use this field.
    const crm = await connectHubSpot(page, hubspot);
    await expect(crm.getByText(COPY.HUBSPOT_FIELD_THEIRS)).toBeVisible();
    await crm.getByRole('radio', { name: COPY.HUBSPOT_FIELD_USE, exact: true }).check();
    await crm.getByRole('button', { name: COPY.CRM_SET_UP(HUBSPOT) }).click();

    await pickPipelines(crm, { ticked: [SALES], unticked: [RENEWALS] });
    await expectSalesProposals(crm);
    await crm.getByRole('button', { name: COPY.CRM_STAGES_SAVE }).click();

    // The matching step: Litware gets the choice with its name, a partner without one a new choice. Before the save it
    // says that the deals with a matched choice come in, shared with that partner.
    await expect(crm.getByRole('heading', { name: COPY.CRM_PARTNERS_TITLE })).toBeVisible();
    await expect(crm.getByText(COPY.HUBSPOT_PARTNERS_SHARED)).toBeVisible();
    await expect(crm.getByRole('combobox', { name: LITWARE, exact: true })).toHaveValue('litware_group');
    const northwind = crm.getByRole('combobox', { name: 'Northwind Consulting', exact: true });
    await expect(northwind).toHaveValue('');
    await expect(northwind.locator('option:checked')).toHaveText(COPY.HUBSPOT_NEW_CHOICE);
    await crm.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(HUBSPOT))).toBeVisible();
    // Only the deal with Litware's choice: the other choice matches no partner, and its deal stays outside Desk.
    await expect(crm.getByText(COPY.CRM_FIRST_READ(HUBSPOT, 1, 0))).toBeVisible();

    // The account's own choices stay as they were, first and in their order; Desk added one for a partner without one,
    // and none for Litware.
    const field = await hubspotApi<HubSpotProperty>(hubspot, 'GET', `${PROPERTIES}/partner`);
    expect(field.options.slice(0, 2).map(({ label, value, hidden }) => ({ label, value, hidden }))).toEqual(theirs.choices);
    expect(field.options).toContainEqual(expect.objectContaining({ label: 'Northwind Consulting', value: accountIds[SAMPLE.northwind]!, hidden: false }));
    expect(field.options.filter((o) => o.label === LITWARE)).toHaveLength(1);

    await page.goto('/deals');
    const harbor = listed(page, HAFENBAU.name);
    await expect(harbor).toContainText('8,000');
    await expect(harbor).toContainText(DEAL_STAGE_LABELS.demo);
    await expect(harbor.getByRole('link', { name: COPY.CRM_OPEN(HUBSPOT) })).toHaveAttribute('href', dealLink('549684900002'));
    await expect(listed(page, SEEBLICK.name)).toHaveCount(0);
  });

  test('accept a registration: HubSpot holds the new deal in the pipeline for new deals, with the partner’s choice', async ({ page, browser }) => {
    test.setTimeout(300_000);
    const tag = emailTag();

    // Litware, signed, with Lena Ortiz a seller in People.
    const { accountId } = await signedPartner(page, 'HubSpot Writer', tag);
    await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', title: 'Sales lead', role: 'seller', emailTag: tag });

    // Connect, add the field Partner; both pipelines hold partner deals, and new deals go to the renewals.
    const crm = await connectHubSpot(page, hubspot);
    await crm.getByRole('button', { name: COPY.CRM_SET_UP(HUBSPOT) }).click();
    await pickPipelines(crm, { ticked: [SALES, RENEWALS], unticked: [], forNew: RENEWALS });
    await expectSalesProposals(crm);
    // The renewals' stages are matched too: Open is Registered, where a new deal starts.
    for (const [stage, desk] of [['Open', 'registered'], ['Won', 'won'], ['Lost', 'lost']] as const) {
      await expect(stageMatch(crm, RENEWALS, stage), stage).toHaveValue(desk);
    }
    await crm.getByRole('button', { name: COPY.CRM_STAGES_SAVE }).click();
    await crm.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }).click();
    await expect(crm.getByText(COPY.CRM_CONNECTED(HUBSPOT))).toBeVisible();
    await expect(crm.getByText(COPY.CRM_FIRST_READ(HUBSPOT, 0, 0))).toBeVisible();

    // Lena registers a deal at /p.
    const lenaLink = await copyLink(page, accountId, 'Lena Ortiz');
    const { guest } = await openAsGuest(browser, lenaLink);
    await expect(guest).toHaveURL(/\/p$/);
    await register(guest, { customer: 'Nordlicht Optik', website: 'nordlicht.example', name: 'Store rollout', value: 15000 });

    // Accept with Create: HubSpot has no company at nordlicht.example, so Create is the one way, picked.
    await page.goto('/deals');
    await waiting(page).filter({ hasText: 'Nordlicht Optik' }).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }).click();
    const answer = page.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Nordlicht Optik') });
    await expect(answer.getByText(COPY.REGISTRATION_CRM_NONE(HUBSPOT))).toBeVisible();
    await expect(answer.getByRole('radio', { name: COPY.REGISTRATION_CRM_CREATE(HUBSPOT) })).toBeChecked();
    const created = actionAnswer(page, '"mode":"create"');
    await answer.getByRole('button', { name: COPY.REGISTRATION_ACCEPT, exact: true }).click();
    await created;
    await expect(answer).toBeHidden();

    // HubSpot holds the deal in the renewals, at Open (Registered), with Litware's choice and the value in euros...
    const found = await hubspotApi<{ results: Array<{ id: string; properties: Record<string, string | null> }> }>(hubspot, 'POST', `${DEALS}/search`, {
      filterGroups: [{ filters: [{ propertyName: 'dealname', operator: 'EQ', value: 'Store rollout' }] }],
      properties: ['pipeline', 'dealstage', 'amount', 'deal_currency_code', DESK_FIELD], limit: 10,
    });
    expect(found.results).toHaveLength(1);
    const made = found.results[0]!;
    expect(made.properties).toMatchObject({
      pipeline: RENEWALS_ID, dealstage: '6549073092', [DESK_FIELD]: accountId, amount: '15000', deal_currency_code: 'EUR',
    });
    // ... its company the customer, made at its website, as the deal's primary company.
    const companies = await hubspotApi<{ results: Array<{ id: string; properties: { name: string } }> }>(hubspot, 'POST', `${COMPANIES}/search`, {
      filterGroups: [{ filters: [{ propertyName: 'domain', operator: 'EQ', value: 'nordlicht.example' }] }], properties: ['name', 'domain'], limit: 10,
    });
    expect(companies.results.map((c) => c.properties.name)).toEqual(['Nordlicht Optik']);
    const deal = await hubspotApi<{ associations?: { companies: { results: Array<{ id: string; type: string }> } } }>(
      hubspot, 'GET', `${DEALS}/${made.id}?associations=companies`,
    );
    expect(deal.associations?.companies.results).toContainEqual({ id: companies.results[0]!.id, type: 'deal_to_company' });

    // The Deals list shows it with its link into HubSpot, and the partner's tab says HubSpot holds it.
    await page.reload();
    await expect(listed(page, 'Nordlicht Optik').getByRole('link', { name: COPY.CRM_OPEN(HUBSPOT) })).toHaveAttribute('href', dealLink(made.id));
    await page.goto(`/partners/${accountId}`);
    await openPartnerTab(page, 'deals');
    await expect(dealRow(page, 'Nordlicht Optik').getByText(COPY.CRM_HELD(HUBSPOT)).first()).toBeVisible();
  });
});
