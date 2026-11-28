import { COPY, MAP_ACTIVITY_STATUS_LABELS, PARTNER_ACCESS_LABELS, PARTNER_VIEW_LABELS, REGISTRATION_STATE_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { appUrl, edition } from './edition';
import { openPartnerTab } from './partner-tabs';
import { actionAnswer } from './saves';

// The one view of a person at a partner end to end (partner access, part 2, task 7), in both editions as the other
// specs are: the owner gives people at a signed partner different access, and each sees exactly what was ticked for them
// at /p (Deals, the Mutual Action Plan, business cases, review summaries), and nothing of anyone else's. The words come
// from the app's own copy; the helpers are partner-access.spec.ts's, copied (a spec imports no other spec).

/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;
const LITWARE = 'Litware Group';
const V = PARTNER_VIEW_LABELS;
const PLAN_HEADING = COPY.PARTNER_AS_TYPE(LITWARE, PARTNER_TYPE_LABELS.reseller);

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

/**
 * Today's date in Berlin, moved by `days`, as YYYY-MM-DD. Berlin is the owner's time zone (Settings' default), which every
 * day on screen follows, and the browser's in e2e (playwright.config.ts).
 */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** That day as the screens and the emails write a day: "3 Nov 2026". */
function day(days: number): string {
  const [year, month, date] = iso(days).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date} ${months[month! - 1]} ${year}`;
}

const main = (page: Page) => page.getByRole('main');

/**
 * Litware as a reseller, signed 5 days ago, with a MAP whose people carry the tagged addresses (Lena Ortiz on the
 * partner's side, Ben Ito on ours; partner-access.spec.ts's signedPartner, with the partner type's id too).
 */
async function signedPartner(page: Page, name: string, tag: string): Promise<{ mapId: string; accountId: string; partnerId: string }> {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=/partners`);
  await expect(page).toHaveURL(/\/partners/);
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const partnerId = partnerIds[SAMPLE.litware]!;
  const { mapId } = await seed<{ mapId: string }>(page, { fixture: 'map', partnerId, health: 'on_track', people: true, emailTag: tag });
  const accountId = accountIds[SAMPLE.litware]!;
  await page.goto(`/partners/${accountId}`);
  await page.getByRole('button', { name: 'Mark signed' }).click();
  const dialog = page.getByRole('dialog', { name: /^Mark .* signed$/ });
  await dialog.getByLabel('Date signed').fill(iso(-5));
  await dialog.getByRole('button', { name: 'Mark signed' }).click();
  const signed = actionAnswer(page, '"markSigned"');
  await dialog.getByRole('button', { name: 'Go ahead anyway' }).click();
  await expect(dialog).toBeHidden();
  await signed;
  return { mapId, accountId, partnerId };
}

/** Opens `url` in a fresh browser with no session, as the person the link went to. Its requests are kept, by origin. */
async function openAsGuest(browser: Browser, url: string): Promise<{ context: BrowserContext; guest: Page; origins: Set<string> }> {
  const context = await browser.newContext();
  const origins = new Set<string>();
  context.on('request', (request) => {
    const { protocol, origin } = new URL(request.url());
    if (protocol === 'http:' || protocol === 'https:') origins.add(origin);
  });
  const guest = await context.newPage();
  await guest.goto(url);
  return { context, guest, origins };
}

/** Opens Share on the MAP page and copies a new plan link for `name` (the MAP spec's copyLink). */
async function copyPlanLink(page: Page, mapId: string, name: string): Promise<string> {
  await page.goto(`/plans/${mapId}`);
  await main(page).getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Share this MAP' });
  await dialog.getByRole('button', { name: COPY.MAP_COPY_LINK_FOR(name) }).click();
  const field = dialog.getByLabel(COPY.MAP_LINK_FOR(name), { exact: true });
  await expect(field).toHaveValue(/\/c\/[A-Za-z0-9_-]{43}$/);
  const url = await field.inputValue();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  return url;
}

interface Mail { to: string; subject: string; text: string; html: string; replyTo?: string }

/** A tag for this test's addresses, so it finds only its own emails (the MAP spec's). */
const emailTag = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

/** The emails the test server kept for `to`. */
async function mails(page: Page, to: string): Promise<Mail[]> {
  const res = await page.request.get(`/api/test-mail?to=${encodeURIComponent(to)}`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { messages: Mail[] }).messages;
}

