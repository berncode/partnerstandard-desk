import { COPY, DEAL_STAGE_LABELS, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Request } from '@playwright/test';
import { openPartnerTab } from './partner-tabs';
import { actionAnswer } from './saves';

// The joint pipeline, part 2, end to end (plan task 5), in both editions as the other specs are: the business review's
// section "Deals" lists the partner type's deals by name before "Next quarter"; a stage, a next step and a Won changed
// there are saved on the deal; closing the review keeps the lines as they stood, and the next review marks them "New"
// and "Moved from"; a review closed while the Deals file can't be read says so; a person at the partner with See all
// shared deals sees a held review's lines below its summary, without values, and the summary's own link shows none. The
// words come from the app's own copy; the helpers are joint-pipeline.spec.ts's and partner-view.spec.ts's, copied (a
// spec imports no other spec).

/** The sample book's partners, in /api/test-seed's order: Litware Group (in its MAP step). */
const SAMPLE = { litware: 4 } as const;
const LITWARE = 'Litware Group';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

/**
 * Today's date in Berlin, moved by `days`, as YYYY-MM-DD. Berlin is the owner's time zone (Settings' default), which a
 * signing's day follows, and the browser's in e2e (playwright.config.ts).
 */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A YYYY-MM-DD day as the screens write a day: "3 Nov 2026". */
function label(date: string): string {
  const [year, month, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[month! - 1]} ${year}`;
}

/**
 * The day core stamps on a save, as YYYY-MM-DD: the UTC date of its clock (`stamp.now.slice(0, 10)`), which a deal's
 * "since" and its Closed on take, not Berlin's, which is a day ahead for an hour each night. Read right after the save's
 * answer (or the seed's).
 */
const stampDay = (): string => new Date().toISOString().slice(0, 10);

const main = (page: Page) => page.getByRole('main');
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
/** Two boxes on one line: they share some of their height. */
const sameLine = (a: Box, b: Box) => a.y < b.y + b.height && b.y < a.y + a.height;
/** Two boxes clear of each other: no area in common. */
const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const reviewPath = (mapId: string) => `/plans/${mapId}/review`;
/** A held review's own address. */
const HELD = (mapId: string) => new RegExp(`${reviewPath(mapId)}/rv_[0-9a-z]+$`);
/** The review page's six areas and Decisions, in order (reviews.spec.ts pins the same list). */
const REVIEW_AREAS = [
  COPY.REVIEW_AREA_RESULTS, COPY.REVIEW_AREA_HYPOTHESIS, COPY.REVIEW_AREA_DEALS, COPY.REVIEW_AREA_NEXT, COPY.REVIEW_AREA_BLOCKERS,
  COPY.REVIEW_AREA_RELATIONSHIP, COPY.REVIEW_DECISIONS,
];

/** The review page's section "Deals". */
const reviewDeals = (page: Page) => main(page).getByRole('region', { name: COPY.REVIEW_AREA_DEALS, exact: true });
/** The present view's section "Deals": a plain section under its heading. */
const presentDeals = (page: Page) => main(page).locator('section', { has: page.getByRole('heading', { level: 2, name: COPY.REVIEW_AREA_DEALS, exact: true }) });
/** One of the section's two lists, under its heading: open deals, or those won or lost since the last review. */
function list(section: Locator, page: Page, which: 'open' | 'closed'): Locator {
  const [title, other] = which === 'open' ? [COPY.REVIEW_DEALS_OPEN, COPY.REVIEW_DEALS_CLOSED] : [COPY.REVIEW_DEALS_CLOSED, COPY.REVIEW_DEALS_OPEN];
  return section.locator('div')
    .filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) })
    .filter({ hasNot: page.getByRole('heading', { level: 3, name: other, exact: true }) });
}
/** A deal's line in a list, by its customer. */
const lineOf = (at: Locator, customer: string) => at.getByRole('listitem').filter({ hasText: customer });
/** The company's Deals section on the partner's page, a deal's row there, and its Stage control. */
const dealsArea = (page: Page) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE });
const dealRow = (page: Page, customer: string) => dealsArea(page).getByRole('listitem').filter({ hasText: customer });
const stageOf = (row: Locator) => row.getByLabel(COPY.DEAL_FIELD_STAGE, { exact: true });

/** A tag for this test's addresses, so it finds only its own (the MAP spec's). */
const emailTag = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

/**
 * Litware as a reseller, signed 5 days ago, with a MAP whose people carry the tagged addresses (Lena Ortiz on the
 * partner's side, Ben Ito on ours; partner-view.spec.ts's signedPartner).
 */
async function signedPartner(page: Page, name: string, tag: string): Promise<{ mapId: string; accountId: string; partnerId: string }> {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=/partners`);
  await expect(page).toHaveURL(/\/partners/);
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const partnerId = partnerIds[SAMPLE.litware]!;
  const { mapId } = await seed<{ mapId: string }>(page, { fixture: 'map', partnerId, health: 'on_track', people: true, emailTag: tag });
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
  return { mapId, accountId, partnerId };
}

