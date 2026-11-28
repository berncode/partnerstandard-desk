import { COPY, DEAL_LEAD_LABELS, DEAL_STAGE_LABELS, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import { OPERATING_MODEL_ORDER, OPERATING_MODELS, PARTNER_CATEGORY_INFO, PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { openPartnerTab, openPeopleList } from './partner-tabs';
import { actionAnswer } from './saves';

// The operating models and the deal-flow agreement, end to end (plan operating-models, task 10), in both editions as the
// other specs are: Strategy's page of the four models and the line on a program; a channel review's numbers, share,
// questions and sellers, held and in a summary; the deal-flow agreement on the partner's Deals, on a deal's row, on the
// board and on the page of the person at the partner; Markets on a technology partner; and an API key setting an
// agreement. The words come from the app's own copy and the method; the helpers are joint-pipeline.spec.ts's,
// partner-view.spec.ts's, rest-api.spec.ts's and saves.ts', copied (a spec imports no other spec).

/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { contoso: 2, litware: 4, tailspin: 5 } as const;
const LITWARE = 'Litware Group';
const TAILSPIN = 'Tailspin Solutions';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const M = OPERATING_MODELS;
const L = DEAL_LEAD_LABELS;

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

/** Berlin's today, moved by `days`, as YYYY-MM-DD: the owner's time zone, which the browser has in e2e (playwright.config.ts). */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A YYYY-MM-DD day as the board writes it: "3 Nov", with the year only when it is not this year. */
function shortLabel(date: string): string {
  const [year, month, d] = date.split('-').map(Number);
  return date.slice(0, 4) === iso(0).slice(0, 4) ? `${d} ${MONTHS[month! - 1]}` : `${d} ${MONTHS[month! - 1]} ${year}`;
}

/** The day core stamps on a save (the UTC date of its clock), which a deal's "since" takes: read right after the save's answer. */
const stampDay = (): string => new Date().toISOString().slice(0, 10);

const main = (page: Page) => page.getByRole('main');
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** A page opened, and waited for until the server and the client are quiet: hydrated before a click. */
async function go(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
}
/** The company's Deals section on the partner's page, a deal's row there, and its two controls. */
const dealsArea = (page: Page) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE });
const dealRow = (page: Page, customer: string) => dealsArea(page).getByRole('listitem').filter({ hasText: customer });
const stageOf = (row: ReturnType<typeof dealRow>) => row.getByLabel(COPY.DEAL_FIELD_STAGE, { exact: true });
const leadOf = (row: ReturnType<typeof dealRow>) => row.getByLabel(COPY.DEAL_FIELD_LEAD, { exact: true });
/** The deal-flow line atop the Deals section. */
const flowLine = (page: Page, partner: string) => dealsArea(page).getByRole('group', { name: COPY.DEAL_FLOW_TITLE(partner), exact: true });
/** A column of the Deals board, by its stage. */
const column = (page: Page, stage: keyof typeof DEAL_STAGE_LABELS) => main(page).getByRole('region', { name: DEAL_STAGE_LABELS[stage], exact: true });

/** A tag for this test's addresses, so it finds only its own (the MAP spec's). */
const emailTag = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