/** The personal link in an email: /p/ and its 43 characters. */
const personalLinkIn = (mail: Mail): string => mail.text.match(/https?:\/\/\S+\/p\/[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/)![0];

/** The signed-in owner's address, as the account menu shows it. */
async function ownerAddress(page: Page, name: string): Promise<string> {
  await page.getByRole('complementary').getByRole('button', { name: `Account: ${name}` }).click();
  const menu = page.getByRole('menu');
  const address = (await menu.textContent())?.match(/test-[a-z0-9]+@example\.test/)?.[0];
  await page.keyboard.press('Escape');
  expect(address).toBeTruthy();
  return address!;
}

/** The People row's Access panel of `name` on the partner's page, opened. */
async function accessPanel(page: Page, accountId: string, name: string) {
  await page.goto(`/partners/${accountId}`);
  const people = page.getByTestId('people-line');
  // The rows with Access sit under Change.
  await people.getByRole('button', { name: COPY.CHANGE_PEOPLE }).click();
  await people.getByRole('button', { name: COPY.ACCESS_FOR(name) }).click();
  return people.getByRole('group', { name: COPY.ACCESS_FOR(name) });
}

/** Send link in `name`'s Access panel, as it is ticked now; gives back the personal link from the email it sent. */
async function sendLink(page: Page, accountId: string, name: string, address: string): Promise<string> {
  const panel = await accessPanel(page, accountId, name);
  await panel.getByRole('button', { name: COPY.MAP_SEND_LINK }).click();
  await expect(panel.getByRole('status')).toHaveText(COPY.MAP_LINK_SENT_TO(address));
  const sent = await mails(page, address);
  return personalLinkIn(sent.at(-1)!);
}

/** The registration form at /p. */
function form(guest: Page) {
  const at = main(guest);
  return {
    customer: at.getByLabel('Customer', { exact: true }),
    website: at.getByLabel('Customer website'),
    work: at.getByLabel('What you have done so far'),
    register: at.getByRole('button', { name: 'Register', exact: true }),
  };
}

/** Registers `customer` on the form the page shows now, once the page's scripts run, and waits for its own answer. */
async function register(guest: Page, customer: string, website: string) {
  await guest.waitForLoadState('networkidle');
  const fields = form(guest);
  await fields.customer.fill(customer);
  await fields.website.fill(website);
  await fields.work.fill('One call so far.');
  const sent = actionAnswer(guest, `"customer":"${customer}"`);
  await fields.register.click();
  await sent;
  await expect(main(guest).getByRole('status')).toHaveText(COPY.REGISTER_DONE(48));
}

const myRows = (guest: Page) => main(guest).locator('section', { has: guest.getByRole('heading', { name: COPY.MY_REGISTRATIONS, exact: true }) }).getByRole('listitem');
const partnerCookie = async (context: BrowserContext) => (await context.cookies()).find((c) => c.name === 'pd_p');
/** The menu row on a kind's page. */
const menuRow = (guest: Page) => main(guest).getByRole('navigation', { name: COPY.PARTNER_PAGE_TITLE });
/** The landing's menu at /p: one row per kind. */
const landing = (guest: Page) => main(guest).getByRole('list').getByRole('link');
/** The company's Deals section on the partner's page. */
const dealsArea = (page: Page) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE });
/** The partner's People section: its Access buttons show only once the access has been read. */
const peopleArea = async (page: Page) => {
  const people = page.getByTestId('people-line');
  // The Access buttons sit in the rows under Change.
  await people.getByRole('button', { name: COPY.CHANGE_PEOPLE }).click();
  return people;
};
/** An activity's row on a link holder's page, where a title they can't rename is text, not a button (the MAP spec's). */
const guestRow = (page: Page, title: string) =>
  main(page).getByRole('listitem').filter({ hasText: title }).filter({ has: page.getByRole('button', { name: /^Status: / }) });
const waitUntilSaved = async (page: Page) => expect(main(page).getByRole('status').filter({ hasText: 'Saving…' })).toHaveCount(0);

/** The row of links of a kind's page: exactly `kinds`, in order, `current` marked as the page the person is on. */
async function expectMenuRow(guest: Page, kinds: string[], current: string) {
  await expect(menuRow(guest).getByRole('link')).toHaveText(kinds);
  await expect(menuRow(guest).getByRole('link', { name: current, exact: true })).toHaveAttribute('aria-current', 'page');
  for (const other of kinds.filter((k) => k !== current)) {
    await expect(menuRow(guest).getByRole('link', { name: other, exact: true })).not.toHaveAttribute('aria-current');
  }
}

/**
 * The HTML of the page at the address the browser is on, from a full load: a page reached by a click holds the server
 * data of the first page loaded, not of this one. Read once the page has settled and its heading shows.
 */
async function fullLoadHtml(guest: Page): Promise<string> {
  await guest.goto(guest.url());
  await guest.waitForLoadState('networkidle');
  await expect(main(guest).getByRole('heading', { level: 1 })).toBeVisible();
  return guest.content();
}

/** A kind the person may not open: its name, the note, and the person still signed in. */
async function expectNotShared(guest: Page, label: string, signedInAs: string) {
  await expect(main(guest).getByRole('heading', { level: 1 })).toHaveText(label);
  await expect(main(guest)).toContainText(COPY.PARTNER_VIEW_NOT_SHARED);
  await expect(main(guest)).toContainText(signedInAs);
  await expect(main(guest).getByRole('button', { name: COPY.SIGN_OUT })).toBeVisible();
}