/** Start the prep of the review the page shows, and wait until the section "Deals" is there. */
async function startPrep(page: Page, mapId: string) {
  await page.goto(reviewPath(mapId));
  await main(page).getByRole('button', { name: COPY.REVIEW_START_PREP }).click();
  await expect(reviewDeals(page)).toBeVisible();
}

/**
 * Close the review the page shows, held today, and wait for its own answer and the held review's address. `toasts` reads
 * the close's toasts right after its answer, within the four seconds a toast shows, before the address is awaited.
 */
async function closeReview(page: Page, mapId: string, toasts: () => Promise<void> = async () => {}) {
  await main(page).getByRole('button', { name: COPY.REVIEW_CLOSE }).click();
  const dialog = page.getByRole('dialog', { name: COPY.REVIEW_CLOSE });
  await expect(dialog.getByLabel(COPY.REVIEW_HELD_ON_LABEL)).toHaveValue(iso(0));
  const closed = actionAnswer(page, '"heldOn"');
  await dialog.getByRole('button', { name: COPY.REVIEW_CLOSE }).click();
  await closed;
  await toasts();
  await expect(page).toHaveURL(HELD(mapId));
}

/** Opens `url` in a fresh browser with no session, as the person the link went to. */
async function openAsGuest(browser: Browser, url: string): Promise<{ context: BrowserContext; guest: Page }> {
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(url);
  return { context, guest };
}

/** The People row's Access panel of `name` on the partner's page, opened (partner-view.spec.ts's). */
async function accessPanel(page: Page, accountId: string, name: string) {
  await page.goto(`/partners/${accountId}`);
  const people = page.getByTestId('people-line');
  // The rows with Access sit under Change.
  await people.getByRole('button', { name: COPY.CHANGE_PEOPLE }).click();
  await people.getByRole('button', { name: COPY.ACCESS_FOR(name) }).click();
  return people.getByRole('group', { name: COPY.ACCESS_FOR(name) });
}

/**
 * Copy link in `name`'s Access panel, once the panel shows `ticks` ticked: where the browser refuses the clipboard, the
 * link shows in a field to copy (joint-pipeline.spec.ts's). No email is sent, so the run stays well under the hourly limits.
 */
async function copyLink(page: Page, accountId: string, name: string, ticks: readonly string[]): Promise<string> {
  const panel = await accessPanel(page, accountId, name);
  for (const tick of ticks) await expect(panel.getByRole('checkbox', { name: tick })).toBeChecked();
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  });
  await panel.getByRole('button', { name: COPY.MAP_COPY_LINK }).click();
  const field = panel.getByLabel(COPY.MAP_LINK_FOR(name), { exact: true });
  await expect(field).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
  return field.inputValue();
}

