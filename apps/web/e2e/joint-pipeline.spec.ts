import { COPY, DEAL_STAGE_LABELS, DEAL_STATUS_LABELS, PARTNER_ACCESS_LABELS, REGISTRATION_STATE_LABELS } from '@partner-desk/copy';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { openPartnerTab } from './partner-tabs';
import { actionAnswer } from './saves';

// The joint pipeline, part 1, end to end (plan task 7), in both editions as the other specs are: the owner moves a deal
// through its stages on its row and sees it on Deals, as a pill and on the board; the person at the partner who
// registered it sees its stage and changes its next step, and the company sees who did; a colleague sees the stage and
// can't change it; an agent's key at Change moves a stage through the REST API, and one at Read can't. The words come
// from the app's own copy; the helpers are deals.spec.ts's, partner-view.spec.ts's and rest-api.spec.ts's, copied (a
// spec imports no other spec).

/** The sample book's partners, in /api/test-seed's order: Litware Group (in its MAP step), Tailspin Solutions (signed). */
const SAMPLE = { litware: 4, tailspin: 5 } as const;
const LITWARE = 'Litware Group';
/** The days Extend adds: Company facts' default, which the register page states and the owner's row's Extend names. */
const EXTEND_DAYS = 30;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok(), JSON.stringify(data)).toBe(true);
  return out.json() as Promise<T>;
}

/**
 * Today's date in Berlin, moved by `days`, as YYYY-MM-DD. Berlin is the owner's time zone (Settings' default), which a
 * registration's day and its protection follow, and the browser's in e2e (playwright.config.ts).
 */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A YYYY-MM-DD day as the screens and the emails write a day: "3 Nov 2026". */