/**
 * On the database edition the work stays in the company's own database: every request the people's browsers made went
 * to the app's own address, and no page of the view speaks of Google, Drive or Sheets (database-edition.spec.ts's check).
 */
async function staysHome(guests: Array<{ guest: Page; origins: Set<string> }>) {
  if (edition() !== 'database') return;
  const home = new URL(appUrl()).origin;
  for (const { guest, origins } of guests) {
    expect([...origins]).toEqual([home]);
    expect(await guest.locator('body').innerText()).not.toMatch(/\bGoogle\b|\bDrive\b|\bSheets\b/);
  }
}

test('a contact sees every shared deal, the case and the summary; untick and Turn off end them, the case link stays open', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const tag = emailTag();
  const ben = `ben.kim+${tag}@example.com`;
  const lena = `lena.ortiz+${tag}@example.com`;
  const OWNER = 'Access Holder';

  // 1. Litware, signed, with its MAP; Ben Kim a contact and Lena Ortiz a seller in People; a deal; a shared case; a sent summary.
  const { mapId, accountId, partnerId } = await signedPartner(page, OWNER, tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Ben Kim', title: 'Partner lead', role: 'contact', emailTag: tag });
  await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', title: 'Sales lead', role: 'seller', emailTag: tag });
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind', value: 12000, nextStep: 'Demo on Friday' });
  const { caseId } = await seed<{ caseId: string }>(page, { fixture: 'case', partnerId });
  const { url: firstCaseUrl } = await seed<{ url: string }>(page, { fixture: 'shareCase', caseId });
  const { url: summaryUrl } = await seed<{ reviewId: string; url: string }>(page, { fixture: 'sentSummary', mapId });

  // 2. Ben's Access panel: a contact starts with all four ticks, before any link. Send link emails his.
  const benPanel = await accessPanel(page, accountId, 'Ben Kim');
  for (const label of Object.values(PARTNER_ACCESS_LABELS)) await expect(benPanel.getByRole('checkbox', { name: label })).toBeChecked();
  await expect(benPanel).toContainText(COPY.ACCESS_NO_LINK_YET);
  const benLink = await sendLink(page, accountId, 'Ben Kim', ben);

  // 3. Ben's /p is the menu of his three kinds: Deals, Business case, Reviews. No plan: he is not in the MAP's People.
  const benAt = await openAsGuest(browser, benLink);
  const benGuest = benAt.guest;
  await expect(benGuest).toHaveURL(/\/p$/);
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toHaveText(COPY.PARTNER_VIEW_TITLE(OWNER));
  await expect(landing(benGuest)).toHaveText([V.deals, V.cases, V.reviews]);
  await expect(main(benGuest)).toContainText(COPY.REGISTER_SIGNED_IN_AS('Ben Kim', LITWARE));

  // 4. Lena, a seller with Register deals only, registers Fourth Coffee from her own browser, at the same time.
  const lenaLink = await sendLink(page, accountId, 'Lena Ortiz', lena);
  const lenaAt = await openAsGuest(browser, lenaLink);
  const lenaGuest = lenaAt.guest;
  await lenaGuest.goto('/p/deals');
  await register(lenaGuest, 'Fourth Coffee', 'fourthcoffee.example');
  await expect(myRows(lenaGuest)).toHaveCount(1);
  await expect(myRows(lenaGuest)).toContainText('Fourth Coffee');
  // Her page holds none of what the company shares with Ben.
  await expect(main(lenaGuest)).not.toContainText('Northwind');
  await expect(main(lenaGuest)).not.toContainText('Ben Kim');
  await expect(main(lenaGuest).getByRole('heading', { name: COPY.DEALS_AREA_TITLE })).toHaveCount(0);

  // 5. Ben's Deals: the register form (he holds Register deals), every deal, and every registration from Litware.
  await benGuest.getByRole('link', { name: V.deals, exact: true }).click();
  await expect(benGuest).toHaveURL(/\/p\/deals$/);
  await expectMenuRow(benGuest, [V.deals, V.cases, V.reviews], V.deals);
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toHaveText(COPY.REGISTER_TITLE(OWNER));
  await expect(form(benGuest).customer).toBeVisible();
  const deals = main(benGuest).getByRole('region', { name: COPY.DEALS_LIST, exact: true }).getByRole('listitem');
  await expect(deals).toHaveCount(1);
  await expect(deals).toContainText('Northwind');
  await expect(deals).toContainText(COPY.SHARED_NEXT_STEP('Demo on Friday'));
  const registrations = main(benGuest).getByRole('region', { name: COPY.SHARED_REGISTRATIONS_TITLE(LITWARE) }).getByRole('listitem');
  await expect(registrations).toHaveCount(1);
  await expect(registrations).toContainText('Fourth Coffee');
  await expect(registrations).toContainText(COPY.REGISTERED_BY('Lena Ortiz', day(0)));
  await expect(registrations).toContainText(REGISTRATION_STATE_LABELS.waiting);
  await expect(main(benGuest).getByRole('heading', { name: COPY.MY_REGISTRATIONS, exact: true })).toHaveCount(0);

  // 6. The company's Deals section names exactly the people who can see the list: Ben, not Lena.
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  await expect(dealsArea(page)).toContainText(COPY.DEALS_SEEN_BY(['Ben Kim']));
  await expect(dealsArea(page)).not.toContainText(COPY.DEALS_SEEN_BY(['Lena Ortiz']));

  // 7. Business case: the list, then the case as its own link shows it, with no link address or token in the page.
  await menuRow(benGuest).getByRole('link', { name: V.cases, exact: true }).click();
  await expect(benGuest).toHaveURL(/\/p\/cases$/);
  await expectMenuRow(benGuest, [V.deals, V.cases, V.reviews], V.cases);
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toHaveText(COPY.PARTNER_CASES_TITLE);
  await main(benGuest).getByRole('link', { name: COPY.PARTNER_CASE_ROW(PARTNER_TYPE_LABELS.reseller, day(0)) }).click();
  await expect(benGuest).toHaveURL(new RegExp(`/p/cases/${caseId}$`));
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^What partnering with .+ is worth to ${LITWARE}$`));
  await expect(main(benGuest).getByRole('link', { name: COPY.PARTNER_BACK_CASES })).toBeVisible();
  const caseHtml = await fullLoadHtml(benGuest);
  expect(caseHtml).not.toMatch(/\/s\/[A-Za-z0-9_-]{43}/);
  expect(caseHtml).not.toContain(firstCaseUrl.split('/').at(-1)!);
  // An id typed into the address: the same note as a case no longer shared.
  await benGuest.goto('/p/cases/bc_zzzzzzzzzz');
  await expect(main(benGuest)).toContainText(COPY.PARTNER_CASE_GONE);

  // 8. Reviews: the summary sent today opens from the list, with no link address or token in the page.
  await benGuest.goto('/p/reviews');
  await expectMenuRow(benGuest, [V.deals, V.cases, V.reviews], V.reviews);
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toHaveText(COPY.PARTNER_REVIEWS_TITLE);
  await main(benGuest).getByRole('link', { name: COPY.PARTNER_REVIEW_ROW(day(0)) }).click();
  await expect(benGuest).toHaveURL(new RegExp(`/p/reviews/${mapId}/rv_[0-9a-z]+$`));
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toContainText(LITWARE);
  await expect(main(benGuest).getByRole('link', { name: COPY.PARTNER_BACK_REVIEWS })).toBeVisible();
  const summaryHtml = await fullLoadHtml(benGuest);
  expect(summaryHtml).not.toMatch(/\/r\/[A-Za-z0-9_-]{43}/);
  expect(summaryHtml).not.toContain(summaryUrl.split('/').at(-1)!);
  await benGuest.goto(`/p/reviews/${mapId}/rv_zzzzzzzzzz`);
  await expect(main(benGuest)).toContainText(COPY.PARTNER_SUMMARY_GONE);

  // 9. The owner stops sharing the case: Ben's case page, read again, says it is no longer shared, and the list is empty.
  await benGuest.goto(`/p/cases/${caseId}`);
  await expect(main(benGuest).getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^What partnering with .+ is worth to ${LITWARE}$`));
  await page.goto(`/business-cases/${caseId}/share`);
  await main(page).getByRole('button', { name: 'Stop sharing' }).click();
  const stop = page.getByRole('dialog', { name: `Stop sharing with ${LITWARE}?` });
  await stop.getByRole('button', { name: 'Stop sharing' }).click();
  await expect(stop).toBeHidden();
  const shareButton = main(page).getByRole('button', { name: `Share a link with ${LITWARE}` });
  await expect(shareButton).toBeVisible();
  await benGuest.reload();
  await expect(main(benGuest)).toContainText(COPY.PARTNER_CASE_GONE);
  await expect(main(benGuest).getByRole('heading', { level: 1, name: /^What partnering with / })).toHaveCount(0);
  await benGuest.goto('/p/cases');
  await expect(main(benGuest)).toContainText(COPY.PARTNER_CASES_EMPTY);
  // Shared again, by a new link: back in his list.
  await shareButton.click();
  const caseLink = main(page).getByRole('textbox', { name: `Link for ${LITWARE}` });
  await expect(caseLink).toHaveValue(/\/s\/[A-Za-z0-9_-]{43}$/);
  const caseUrl = await caseLink.inputValue();
  await benGuest.reload();
  await expect(main(benGuest).getByRole('link', { name: COPY.PARTNER_CASE_ROW(PARTNER_TYPE_LABELS.reseller, day(0)) })).toBeVisible();

  // 10. Ben is on Reviews when the owner unticks Business case. His next click, on the row his page still shows: the
  // note, and the row without it.
  await benGuest.goto('/p/reviews');
  await expectMenuRow(benGuest, [V.deals, V.cases, V.reviews], V.reviews);
  const unticked = await accessPanel(page, accountId, 'Ben Kim');
  const saved = actionAnswer(page, '"access":["registerDeals","sharedDeals","reviewSummaries"]');
  await unticked.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.businessCase }).uncheck();
  await saved;
  await expect(unticked.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.businessCase })).not.toBeChecked();
  await menuRow(benGuest).getByRole('link', { name: V.cases, exact: true }).click();
  await expect(benGuest).toHaveURL(/\/p\/cases$/);
  await expectNotShared(benGuest, V.cases, COPY.REGISTER_SIGNED_IN_AS('Ben Kim', LITWARE));
  await expect(menuRow(benGuest).getByRole('link')).toHaveText([V.deals, V.reviews]);
  await expect(main(benGuest).getByRole('link', { name: COPY.PARTNER_CASE_ROW(PARTNER_TYPE_LABELS.reseller, day(0)) })).toHaveCount(0);
  await benGuest.goto(`/p/cases/${caseId}`);
  await expectNotShared(benGuest, V.cases, COPY.REGISTER_SIGNED_IN_AS('Ben Kim', LITWARE));
  await expect(main(benGuest).getByRole('heading', { name: /^What partnering with / })).toHaveCount(0);
  expect(await partnerCookie(benAt.context)).toBeTruthy();

  // 11. Turn off: Ben's next page is the access note; "Who can see it" names nobody, so it is not there.
  const panel = await accessPanel(page, accountId, 'Ben Kim');
  await panel.getByRole('button', { name: COPY.ACCESS_TURN_OFF }).click();
  const confirm = page.getByRole('dialog', { name: COPY.ACCESS_TURN_OFF_TITLE('Ben Kim') });
  await confirm.getByRole('button', { name: COPY.ACCESS_TURN_OFF }).click();
  await expect(confirm).toBeHidden();
  await expect(panel.getByRole('status')).toHaveText(COPY.ACCESS_TURNED_OFF(0));
  await benGuest.goto('/p/deals');
  await expect(benGuest).toHaveURL(/\/p\?access=off$/);
  await expect(main(benGuest).getByRole('status')).toHaveText(COPY.PARTNER_ACCESS_OFF);
  await expect(main(benGuest).getByRole('heading', { level: 1, name: COPY.PARTNER_SIGN_IN_TITLE })).toBeVisible();
  await expect(main(benGuest)).not.toContainText('Northwind');
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  await expect(dealsArea(page).getByRole('heading', { name: COPY.DEALS_AREA_TITLE })).toBeVisible();
  // The section shows while the access is still loading, with no line then: People shows the Access button only once it
  // has read the access.
  await expect((await peopleArea(page)).getByRole('button', { name: COPY.ACCESS_FOR('Ben Kim') })).toBeVisible();
  await expect(dealsArea(page)).not.toContainText(COPY.DEALS_SEEN_WHERE);

  // 12. Links sent for a case or a summary are not tied to a person: both still open, with no session at all.
  const visitor = await openAsGuest(browser, caseUrl);
  await expect(visitor.guest.getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^What partnering with .+ is worth to ${LITWARE}$`));
  await visitor.guest.goto(summaryUrl);
  await expect(visitor.guest.getByRole('heading', { level: 1 })).toContainText(LITWARE);
  expect(await partnerCookie(visitor.context)).toBeUndefined();

  // Lena, all along, saw only her own.
  await lenaGuest.goto('/p/deals');
  await expect(myRows(lenaGuest)).toHaveCount(1);
  await expect(main(lenaGuest)).not.toContainText('Northwind');
  await expect(main(lenaGuest)).not.toContainText('Ben Kim');
  await staysHome([benAt, lenaAt]);
  for (const at of [benAt, lenaAt, visitor]) await at.context.close();
});

test('the plan is in the view after signing in by personal link; the plan link opens only the plan, as today', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const tag = emailTag();
  const OWNER = 'View Planner';
  const { mapId, accountId } = await signedPartner(page, OWNER, tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', title: 'Sales lead', role: 'seller', emailTag: tag });
  const owner = await ownerAddress(page, OWNER);

  // 1. Plan links for Lena, for Ben Ito on our side, and for Omar Haddad, a partner person in the MAP with no personal link.
  const planLink = await copyPlanLink(page, mapId, 'Lena Ortiz');
  const benItoLink = await copyPlanLink(page, mapId, 'Ben Ito');
  const partnerSide = main(page).getByTestId('people-partner');
  await partnerSide.getByRole('button', { name: 'Add person' }).click();
  await partnerSide.getByRole('textbox', { name: 'Add person' }).fill('Omar Haddad');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  const omar = partnerSide.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Name: Omar Haddad' }) });
  await omar.getByRole('button', { name: /^Email: / }).click();
  const omarAddress = `omar.haddad+${tag}@example.com`;
  const emailSaved = actionAnswer(page, omarAddress);
  await omar.getByRole('textbox', { name: 'Email' }).fill(omarAddress);
  await omar.getByRole('textbox', { name: 'Email' }).press('Enter');
  await emailSaved;
  const omarLink = await copyPlanLink(page, mapId, 'Omar Haddad');

  // 2. Lena's personal link, copied: where the browser refuses the clipboard, it shows in a field.
  const panel = await accessPanel(page, accountId, 'Lena Ortiz');
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  });
  await expect(panel.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.registerDeals })).toBeChecked();
  await panel.getByRole('button', { name: COPY.MAP_COPY_LINK }).click();
  const field = panel.getByLabel(COPY.MAP_LINK_FOR('Lena Ortiz'), { exact: true });
  await expect(field).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
  const personalLink = await field.inputValue();

  // 3. Signed in by it, her /p is the menu: Deals and the plan she holds a link to.
  const laptop = await openAsGuest(browser, personalLink);
  const guest = laptop.guest;
  await expect(guest).toHaveURL(/\/p$/);
  await expect(main(guest).getByRole('heading', { level: 1 })).toHaveText(COPY.PARTNER_VIEW_TITLE(OWNER));
  await expect(landing(guest)).toHaveText([V.deals, V.plan]);
  await landing(guest).filter({ hasText: V.plan }).click();
  await expect(guest).toHaveURL(/\/p\/plan$/);
  await expectMenuRow(guest, [V.deals, V.plan], V.plan);
  await expect(main(guest).getByRole('heading', { level: 1, name: PLAN_HEADING })).toBeVisible();
  // The plan's own address in the view opens the same plan.
  await guest.goto(`/p/plan/${mapId}`);
  await expect(main(guest).getByRole('heading', { level: 1, name: PLAN_HEADING })).toBeVisible();
  await expectMenuRow(guest, [V.deals, V.plan], V.plan);

  // 4. She changes her own activity's status from inside the view; our side's offers no change, as on /m.
  await guest.waitForLoadState('networkidle');
  const theirs = guestRow(guest, 'Train our sellers');
  const changed = actionAnswer(guest, '"status":"in_progress"');
  await theirs.getByRole('button', { name: COPY.MAP_STATUS_CHANGE(MAP_ACTIVITY_STATUS_LABELS.not_started, MAP_ACTIVITY_STATUS_LABELS.in_progress) }).click();
  await changed;
  await expect(theirs.getByRole('button', { name: /^Status: In progress\. Change to/ })).toBeVisible();
  await expect(guestRow(guest, 'Send the price list').getByRole('button', { name: `Status: ${MAP_ACTIVITY_STATUS_LABELS.not_started}`, exact: true })).toBeDisabled();
  await waitUntilSaved(guest);
  await guest.reload();
  await expect(guestRow(guest, 'Train our sellers').getByRole('button', { name: /^Status: In progress/ })).toBeVisible();

  // 5. Present opens inside the view, and its way back returns to the plan there.
  await main(guest).getByRole('link', { name: COPY.MAP_PRESENT }).click();
  await expect(guest).toHaveURL(new RegExp(`/p/plan/${mapId}/present$`));
  await expect(main(guest)).toContainText('Train our sellers');
  await main(guest).getByRole('link', { name: COPY.MAP_BACK_TO_MAP }).click();
  await expect(guest).toHaveURL(new RegExp(`/p/plan/${mapId}$`));

  // 6. The company sees the change as a plan link's, and its alert by email, as for a plan link.
  await page.goto(`/plans/${mapId}`);
  const row = main(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Activity: Train our sellers', exact: true }) });
  await expect(row.getByRole('button', { name: /^Status: In progress/ })).toBeVisible();
  await row.getByRole('button', { name: 'Show details' }).click();
  await expect(row).toContainText(COPY.MAP_LAST_UPDATED_BY(COPY.LINK_ACTOR('Lena Ortiz')));
  // Partner alerts go out instantly once a change is 15 minutes old: the job runs as if it were 16 minutes from now.
  const tick = await page.request.get('/api/cron/tick', {
    headers: { authorization: 'Bearer e2e-cron-secret-0000000000', 'x-pd-test-now': new Date(Date.now() + 16 * 60_000).toISOString() },
  });
  expect(tick.status()).toBe(200);
  await expect.poll(async () => (await mails(page, owner)).map((m) => m.subject)).toContain(`Changes to your MAP with ${PLAN_HEADING}`);
  const alert = (await mails(page, owner)).find((m) => m.subject === `Changes to your MAP with ${PLAN_HEADING}`)!;
  expect(alert.text).toContain('Lena Ortiz');
  expect(alert.text).toContain('“Train our sellers”');

  // 7. Her plan link, in a browser with no session: only the plan at /m, no personal session; /p there is the sign-in.
  const fresh = await openAsGuest(browser, planLink);
  await expect(fresh.guest).toHaveURL(new RegExp(`/m/${mapId}$`));
  await expect(main(fresh.guest).getByRole('heading', { level: 1, name: PLAN_HEADING })).toBeVisible();
  expect(await partnerCookie(fresh.context)).toBeUndefined();
  await fresh.guest.goto('/p');
  await expect(main(fresh.guest).getByRole('heading', { level: 1, name: COPY.PARTNER_SIGN_IN_TITLE })).toBeVisible();
  // In her signed-in browser it lands on /m too.
  await guest.goto(planLink);
  await expect(guest).toHaveURL(new RegExp(`/m/${mapId}$`));
  await expect(main(guest).getByRole('heading', { level: 1, name: PLAN_HEADING })).toBeVisible();
  // Ben Ito's our-side link, and Omar's, who has no personal link: /m, and no personal session.
  for (const url of [benItoLink, omarLink]) {
    const other = await openAsGuest(browser, url);
    await expect(other.guest).toHaveURL(new RegExp(`/m/${mapId}$`));
    await expect(main(other.guest).getByRole('heading', { level: 1, name: PLAN_HEADING })).toBeVisible();
    expect(await partnerCookie(other.context)).toBeUndefined();
    await other.context.close();
  }

  // 8. A second browser of Lena's, signed in by her personal link only, has the plan open. The owner revokes her plan link.
  const phone = await openAsGuest(browser, personalLink);
  await phone.guest.goto(`/p/plan/${mapId}`);
  await expect(main(phone.guest).getByRole('heading', { level: 1, name: PLAN_HEADING })).toBeVisible();
  await phone.guest.waitForLoadState('networkidle');
  await page.goto(`/plans/${mapId}`);
  await main(page).getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: 'Share this MAP' });
  await share.getByRole('button', { name: COPY.MAP_REVOKE_FOR('Lena Ortiz') }).click();
  await share.getByRole('button', { name: COPY.MAP_REMOVE_ACCESS_FOR('Lena Ortiz') }).click();
  await expect(share).toContainText(COPY.MAP_ACCESS_REMOVED);
  await page.keyboard.press('Escape');
  // Her next change is refused with the plan's note, and nothing is written.
  await guestRow(phone.guest, 'Train our sellers').getByRole('button', { name: /^Status: In progress\. Change to/ }).click();
  await expect(phone.guest.getByText(COPY.PARTNER_PLAN_GONE).first()).toBeVisible();
  // Her next page: Deals is her one kind, so /p is the register page in place, with no plan and no menu row.
  await phone.guest.goto('/p');
  await expect(main(phone.guest).getByRole('heading', { level: 1 })).toHaveText(COPY.REGISTER_TITLE(OWNER));
  await expect(main(phone.guest).getByRole('link', { name: V.plan })).toHaveCount(0);
  await expect(menuRow(phone.guest)).toHaveCount(0);
  // As built (decision 7): a person whose menu has no plan gets the not-shared note at the plan's addresses.
  for (const path of ['/p/plan', `/p/plan/${mapId}`, `/p/plan/${mapId}/present`]) {
    await phone.guest.goto(path);
    await expectNotShared(phone.guest, V.plan, COPY.REGISTER_SIGNED_IN_AS('Lena Ortiz', LITWARE));
    await expect(main(phone.guest)).not.toContainText('Train our sellers');
  }
  await page.goto(`/plans/${mapId}`);
  await expect(main(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Activity: Train our sellers', exact: true }) })
    .getByRole('button', { name: /^Status: In progress/ })).toBeVisible();
  await staysHome([laptop, phone]);
  for (const at of [laptop, fresh, phone]) await at.context.close();
});

test('a seller sees only their own; a deep link refuses what is not ticked', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const tag = emailTag();
  const OWNER = 'View Seller';
  const people = [
    { name: 'Lena Ortiz', address: `lena.ortiz+${tag}@example.com`, customer: 'Fourth Coffee', website: 'fourthcoffee.example' },
    { name: 'Kai Berg', address: `kai.berg+${tag}@example.com`, customer: 'Wingtip Toys', website: 'wingtiptoys.example' },
  ] as const;
  const { mapId, accountId, partnerId } = await signedPartner(page, OWNER, tag);
  for (const { name } of people) await seed(page, { fixture: 'contact', accountId, name, role: 'seller', emailTag: tag });
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind', value: 12000, nextStep: 'Demo on Friday' });

  // 1. Two sellers, two browsers at once. Neither holds a plan link (Lena is in the MAP's People, Kai is not): /p is the
  // register page in place, with no menu.
  const signedIn = [];
  for (const person of people) signedIn.push({ ...person, at: await openAsGuest(browser, await sendLink(page, accountId, person.name, person.address)) });
  const [lena, kai] = signedIn as [(typeof signedIn)[number], (typeof signedIn)[number]];
  for (const person of [lena, kai]) {
    const { guest } = person.at;
    await expect(guest).toHaveURL(/\/p$/);
    await expect(main(guest).getByRole('heading', { level: 1 })).toHaveText(COPY.REGISTER_TITLE(OWNER));
    await expect(main(guest)).toContainText(COPY.REGISTER_SIGNED_IN_AS(person.name, LITWARE));
    await expect(menuRow(guest)).toHaveCount(0);
    await expect(main(guest).getByRole('heading', { name: COPY.PARTNER_VIEW_TITLE(OWNER) })).toHaveCount(0);
    await register(guest, person.customer, person.website);
  }

  // 2. Each sees only their own registration, on every page of the view, and never the other's name or the deals.
  const pages = ['/p', '/p/deals', '/p/plan', `/p/plan/${mapId}`, '/p/cases', '/p/cases/bc_zzzzzzzzzz', '/p/reviews', `/p/reviews/${mapId}/rv_zzzzzzzzzz`];
  for (const [person, other] of [[lena, kai], [kai, lena]] as const) {
    const { guest } = person.at;
    await guest.goto('/p/deals');
    await expect(myRows(guest)).toHaveCount(1);
    await expect(myRows(guest)).toContainText(person.customer);
    await expect(main(guest).getByRole('heading', { name: COPY.DEALS_AREA_TITLE })).toHaveCount(0);
    for (const path of pages) {
      await guest.goto(path);
      await expect(main(guest)).toContainText(COPY.REGISTER_SIGNED_IN_AS(person.name, LITWARE));
      for (const text of [other.name, other.customer, 'Northwind']) await expect(main(guest), `${path}: ${text}`).not.toContainText(text);
    }
  }

  // 3. A deep link to a kind not ticked: the note in the frame, and the person stays signed in.
  for (const [path, label] of [
    ['/p/cases', V.cases], ['/p/cases/bc_zzzzzzzzzz', V.cases], ['/p/reviews', V.reviews], [`/p/reviews/${mapId}/rv_zzzzzzzzzz`, V.reviews],
    ['/p/plan', V.plan], [`/p/plan/${mapId}`, V.plan],
  ] as const) {
    await kai.at.guest.goto(path);
    await expectNotShared(kai.at.guest, label, COPY.REGISTER_SIGNED_IN_AS('Kai Berg', LITWARE));
  }
  expect(await partnerCookie(kai.at.context)).toBeTruthy();

  // 4. Nobody sees the list yet: no "Who can see it". Kai gets See all shared deals: the line names exactly him.
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  await expect(dealsArea(page).getByRole('heading', { name: COPY.DEALS_AREA_TITLE })).toBeVisible();
  // As after Turn off: only once People has read the access does "no line" mean nobody sees the list.
  await expect((await peopleArea(page)).getByRole('button', { name: COPY.ACCESS_FOR('Kai Berg') })).toBeVisible();
  await expect(dealsArea(page)).not.toContainText(COPY.DEALS_SEEN_WHERE);
  const kaiPanel = await accessPanel(page, accountId, 'Kai Berg');
  // Access sits above the tabs; the page opens on the stage's first tab, and the line is in Deals.
  await openPartnerTab(page, 'deals');
  const ticked = actionAnswer(page, '"access":["registerDeals","sharedDeals"]');
  await kaiPanel.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals }).check();
  await ticked;
  await expect(dealsArea(page)).toContainText(`${COPY.DEALS_SEEN_BY(['Kai Berg'])} ${COPY.DEALS_SEEN_WHERE}`);
  await expect(dealsArea(page)).not.toContainText('Lena Ortiz can see');

  // 5. Kai's next click: the deals and every registration from Litware, Lena's under her name. Lena's page is unchanged.
  await kai.at.guest.goto('/p/deals');
  await expect(main(kai.at.guest).getByRole('region', { name: COPY.DEALS_LIST, exact: true })).toContainText('Northwind');
  const theirs = main(kai.at.guest).getByRole('region', { name: COPY.SHARED_REGISTRATIONS_TITLE(LITWARE) }).getByRole('listitem');
  await expect(theirs).toHaveCount(2);
  await expect(theirs.filter({ hasText: 'Fourth Coffee' })).toContainText(COPY.REGISTERED_BY('Lena Ortiz', day(0)));
  await expect(theirs.filter({ hasText: 'Wingtip Toys' })).toContainText(COPY.REGISTERED_BY('Kai Berg', day(0)));
  await expect(main(kai.at.guest).getByRole('heading', { name: COPY.MY_REGISTRATIONS, exact: true })).toHaveCount(0);
  await lena.at.guest.goto('/p/deals');
  await expect(myRows(lena.at.guest)).toHaveCount(1);
  for (const text of ['Kai Berg', 'Wingtip Toys', 'Northwind']) await expect(main(lena.at.guest)).not.toContainText(text);
  await staysHome([lena.at, kai.at]);
  for (const person of [lena, kai]) await person.at.context.close();
});