async function signIn(page: Page, name: string, next = '/partners') {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=${next}`);
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

/**
 * Litware as a reseller, signed 5 days ago (partner-view.spec.ts's signedPartner, without the MAP's people), with the
 * sample's other partners: answers Litware's ids.
 */
async function signedLitware(page: Page, name: string, tag: string): Promise<{ accountId: string; partnerId: string }> {
  await signIn(page, name);
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const partnerId = partnerIds[SAMPLE.litware]!;
  await seed(page, { fixture: 'map', partnerId, health: 'on_track', people: true, emailTag: tag });
  const accountId = accountIds[SAMPLE.litware]!;
  await go(page, `/partners/${accountId}`);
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
  await guest.waitForLoadState('networkidle');
  return { context, guest };
}

/**
 * Copy link in `name`'s Access panel, once the panel shows `ticks` ticked: where the browser refuses the clipboard, the
 * link shows in a field to copy (joint-pipeline.spec.ts's). No email is sent, so the run stays well under the hourly limits.
 */
async function copyLink(page: Page, accountId: string, name: string, ticks: readonly string[]): Promise<string> {
  await go(page, `/partners/${accountId}`);
  const people = await openPeopleList(page);
  await people.getByRole('button', { name: COPY.ACCESS_FOR(name) }).click();
  const panel = people.getByRole('group', { name: COPY.ACCESS_FOR(name) });
  for (const tick of ticks) await expect(panel.getByRole('checkbox', { name: tick })).toBeChecked();
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  });
  await panel.getByRole('button', { name: COPY.MAP_COPY_LINK }).click();
  const field = panel.getByLabel(COPY.MAP_LINK_FOR(name), { exact: true });
  await expect(field).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
  return field.inputValue();
}

const reviewPath = (mapId: string) => `/plans/${mapId}/review`;
const waitUntilSaved = async (page: Page) => expect(main(page).getByRole('status').filter({ hasText: 'Saving…' })).toHaveCount(0);

test('Strategy lists Operating models after Programs; the Channel page reads the model; a reseller program says its partners follow it', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'Model Reader', '/operating-models');
  await page.waitForLoadState('networkidle');

  // 1. The sidebar: Operating models right after Programs. The list: the four models, each a link to its page.
  const links = page.getByRole('complementary').getByRole('navigation', { name: 'Main menu' }).getByRole('link');
  await expect.poll(async () => {
    const names = await links.allTextContents();
    return names.indexOf(COPY.NAV_OPERATING_MODELS) - names.indexOf(COPY.NAV_PROGRAMS);
  }).toBe(1);
  await expect(page.getByRole('complementary').getByRole('link', { name: COPY.NAV_OPERATING_MODELS, exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(COPY.NAV_OPERATING_MODELS);
  await expect(main(page).getByRole('listitem')).toHaveCount(4);
  for (const category of OPERATING_MODEL_ORDER) {
    await expect(main(page).getByRole('link', { name: M[category].title, exact: true })).toHaveAttribute('href', `/operating-models/${category}`);
  }

  // 2. The Channel page: its name, the line that it is PartnerStandard's, a number with what it counts, a question; read only.
  await main(page).getByRole('link', { name: M.channel.title, exact: true }).click();
  await expect(page).toHaveURL(/\/operating-models\/channel$/);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(COPY.OPERATING_MODEL_NAME(M.channel.title));
  await expect(main(page)).toContainText(COPY.OPERATING_MODEL_TOP(PARTNER_CATEGORY_INFO.channel.shortName));
  const sellers = M.channel.scorecard[1]!;
  expect(sellers.name).toBe('Sellers at the partner');
  await expect(main(page).getByText(sellers.name, { exact: true })).toBeVisible();
  await expect(main(page).getByText(sellers.definition, { exact: true })).toBeVisible();
  await expect(main(page).getByText(M.channel.questions.results, { exact: true })).toBeVisible();
  await expect(main(page).getByRole('button')).toHaveCount(0);
  await expect(main(page).getByRole('textbox')).toHaveCount(0);

  // 3. A phone: nothing scrolls sideways on the list or on a model (Product has the most text of the four).
  await page.setViewportSize({ width: 375, height: 800 });
  await go(page, '/operating-models');
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  await go(page, '/operating-models/product');
  await expect(main(page).getByRole('heading', { level: 1, name: COPY.OPERATING_MODEL_NAME(M.product.title) })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  // 4. A reseller program's step says its partners follow the Channel model, and the line opens it.
  const { programIds } = await seed<{ programIds: string[] }>(page, { fixture: 'programs' });
  await go(page, `/programs/${programIds[0]}/why`);
  const follows = main(page).getByRole('link', { name: COPY.PROGRAM_FOLLOWS_MODEL(M.channel.title), exact: true });
  await expect(follows).toHaveAttribute('href', '/operating-models/channel');
  await follows.click();
  await expect(page).toHaveURL(/\/operating-models\/channel$/);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(COPY.OPERATING_MODEL_NAME(M.channel.title));

  // 5. A reseller partner's header (Tailspin) links to the same page.
  const { accountIds } = await seed<{ accountIds: string[] }>(page, { fixture: 'sample' });
  await go(page, `/partners/${accountIds[SAMPLE.tailspin]}?type=reseller`);
  const inHeader = main(page).getByTestId('type-header').getByRole('link', { name: COPY.OPERATING_MODEL_NAME(M.channel.title), exact: true });
  await expect(inHeader).toHaveAttribute('href', '/operating-models/channel');
  await inHeader.click();
  await expect(page).toHaveURL(/\/operating-models\/channel$/);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(COPY.OPERATING_MODEL_NAME(M.channel.title));
});

/** What Next.js 16.4.6 sends for an address that calls notFound() after the shell streamed: found by running it. */
const FOUND_STATUS = 200;

test('an address that is not one of the four models shows the not-found page', async ({ page }) => {
  // [Task 6's review] notFound() is called inside a Suspense child, after the page's shell streamed. The guide of
  // notFound() (next/dist/docs/01-app/03-api-reference/04-functions/not-found.md, "Calling notFound() after streaming has
  // started") says that response keeps its 200; this test says what a person gets, and pins the status that was found.
  await signIn(page, 'Model Seeker');
  const response = await page.goto('/operating-models/other');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('This page could not be found.')).toBeVisible();
  expect(response?.status()).toBe(FOUND_STATUS);
});

test('a channel review asks Channel’s numbers first, works out the rate, asks its questions and lists the sellers; held, it keeps the numbers, not the names; a summary with the scorecard shows the rate', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const tag = emailTag();
  await signIn(page, 'Channel Reviewer');
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const accountId = accountIds[SAMPLE.tailspin]!;
  const partnerId = partnerIds[SAMPLE.tailspin]!;
  const { mapId } = await seed<{ mapId: string }>(page, { fixture: 'map', partnerId, health: 'on_track', people: true, emailTag: tag });
  await seed(page, { fixture: 'contact', accountId, name: 'Ben Kim', title: 'Partner lead', role: 'seller', emailTag: tag });
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind' });

  // 1. On Tailspin's Deals, Ben becomes the deal's owner at the partner: his line on the review will name it.
  await go(page, `/partners/${accountId}?type=reseller&tab=deals`);
  await openPartnerTab(page, 'deals');
  const owner = dealsArea(page).getByRole('listitem').filter({ hasText: 'Northwind' }).getByLabel(COPY.DEAL_FIELD_PARTNER_OWNER, { exact: true });
  const ownerSaved = actionAnswer(page, '"partnerOwnerId"');
  await owner.selectOption({ label: 'Ben Kim' });
  await ownerSaved;

  // 2. The prep: Channel's three lines first, in the model's order; two typed numbers make the rate.
  await go(page, reviewPath(mapId));
  await main(page).getByRole('button', { name: COPY.REVIEW_START_PREP }).click();
  const [active, sellersAt, rate] = M.channel.scorecard;
  const rows = main(page).getByRole('rowheader');
  await expect(rows.nth(0)).toContainText(active!.name);
  await expect(rows.nth(1)).toContainText(sellersAt!.name);
  await expect(rows.nth(2)).toContainText(rate!.name);
  const rateRow = main(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(`^${rate!.name}`) }) });
  await expect(rateRow).toBeVisible();
  const activeBox = main(page).getByRole('textbox', { name: COPY.REVIEW_ACTUAL_OF(active!.name), exact: true });
  await activeBox.fill('2');
  await activeBox.press('Enter');
  const sellersBox = main(page).getByRole('textbox', { name: COPY.REVIEW_ACTUAL_OF(sellersAt!.name), exact: true });
  await sellersBox.fill('4');
  await sellersBox.press('Enter');
  await expect(rateRow).toContainText('50%');
  await waitUntilSaved(page);

  // 3. The three questions of the category, one under each area; the sellers with what the deals list shows.
  const notes = main(page).getByRole('note', { name: COPY.REVIEW_QUESTION_LABEL });
  for (const question of Object.values(M.channel.questions)) await expect(main(page).getByText(question, { exact: true })).toBeVisible();
  await expect(notes).toHaveCount(3);
  await expect(main(page).getByRole('heading', { name: COPY.REVIEW_SELLERS_TITLE(TAILSPIN, 1) })).toBeVisible();
  // Ben's line: not ticked as an active seller, so his name, then what the deals list shows he did.
  const benLine = COPY.REVIEW_SELLER_LINE('Ben Kim', false, { registered: 0, open: [DEAL_STAGE_LABELS.registered], won: [], lost: [] });
  await expect(main(page).getByRole('listitem').filter({ hasText: `${benLine.name}${benLine.rest}` })).toHaveCount(1);

  // 4. A summary with the scorecard closes the prep and sends it. The held review keeps the numbers and the rate, not the names.
  const { reviewId, url } = await seed<{ reviewId: string; url: string }>(page, { fixture: 'sentSummary', mapId, includeScorecard: true });
  await go(page, `${reviewPath(mapId)}/${reviewId}`);
  const held = main(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(`^${rate!.name}`) }) });
  await expect(held).toContainText('50%');
  await expect(main(page).getByRole('heading', { name: COPY.REVIEW_SELLERS_TITLE(TAILSPIN, 1) })).toHaveCount(0);
  await expect(main(page).getByText(COPY.REVIEW_SELLERS_NONE)).toHaveCount(0);

  // 5. The person at the partner, in a fresh browser: the rate in the summary's table, none of our questions.
  const { context, guest } = await openAsGuest(browser, url);
  const shared = main(guest).getByRole('row').filter({ hasText: rate!.name });
  await expect(shared).toContainText('50%');
  await expect(guest.getByRole('note', { name: COPY.REVIEW_QUESTION_LABEL })).toHaveCount(0);
  for (const question of Object.values(M.channel.questions)) await expect(guest.getByText(question)).toHaveCount(0);
  await expect(guest.getByText('Ben Kim')).toHaveCount(0);
  await context.close();
});

test('the deal-flow agreement: set on the partner’s Deals, shown on the row and the board, changed on one deal until it moves; the person at the partner reads it in their words', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const OWNER = 'Flow Setter';
  const tag = emailTag();
  const { accountId, partnerId } = await signedLitware(page, OWNER, tag);
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind' });
  await seed(page, { fixture: 'contact', accountId, name: 'Ben Kim', title: 'Partner lead', role: 'contact', emailTag: tag });

  // 1. Litware's Deals: nothing is agreed; Edit opens the four choices; Demo is Together, Negotiation is Partner leads.
  await go(page, `/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const line = flowLine(page, LITWARE);
  await expect(line).toContainText(COPY.DEAL_FLOW_NONE);
  await line.getByRole('button', { name: COPY.DEAL_FLOW_EDIT }).click();
  const toDemo = actionAnswer(page, '"demo":"together"');
  await line.getByLabel(COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS.demo), { exact: true }).selectOption('together');
  await toDemo;
  // The choice was disabled while the pick saved: it takes the focus back, so a keyboard user keeps their place.
  await expect(line.getByLabel(COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS.demo), { exact: true })).toBeFocused();
  const toNegotiation = actionAnswer(page, '"negotiation":"partner"');
  await line.getByLabel(COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS.negotiation), { exact: true }).selectOption('partner');
  await toNegotiation;
  await line.getByRole('button', { name: COPY.DONE }).click();
  await expect(line.getByRole('button', { name: COPY.DEAL_FLOW_EDIT })).toBeFocused();
  await expect(line.locator(`dt:text-is("${DEAL_STAGE_LABELS.demo}") + dd`)).toHaveText(L.together);
  await expect(line.locator(`dt:text-is("${DEAL_STAGE_LABELS.negotiation}") + dd`)).toHaveText(L.partner);
  await expect(line.locator(`dt:text-is("${DEAL_STAGE_LABELS.registered}") + dd`)).toHaveText(COPY.DEAL_FLOW_NOT_SET);

  // 2. Northwind to Demo: its row follows the agreement, and says so.
  const row = dealRow(page, 'Northwind');
  const stage = stageOf(row);
  const moved = actionAnswer(page, '"stage":"demo"');
  await stage.selectOption('demo');
  await moved;
  const since = stampDay();
  await expect(leadOf(row).locator('option:checked')).toHaveText(COPY.DEAL_LEAD_AS_AGREED(L.together));
  await expect(row).not.toContainText(COPY.DEAL_LEAD_CHANGED);

  // 3. The board: its card ends with the lead.
  await go(page, '/deals?layout=board');
  const card = column(page, 'demo').getByRole('listitem').filter({ hasText: 'Northwind' });
  await expect(card).toContainText(COPY.DEAL_CARD_SINCE_LEAD(shortLabel(since), L.together));

  // 4. Back on the row, this one deal is led by us: "changed for this deal", on the row and on the card.
  await go(page, `/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const changed = actionAnswer(page, '"lead":"us"');
  await leadOf(row).selectOption('us');
  await changed;
  await expect(leadOf(row).locator('option:checked')).toHaveText(L.us);
  await expect(row).toContainText(COPY.DEAL_LEAD_CHANGED);
  await go(page, '/deals?layout=board');
  await expect(card).toContainText(COPY.DEAL_LEAD_SHOWN(L.us, true));

  // 5. To Negotiation: the change is gone, the agreement applies again.
  await go(page, `/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const toNeg = actionAnswer(page, '"stage":"negotiation"');
  await stage.selectOption('negotiation');
  await toNeg;
  await expect(leadOf(row).locator('option:checked')).toHaveText(COPY.DEAL_LEAD_AS_AGREED(L.partner));
  await expect(row).not.toContainText(COPY.DEAL_LEAD_CHANGED);

  // 6. The person at the partner (Ben, every tick) reads the agreement and the lead in their words; nothing to change.
  const benLink = await copyLink(page, accountId, 'Ben Kim', Object.values(PARTNER_ACCESS_LABELS));
  const ben = await openAsGuest(browser, benLink);
  const guest = ben.guest;
  await guest.goto('/p/deals');
  await guest.waitForLoadState('networkidle');
  await expect(main(guest).getByRole('heading', { name: COPY.PARTNER_DEAL_FLOW_TITLE(OWNER) })).toBeVisible();
  const shared = main(guest).getByRole('region', { name: COPY.DEALS_LIST, exact: true }).getByRole('listitem').filter({ hasText: 'Northwind' });
  await expect(shared).toContainText(COPY.SHARED_STAGE_LEAD(DEAL_STAGE_LABELS.negotiation, COPY.DEAL_LEAD_BY(LITWARE)));
  await expect(main(guest).locator(`dt:text-is("${DEAL_STAGE_LABELS.demo}") + dd`)).toHaveText(L.together);
  await expect(main(guest).getByRole('combobox')).toHaveCount(0);
  await expect(guest.getByText(COPY.NAV_OPERATING_MODELS)).toHaveCount(0);
  await expect(guest.getByText(COPY.DEAL_LEAD_CHANGED)).toHaveCount(0);

  // 7. A phone: nothing scrolls sideways, not on the owner's Deals with the choices open, nor on Ben's page.
  await guest.setViewportSize({ width: 375, height: 800 });
  await expect(main(guest).getByRole('heading', { name: COPY.PARTNER_DEAL_FLOW_TITLE(OWNER) })).toBeVisible();
  expect(await noSidewaysScroll(guest)).toBe(true);
  await ben.context.close();
  await page.setViewportSize({ width: 375, height: 800 });
  await go(page, `/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  await expect(flowLine(page, LITWARE)).toBeVisible();
  await flowLine(page, LITWARE).getByRole('button', { name: COPY.DEAL_FLOW_EDIT }).click();
  await expect(flowLine(page, LITWARE).getByLabel(COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS.demo), { exact: true })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
});

test('a technology partner’s Markets says markets are for channel and service partners; a REST key at Change sets an agreement and one at Read can’t', async ({ page, request }) => {
  test.setTimeout(150_000);
  await signIn(page, 'Technology Keeper');
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });

  // 1. Contoso gets a technology partner type through Add partner type; its Recruitment's Markets says why it has no market.
  await go(page, `/partners/${accountIds[SAMPLE.contoso]}`);
  await page.getByRole('button', { name: COPY.ADD_PARTNER_TYPE }).click();
  const dialog = page.getByRole('dialog', { name: COPY.ADD_PARTNER_TYPE });
  await dialog.getByLabel(COPY.FIELD_PARTNER_TYPE).selectOption({ label: PARTNER_TYPE_LABELS.technology });
  const added = actionAnswer(page, '"partnerType":"technology"');
  await dialog.getByRole('button', { name: COPY.ADD, exact: true }).click();
  await added;
  await go(page, `/partners/${accountIds[SAMPLE.contoso]}?type=technology&tab=recruitment`);
  await openPartnerTab(page, 'recruitment');
  await expect(main(page).getByText(COPY.MARKETS_FOR_CHANNEL_SERVICE)).toBeVisible();
  await expect(main(page).getByRole('link', { name: COPY.GO_TO_MARKETS })).toHaveCount(0);
  await expect(main(page).getByText(COPY.GO_TO_MARKETS)).toHaveCount(0);

  // 2. A key at Read reads a model, and cannot set an agreement. A key at Change can: the agreement shows on Tailspin's Deals.
  const tailspin = partnerIds[SAMPLE.tailspin]!;
  const read = await seed<{ key: string }>(page, { fixture: 'apiKey', name: 'n8n read', level: 'read' });
  const change = await seed<{ key: string }>(page, { fixture: 'apiKey', name: 'n8n change', level: 'change' });
  const asRead = { authorization: `Bearer ${read.key}` };
  const asChange = { authorization: `Bearer ${change.key}` };
  expect((await request.get('/api/v1/operating-models/product', { headers: asRead })).status()).toBe(200);
  expect((await request.patch(`/api/v1/deal-flows/${tailspin}`, { headers: asRead, data: { demo: 'together', expectedUpdatedAt: null } })).status()).toBe(403);
  // Before the first deal there is no Deals file: the agreement can't be set yet (the plan's decision 14).
  expect((await request.patch(`/api/v1/deal-flows/${tailspin}`, { headers: asChange, data: { demo: 'together', expectedUpdatedAt: null } })).status()).toBe(404);
  await seed(page, { fixture: 'deal', partnerId: tailspin, customer: 'Northwind' });
  const set = await request.patch(`/api/v1/deal-flows/${tailspin}`, { headers: asChange, data: { demo: 'together', expectedUpdatedAt: null } });
  expect(set.status()).toBe(200);
  await go(page, `/partners/${accountIds[SAMPLE.tailspin]}`);
  await openPartnerTab(page, 'deals');
  await expect(flowLine(page, TAILSPIN).locator(`dt:text-is("${DEAL_STAGE_LABELS.demo}") + dd`)).toHaveText(L.together);
});