function label(date: string): string {
  const [year, month, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[month! - 1]} ${year}`;
}

/** ... and as the board writes it: "3 Nov", with the year only when it is not this year. */
function shortLabel(date: string): string {
  const [year, month, d] = date.split('-').map(Number);
  return date.slice(0, 4) === iso(0).slice(0, 4) ? `${d} ${MONTHS[month! - 1]}` : `${d} ${MONTHS[month! - 1]} ${year}`;
}

/** Berlin's day, moved by `days`, as the screens write it. */
const day = (days: number): string => label(iso(days));

/**
 * The day core stamps on a save, as YYYY-MM-DD: the UTC date of its clock (`stamp.now.slice(0, 10)`), which a deal's
 * "since" and its Closed on take (pre-flight 19), not Berlin's, which is a day ahead for an hour each night. Read right
 * after the save's answer.
 */
const stampDay = (): string => new Date().toISOString().slice(0, 10);

const main = (page: Page) => page.getByRole('main');
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** The company's Deals section on the partner's page. */
const dealsArea = (page: Page) => main(page).getByRole('region', { name: COPY.DEALS_AREA_TITLE });
/** A deal's row in the partner's Deals section, and its Stage control. */
const dealRow = (page: Page, customer: string) => dealsArea(page).getByRole('listitem').filter({ hasText: customer });
const stageOf = (row: ReturnType<typeof dealRow>) => row.getByLabel(COPY.DEAL_FIELD_STAGE, { exact: true });
/** A column of the Deals board, by its stage. */
const column = (page: Page, stage: keyof typeof DEAL_STAGE_LABELS) => main(page).getByRole('region', { name: DEAL_STAGE_LABELS[stage], exact: true });
/** The person's own registrations at /p. */
const myRows = (guest: Page) => main(guest).locator('section', { has: guest.getByRole('heading', { name: COPY.MY_REGISTRATIONS, exact: true }) }).getByRole('listitem');

/** A tag for this test's addresses, so it finds only its own (the MAP spec's). */
const emailTag = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

/**
 * Litware as a reseller, signed 5 days ago, with a MAP whose people carry the tagged addresses (partner-view.spec.ts's
 * signedPartner).
 */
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

/**
 * Copy link in `name`'s Access panel, once the panel shows `ticks` ticked: where the browser refuses the clipboard, the
 * link shows in a field to copy (partner-view.spec.ts). No email is sent, so the run stays well under the hourly limits.
 */
async function copyLink(page: Page, accountId: string, name: string, ticks: readonly string[]): Promise<string> {
  await page.goto(`/partners/${accountId}`);
  const people = page.getByTestId('people-line');
  // The rows with Access sit under Change.
  await people.getByRole('button', { name: COPY.CHANGE_PEOPLE }).click();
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

/** Signs a new test user in, seeds the sample book, makes an API key, and answers the ids and the key (rest-api.spec.ts's). */
async function signInWithKey(page: Page, level: 'read' | 'change' | 'propose') {
  await page.goto('/api/test-auth?name=Anna&next=/partners');
  await expect(page).toHaveURL(/\/partners/);
  const { accountIds, partnerIds } = await seed<{ accountIds: string[]; partnerIds: string[] }>(page, { fixture: 'sample' });
  const { key } = await seed<{ key: string }>(page, { fixture: 'apiKey', name: 'n8n e2e', level });
  return { accountIds, partnerIds, auth: { authorization: `Bearer ${key}` } };
}

test('the owner moves a deal through its stages on its row; Deals shows the stage as a pill and on the board; Won leaves the board', async ({ page }) => {
  test.setTimeout(150_000);
  const OWNER = 'Pipeline Mover';
  const { accountId, partnerId } = await signedPartner(page, OWNER, emailTag());
  await seed(page, { fixture: 'deal', partnerId, customer: 'Northwind', value: 12000 });
  const added = stampDay();

  // 1. On the partner's page the row's Stage reads Registered, since the day it was added; Demo moves it, and the row
  // says who did.
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const row = dealRow(page, 'Northwind');
  const stage = stageOf(row);
  await expect(stage).toHaveValue('registered');
  await expect(stage.locator('option:checked')).toHaveText(DEAL_STAGE_LABELS.registered);
  await expect(row).toContainText(COPY.DEAL_STAGE_SINCE(label(added)));
  const toDemo = actionAnswer(page, '"stage":"demo"');
  await stage.selectOption('demo');
  await toDemo;
  const moved = stampDay();
  await expect(stage.locator('option:checked')).toHaveText(DEAL_STAGE_LABELS.demo);
  await expect(row).toContainText(COPY.DEAL_STAGE_SINCE(label(moved)));
  await expect(row).toContainText(COPY.DEAL_LAST_UPDATED_BY(OWNER));

  // 2. Deals: the row's pill reads Demo.
  await page.goto('/deals');
  const list = main(page).getByRole('list', { name: COPY.DEALS_LIST, exact: true });
  const listed = list.getByRole('listitem').filter({ hasText: 'Northwind' });
  await expect(listed.getByText(DEAL_STAGE_LABELS.demo, { exact: true })).toBeVisible();

  // 3. Board: the address says so, the status filter goes, the deal is a card in Demo, and the empty Registered says None.
  await main(page).getByRole('button', { name: COPY.LAYOUT_BOARD, exact: true }).click();
  await expect(page).toHaveURL(/\/deals\?layout=board$/);
  const card = column(page, 'demo').getByRole('listitem').filter({ hasText: 'Northwind' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(LITWARE);
  await expect(card).toContainText(COPY.DEAL_STAGE_SINCE(shortLabel(moved)));
  await expect(column(page, 'registered')).toContainText(COPY.BOARD_EMPTY_COLUMN);
  // Each column counts its cards.
  await expect(column(page, 'demo').getByText('1', { exact: true })).toBeVisible();
  await expect(column(page, 'registered').getByText('0', { exact: true })).toBeVisible();
  await expect(main(page).getByRole('radiogroup', { name: COPY.DEALS_FILTER })).toHaveCount(0);
  // A reload keeps the board.
  await page.reload();
  await expect(card).toHaveCount(1);
  await expect(main(page).getByRole('button', { name: COPY.LAYOUT_BOARD, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(main(page).getByRole('radiogroup', { name: COPY.DEALS_FILTER })).toHaveCount(0);
  // On a phone the columns stack, the empty ones hidden, and nothing scrolls sideways.
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(card).toBeVisible();
  await expect(column(page, 'registered')).toBeHidden();
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  // The card opens the partner.
  await card.getByRole('link', { name: LITWARE }).click();
  await expect(page).toHaveURL(new RegExp(`/partners/${accountId}\\?.*tab=deals`));
  await expect(page.getByRole('tablist', { name: COPY.PARTNER_PARTS }).getByRole('tab', { name: COPY.NAV_DEALS })).toHaveAttribute('aria-selected', 'true');

  // 4. Back on the row, Won: Closed on shows, and "since" goes with the open stage.
  await expect(stage.locator('option:checked')).toHaveText(DEAL_STAGE_LABELS.demo);
  const toWon = actionAnswer(page, '"status":"won"');
  await stage.selectOption('won');
  await toWon;
  await expect(stage.locator('option:checked')).toHaveText(DEAL_STATUS_LABELS.won);
  await expect(row.getByRole('button', { name: new RegExp(`^${COPY.DEAL_FIELD_CLOSED_ON}`) })).toBeVisible();
  await expect(row).not.toContainText(COPY.DEAL_STAGE_SINCE(label(moved)));

  // 5. Deals: the board has no open deal, so no Northwind; under List with Won its pill reads Won.
  await page.goto('/deals?layout=board');
  await expect(main(page)).toContainText(COPY.DEALS_FILTER_EMPTY(DEAL_STATUS_LABELS.open));
  await expect(main(page)).not.toContainText('Northwind');
  await main(page).getByRole('button', { name: COPY.LAYOUT_LIST, exact: true }).click();
  await expect(page).toHaveURL(/\/deals$/);
  await main(page).getByRole('radio', { name: DEAL_STATUS_LABELS.won }).click();
  await expect(listed.getByText(DEAL_STATUS_LABELS.won, { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(listed).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
});

test('the seller sees their accepted registration’s stage and changes its next step; the owner sees who; a refused change leaves the focus on her deal; once lost, no protection on either side; a colleague sees the stage and can’t change it', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const tag = emailTag();
  const OWNER = 'Pipeline Partner';
  const { accountId } = await signedPartner(page, OWNER, tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', title: 'Sales lead', role: 'seller', emailTag: tag });
  await seed(page, { fixture: 'contact', accountId, name: 'Ben Kim', title: 'Partner lead', role: 'contact', emailTag: tag });

  // 1. Lena (a seller: Register deals) and Ben (a contact: all four ticks) get their links by Copy link.
  const lenaLink = await copyLink(page, accountId, 'Lena Ortiz', [PARTNER_ACCESS_LABELS.registerDeals]);
  const benLink = await copyLink(page, accountId, 'Ben Kim', Object.values(PARTNER_ACCESS_LABELS));

  // 2. Lena registers Fourth Coffee at /p, her register page in place.
  const lena = await openAsGuest(browser, lenaLink);
  const guest = lena.guest;
  await expect(guest).toHaveURL(/\/p$/);
  await expect(main(guest).getByRole('heading', { level: 1 })).toHaveText(COPY.REGISTER_TITLE(OWNER));
  await expect(main(guest)).toContainText(COPY.REGISTER_RULE_EXTEND(EXTEND_DAYS));
  await guest.waitForLoadState('networkidle');
  await main(guest).getByLabel(COPY.DEAL_FIELD_CUSTOMER, { exact: true }).fill('Fourth Coffee');
  await main(guest).getByLabel(COPY.DEAL_FIELD_WEBSITE).fill('fourthcoffee.example');
  await main(guest).getByLabel(COPY.REGISTER_FIELD_WORK).fill('One call so far.');
  const registered = actionAnswer(guest, 'Fourth Coffee');
  await main(guest).getByRole('button', { name: COPY.REGISTER_SUBMIT, exact: true }).click();
  await registered;
  // The day it was registered, Berlin's as the owner's, and the protection's last day 90 days on: read once, now.
  const registeredOn = day(0);
  const protectedUntil = day(90);
  await expect(main(guest).getByRole('status')).toHaveText(COPY.REGISTER_DONE(48));

  // 3. The owner accepts it on Deals.
  await page.goto('/deals');
  const waiting = main(page).getByRole('list', { name: COPY.REGISTRATIONS_WAITING, exact: true }).getByRole('listitem');
  await expect(waiting).toHaveCount(1);
  await waiting.getByRole('button', { name: COPY.REGISTRATION_ACCEPT }).click();
  const answer = page.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Fourth Coffee') });
  const accepted = actionAnswer(page, '"expectedUpdatedAt"');
  await answer.getByRole('button', { name: COPY.REGISTRATION_ACCEPT, exact: true }).click();
  await accepted;
  await expect(page.getByText(COPY.REGISTRATION_ACCEPTED('Fourth Coffee', protectedUntil))).toBeVisible();

  // 4. Lena's page: accepted at Registered, protected, no next step yet, and hers to change.
  await guest.reload();
  await guest.waitForLoadState('networkidle');
  const mine = myRows(guest).filter({ hasText: 'Fourth Coffee' });
  await expect(mine).toContainText(COPY.MY_REGISTRATION_ACCEPTED_AT(DEAL_STAGE_LABELS.registered));
  await expect(mine).toContainText(COPY.PROTECTED_UNTIL(protectedUntil, false));
  await expect(mine).toContainText(COPY.PARTNER_NEXT_STEP_NONE);
  await mine.getByRole('button', { name: COPY.PARTNER_NEXT_STEP_CHANGE }).click();
  await mine.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP }).fill('Call on Monday');
  const changed = actionAnswer(guest, 'Call on Monday');
  await mine.getByRole('button', { name: COPY.SAVE }).click();
  await changed;
  await expect(mine).toContainText(COPY.SHARED_NEXT_STEP('Call on Monday'));
  await expect(mine.getByRole('textbox')).toHaveCount(0);

  // 5. The owner's row shows her next step and who changed it, and Extend while the deal is open; the owner moves it to
  // Demo, and Lena's page follows.
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const row = dealRow(page, 'Fourth Coffee');
  const extend = row.getByRole('button', { name: COPY.REGISTRATION_EXTEND(EXTEND_DAYS) });
  await expect(row).toContainText('Call on Monday');
  await expect(row).toContainText(COPY.DEAL_LAST_UPDATED_BY(COPY.LINK_ACTOR('Lena Ortiz')));
  await expect(row).toContainText(`${COPY.REGISTERED_BY('Lena Ortiz', registeredOn)}. ${COPY.PROTECTED_UNTIL(protectedUntil, false)}.`);
  await expect(extend).toBeVisible();
  const toDemo = actionAnswer(page, '"stage":"demo"');
  await stageOf(row).selectOption('demo');
  await toDemo;
  await guest.reload();
  await guest.waitForLoadState('networkidle');
  await expect(mine).toContainText(COPY.MY_REGISTRATION_ACCEPTED_AT(DEAL_STAGE_LABELS.demo));
  await expect(mine.getByRole('button', { name: COPY.PARTNER_NEXT_STEP_CHANGE })).toBeVisible();

  // 6. Ben, at /p/deals: the deal at Demo with Lena's next step, and no Change: he is not its owner at the partner.
  const ben = await openAsGuest(browser, benLink);
  await expect(ben.guest).toHaveURL(/\/p$/);
  await ben.guest.goto('/p/deals');
  const shared = main(ben.guest).getByRole('region', { name: COPY.DEALS_LIST, exact: true }).getByRole('listitem').filter({ hasText: 'Fourth Coffee' });
  await expect(shared.getByText(DEAL_STAGE_LABELS.demo, { exact: true })).toBeVisible();
  await expect(shared).toContainText(COPY.SHARED_NEXT_STEP('Call on Monday'));
  await expect(shared.getByRole('button', { name: COPY.PARTNER_NEXT_STEP_CHANGE })).toHaveCount(0);

  // 7. Changed meanwhile: Lena's editor is open when the owner changes the next step on the row. Her Save is refused, she
  // reads why, her page shows the owner's text, and the focus is on her deal's row, not lost to the page.
  const herBox = mine.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP });
  await mine.getByRole('button', { name: COPY.PARTNER_NEXT_STEP_CHANGE }).click();
  await herBox.fill('Call on Tuesday');
  await row.getByRole('button', { name: `${COPY.DEAL_FIELD_NEXT_STEP}: Call on Monday` }).click();
  await row.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP }).fill('Send the terms');
  const ownersStep = actionAnswer(page, '"nextStep":"Send the terms"');
  await row.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP }).press('Enter');
  await ownersStep;
  const refusedChanged = actionAnswer(guest, 'Call on Tuesday');
  await mine.getByRole('button', { name: COPY.SAVE }).click();
  await refusedChanged;
  await expect(guest.getByText(COPY.PARTNER_NEXT_STEP_CHANGED)).toBeVisible();
  await expect(mine).toContainText(COPY.SHARED_NEXT_STEP('Send the terms'));
  await expect(mine).toBeFocused();

  // 8. Closed meanwhile: her editor is open again when the owner sets the deal to Lost. Her Save is refused, she reads
  // why, and the focus is on her deal's row, which now reads the day it was lost in place of the protection.
  await mine.getByRole('button', { name: COPY.PARTNER_NEXT_STEP_CHANGE }).click();
  await herBox.fill('Call on Wednesday');
  const toLost = actionAnswer(page, '"status":"lost"');
  await stageOf(row).selectOption('lost');
  await toLost;
  const lostOn = stampDay();
  const refusedClosed = actionAnswer(guest, 'Call on Wednesday');
  await mine.getByRole('button', { name: COPY.SAVE }).click();
  await refusedClosed;
  await expect(guest.getByText(COPY.PARTNER_NEXT_STEP_CLOSED)).toBeVisible();
  await expect(mine).toContainText(COPY.MY_REGISTRATION_LOST_ON(label(lostOn)));
  await expect(mine).toBeFocused();
  // Read again: the day it was lost, "Accepted", and nothing to change.
  await guest.reload();
  await expect(mine).toContainText(COPY.MY_REGISTRATION_LOST_ON(label(lostOn)));
  await expect(mine.getByText(REGISTRATION_STATE_LABELS.accepted, { exact: true })).toBeVisible();
  await expect(mine).not.toContainText(COPY.PROTECTED_UNTIL(protectedUntil, false));
  await expect(mine).not.toContainText(COPY.SHARED_NEXT_STEP('Send the terms'));
  await expect(mine.getByRole('button', { name: COPY.PARTNER_NEXT_STEP_CHANGE })).toHaveCount(0);
  // The owner's row names who registered it and when, with no protection and no Extend; after a reload too.
  for (const read of ['answer', 'reload']) {
    if (read === 'reload') await page.reload();
    await expect(row, read).toContainText(`${COPY.REGISTERED_BY('Lena Ortiz', registeredOn)}.`);
    await expect(stageOf(row), read).toHaveValue('lost');
    await expect(row, read).not.toContainText(COPY.PROTECTED_UNTIL(protectedUntil, false));
    await expect(extend, read).toHaveCount(0);
  }
  for (const at of [lena, ben]) await at.context.close();
});

test('an API key at Change moves a stage with PATCH /api/v1/deals/{dealId}; the board and the row show it; a key at Read is refused', async ({ page, request }) => {
  const { accountIds, partnerIds, auth } = await signInWithKey(page, 'change');
  const { dealId } = await seed<{ dealId: string }>(page, { fixture: 'deal', partnerId: partnerIds[SAMPLE.tailspin], customer: 'Northwind', value: 8000 });

  // `request` sends no cookies: only the key signs it.
  const patched = await request.patch(`/api/v1/deals/${dealId}`, { headers: auth, data: { stage: 'negotiation' } });
  expect(patched.status()).toBe(200);
  expect(await patched.json()).toMatchObject({ deal: { id: dealId, status: 'open', stage: 'negotiation', updatedBy: `${COPY.DESK_AGENT} for Anna` } });

  // The board holds it in Negotiation, and the partner's row says who moved it.
  await page.goto('/deals?layout=board');
  const card = column(page, 'negotiation').getByRole('listitem').filter({ hasText: 'Northwind' });
  await expect(card).toHaveCount(1);
  await expect(column(page, 'registered')).toContainText(COPY.BOARD_EMPTY_COLUMN);
  await page.goto(`/partners/${accountIds[SAMPLE.tailspin]}`);
  await openPartnerTab(page, 'deals');
  const row = dealRow(page, 'Northwind');
  await expect(stageOf(row)).toHaveValue('negotiation');
  await expect(row).toContainText(COPY.DEAL_LAST_UPDATED_BY(`${COPY.DESK_AGENT} for Anna`));

  // A key at Read is refused the same move, and the board is as it was.
  const { key } = await seed<{ key: string }>(page, { fixture: 'apiKey', name: 'n8n read only', level: 'read' });
  const refused = await request.patch(`/api/v1/deals/${dealId}`, { headers: { authorization: `Bearer ${key}` }, data: { stage: 'demo' } });
  expect(refused.status()).toBe(403);
  await page.goto('/deals?layout=board');
  await expect(card).toHaveCount(1);
  await expect(column(page, 'demo')).toContainText(COPY.BOARD_EMPTY_COLUMN);
});