test('the review lists the deals by name before Next quarter; a stage, a next step and a Won changed there are saved on the deal; the held review keeps them as they stood; the next review says Moved and New', async ({ page }) => {
  test.setTimeout(180_000);
  const { mapId, accountId, partnerId } = await signedPartner(page, 'Review Dealer', emailTag());
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind', value: 12000 });
  await seed(page, { fixture: 'deal', partnerId, customer: 'Fourth Coffee' });
  const added = stampDay();

  // 1. The prep: the section Deals right before Next quarter, each open deal by name at its stage, since the day it was
  // added, and no value.
  await startPrep(page, mapId);
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText(REVIEW_AREAS);
  const section = reviewDeals(page);
  await expect(section).toContainText(COPY.REVIEW_DEALS_TEXT);
  const open = list(section, page, 'open');
  const closed = list(section, page, 'closed');
  const northwind = lineOf(open, 'Northwind');
  const stage = stageOf(northwind);
  await expect(stage).toHaveValue('registered');
  await expect(stage.locator('option:checked')).toHaveText(DEAL_STAGE_LABELS.registered);
  await expect(northwind).toContainText(COPY.DEAL_STAGE_SINCE(label(added)));
  await expect(lineOf(open, 'Fourth Coffee')).toBeVisible();
  await expect(closed).toContainText(COPY.REVIEW_DEALS_NONE_CLOSED);
  await expect(section).not.toContainText('12,000');

  // 2. In the meeting: Northwind to Demo, since the day of the save; its next step written; Fourth Coffee won, under
  // "Won or lost since the last review" with the day it was won.
  const toDemo = actionAnswer(page, '"stage":"demo"');
  await stage.selectOption('demo');
  await toDemo;
  const moved = stampDay();
  await expect(stage.locator('option:checked')).toHaveText(DEAL_STAGE_LABELS.demo);
  await expect(northwind).toContainText(COPY.DEAL_STAGE_SINCE(label(moved)));
  // Fourth Coffee's next step written, then Northwind's clicked, which leaves Fourth Coffee's and saves it, and typed in
  // while that save runs: when its answer comes, the focus stays in Northwind's box, and nothing half typed is saved.
  const fourth = lineOf(open, 'Fourth Coffee');
  const nextStepOf = (at: Locator) => at.getByRole('button', { name: new RegExp(`^${COPY.DEAL_FIELD_NEXT_STEP}: `) });
  const halfTyped: string[] = [];
  const watch = (request: Request) => {
    if ((request.postData() ?? '').includes('Call on Mon')) halfTyped.push(request.url());
  };
  page.on('request', watch);
  await nextStepOf(fourth).click();
  await fourth.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP }).fill('Talk to the CFO');
  const talked = actionAnswer(page, 'Talk to the CFO');
  await nextStepOf(northwind).click();
  const box = northwind.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP });
  await box.pressSequentially('Call on Mon');
  await talked;
  await expect(nextStepOf(fourth)).toHaveAccessibleName(`${COPY.DEAL_FIELD_NEXT_STEP}: Talk to the CFO`);
  await expect(nextStepOf(fourth)).toBeEnabled();
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('Call on Mon');
  page.off('request', watch);
  expect(halfTyped).toEqual([]);
  await box.pressSequentially('day');
  const stepped = actionAnswer(page, 'Call on Monday');
  await box.press('Enter');
  await stepped;
  await expect(northwind.getByRole('button', { name: `${COPY.DEAL_FIELD_NEXT_STEP}: Call on Monday` })).toBeVisible();
  // From a tablet up, with the sidebar shown: the Stage control and its "since" side by side, the control clear of the
  // next step's label.
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const since = northwind.getByText(COPY.DEAL_STAGE_SINCE(label(moved)));
    const nextStepLabel = northwind.getByText(COPY.DEAL_FIELD_NEXT_STEP, { exact: true });
    for (const shown of [stage, since, nextStepLabel]) await expect(shown).toBeVisible();
    const control = (await stage.boundingBox())!;
    expect(sameLine(control, (await since.boundingBox())!), `${width} px: Stage and since on one line`).toBe(true);
    expect(apart(control, (await nextStepLabel.boundingBox())!), `${width} px: Stage clear of Next step`).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const toWon = actionAnswer(page, '"status":"won"');
  await stageOf(lineOf(open, 'Fourth Coffee')).selectOption('won');
  await toWon;
  const won = stampDay();
  await expect(lineOf(closed, 'Fourth Coffee')).toContainText(COPY.REVIEW_DEAL_WON_ON(label(won)));
  await expect(lineOf(open, 'Northwind')).toBeVisible();
  await expect(lineOf(open, 'Fourth Coffee')).toHaveCount(0);

  // 3. Saved on the deal: the partner's Deals row reads Demo and the next step (and its value, which the section never shows).
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const row = dealRow(page, 'Northwind');
  await expect(stageOf(row).locator('option:checked')).toHaveText(DEAL_STAGE_LABELS.demo);
  await expect(row).toContainText('Call on Monday');
  await expect(row.getByLabel(COPY.DEAL_FIELD_VALUE, { exact: true })).toHaveValue('12,000');

  // 4. Present: the section read only, before Next quarter.
  await page.goto(reviewPath(mapId));
  await main(page).getByRole('link', { name: COPY.MAP_PRESENT }).click();
  await expect(page).toHaveURL(new RegExp(`${reviewPath(mapId)}/present$`));
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText(REVIEW_AREAS);
  const shown = presentDeals(page);
  await expect(lineOf(list(shown, page, 'open'), 'Northwind')).toContainText(DEAL_STAGE_LABELS.demo);
  await expect(lineOf(list(shown, page, 'open'), 'Northwind')).toContainText('Call on Monday');
  await expect(lineOf(list(shown, page, 'closed'), 'Fourth Coffee')).toContainText(COPY.REVIEW_DEAL_WON_ON(label(won)));
  await expect(main(page).getByRole('combobox')).toHaveCount(0);
  await expect(main(page).getByRole('textbox')).toHaveCount(0);
  await expect(shown).not.toContainText('12,000');

  // 5. Close: the held review keeps the lines as text, as they stood.
  await page.goto(reviewPath(mapId));
  await expect(stageOf(lineOf(open, 'Northwind'))).toHaveValue('demo');
  await closeReview(page, mapId, async () => {
    // Its toast offers the move to Growth (the first review closes onboarding): the message stays readable beside the
    // long button, in at least half of the toast's width.
    const message = page.getByText(COPY.REVIEW_CLOSED(2), { exact: true });
    const toast = page.locator('[data-sonner-toast]').filter({ has: message });
    for (const shown of [page.getByRole('button', { name: COPY.REVIEW_SUGGEST_GROWTH(LITWARE) }), message, toast]) await expect(shown).toBeVisible();
    expect((await message.boundingBox())!.width, 'the close message’s width').toBeGreaterThanOrEqual((await toast.boundingBox())!.width / 2);
  });
  const heldUrl = page.url();
  await expect(section).toContainText(COPY.REVIEW_DEALS_KEPT_TEXT);
  const keptNorthwind = lineOf(open, 'Northwind');
  await expect(keptNorthwind.getByText(DEAL_STAGE_LABELS.demo, { exact: true })).toBeVisible();
  await expect(keptNorthwind).toContainText(COPY.DEAL_STAGE_SINCE(label(moved)));
  await expect(keptNorthwind).toContainText('Call on Monday');
  await expect(lineOf(closed, 'Fourth Coffee')).toContainText(COPY.REVIEW_DEAL_WON_ON(label(won)));
  await expect(section.getByRole('combobox')).toHaveCount(0);

  // 6. Northwind moves on to Negotiation on the partner's page: the held review still says Demo.
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const toNegotiation = actionAnswer(page, '"stage":"negotiation"');
  await stageOf(row).selectOption('negotiation');
  await toNegotiation;
  await page.goto(heldUrl);
  await expect(keptNorthwind.getByText(DEAL_STAGE_LABELS.demo, { exact: true })).toBeVisible();
  await expect(keptNorthwind).not.toContainText(DEAL_STAGE_LABELS.negotiation);

  // 7. A new deal, then the next review's prep: Northwind moved from Demo, Fabrikam new, and Fourth Coffee, listed as won
  // at the last review, not listed again.
  await seed(page, { fixture: 'deal', partnerId, customer: 'Fabrikam' });
  await startPrep(page, mapId);
  await expect(stageOf(lineOf(open, 'Northwind'))).toHaveValue('negotiation');
  await expect(lineOf(open, 'Northwind')).toContainText(COPY.REVIEW_DEALS_MOVED_FROM(DEAL_STAGE_LABELS.demo));
  await expect(lineOf(open, 'Fabrikam')).toContainText(COPY.REVIEW_DEALS_NEW);
  await expect(lineOf(open, 'Northwind')).not.toContainText(COPY.REVIEW_DEALS_NEW);
  await expect(closed).toContainText(COPY.REVIEW_DEALS_NONE_CLOSED);
  await expect(section).not.toContainText('Fourth Coffee');
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(lineOf(open, 'Fabrikam')).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
});

test('a review closed while the Deals file can’t be read closes, keeps no deal lines and says so', async ({ page }) => {
  test.setTimeout(150_000);
  const { mapId, partnerId } = await signedPartner(page, 'Review Unread', emailTag());
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind' });

  // 1. The prep lists the deal; then the Deals file is thrown away, as if trashed in Drive, and the page read again.
  await startPrep(page, mapId);
  const section = reviewDeals(page);
  await expect(lineOf(section, 'Northwind')).toBeVisible();
  await seed(page, { fixture: 'loseDeals' });
  await page.reload();
  await expect(section).toContainText(COPY.REVIEW_DEALS_UNAVAILABLE);
  await expect(section).not.toContainText('Northwind');

  // 2. The review still closes, and says it kept no deal lines; the held review says so too, after a reload as well.
  await closeReview(page, mapId, () => expect(page.getByText(COPY.REVIEW_CLOSED_NO_DEALS)).toBeVisible());
  for (const read of ['answer', 'reload']) {
    if (read === 'reload') await page.reload();
    await expect(section, read).toContainText(COPY.REVIEW_DEALS_NOT_KEPT);
    await expect(section, read).not.toContainText('Northwind');
    await expect(section, read).not.toContainText(COPY.REVIEW_DEALS_KEPT_TEXT);
  }
});

test('a contact with See all shared deals sees the lines below the summary, without values; the summary link shows none; unticked, none and still signed in', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const tag = emailTag();
  const { mapId, accountId, partnerId } = await signedPartner(page, 'Review Sharer', tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Ben Kim', title: 'Partner lead', role: 'contact', emailTag: tag });
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind', value: 12000, nextStep: 'Demo on Friday' });
  const added = stampDay();
  // The first review closed through the commands (so the lines are kept), and its summary sent.
  const { reviewId, url: summaryUrl } = await seed<{ reviewId: string; url: string }>(page, { fixture: 'sentSummary', mapId });

  // 1. Ben Kim, a contact (all four ticks), by Copy link, at the summary on his own page: the lines below it, no value.
  const benLink = await copyLink(page, accountId, 'Ben Kim', Object.values(PARTNER_ACCESS_LABELS));
  const ben = await openAsGuest(browser, benLink);
  const guest = ben.guest;
  await expect(guest).toHaveURL(/\/p$/);
  await guest.goto(`/p/reviews/${mapId}/${reviewId}`);
  await guest.waitForLoadState('networkidle');
  const heading = main(guest).getByRole('heading', { level: 1 });
  await expect(heading).toContainText(LITWARE);
  const below = main(guest).getByRole('region', { name: COPY.PARTNER_REVIEW_DEALS_TITLE });
  const line = lineOf(below, 'Northwind');
  await expect(line.getByText(DEAL_STAGE_LABELS.registered, { exact: true })).toBeVisible();
  await expect(line).toContainText(COPY.DEAL_STAGE_SINCE(label(added)));
  await expect(line).toContainText(COPY.SHARED_NEXT_STEP('Demo on Friday'));
  await expect(below).not.toContainText('12,000');
  await expect(below).toContainText(COPY.REVIEW_DEALS_NONE_CLOSED);

  // 2. The summary's own link, in a browser with no session: the summary, and no deal line.
  const visitor = await openAsGuest(browser, summaryUrl);
  await expect(main(visitor.guest).getByRole('heading', { level: 1 })).toContainText(LITWARE);
  await expect(main(visitor.guest)).not.toContainText('Northwind');
  await expect(main(visitor.guest).getByRole('heading', { name: COPY.PARTNER_REVIEW_DEALS_TITLE })).toHaveCount(0);

  // 3. The owner unticks See all shared deals: Ben's page, read again, shows the summary without the lines, and he is still
  // signed in.
  const panel = await accessPanel(page, accountId, 'Ben Kim');
  const unticked = actionAnswer(page, '"access":["registerDeals","businessCase","reviewSummaries"]');
  await panel.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals }).uncheck();
  await unticked;
  await expect(panel.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals })).not.toBeChecked();
  await guest.reload();
  await expect(heading).toContainText(LITWARE);
  await expect(main(guest)).toContainText(COPY.REGISTER_SIGNED_IN_AS('Ben Kim', LITWARE));
  await expect(below).toHaveCount(0);
  await expect(main(guest)).not.toContainText('Northwind');
  for (const at of [ben, visitor]) await at.context.close();
});
