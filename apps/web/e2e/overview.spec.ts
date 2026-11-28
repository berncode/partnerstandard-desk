import { COPY } from '@partner-desk/copy';
import { CHECK_LIMITS, marketDisplayName, programLabel } from '@partner-desk/core';
import { PARTNER_TYPE_LABELS, STEP_LABELS } from '@partner-desk/method';
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { edition } from './edition';

// The switch to Strategy and the Overview (plan strategy overview, Task 7), in both editions: hosted with the test user's
// files in memory, a company server with them in its own database. Each test signs in as its own made-up person.

/** What the `overview` fixture made: its partners in /api/test-seed's order (`OVERVIEW_PARTNERS`). */
interface Seeded { marketId: string; programId: string; partnerIds: string[]; accountIds: string[]; mapIds: string[]; caseId: string; dealId: string }

/** The fixture's partners at Qualification in the market (two more are at MAP), and the program's three, by company name. */
const AT_QUALIFICATION = ['Contoso Partners', 'Litware Group', 'Northwind Consulting'];
const IN_PROGRAM = ['Adatum Advisory', 'Fourth Coffee', 'Wingtip Digital'];
/** The fixture's first five partners are the market's, the last three the program's. */
const PROGRAM_FROM = 5;

/**
 * The market and the program by the names the app gives them: a market "DACH" for resellers, and a fresh reseller
 * program, the company's only one, so its label alone.
 */
const MARKET = marketDisplayName({ marketName: 'DACH', partnerType: 'reseller' });
const PROGRAM = programLabel({ type: 'reseller', focus: '' });
const asReseller = (company: string) => COPY.PARTNER_AS_TYPE(company, PARTNER_TYPE_LABELS.reseller);

async function signIn(page: Page, name: string, next = '/this-week') {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=${next}`);
  await expect(page).toHaveURL(new RegExp(`${next}$`));
  await page.waitForLoadState('networkidle');
}

async function seed(page: Page): Promise<Seeded> {
  const out = await page.request.post('/api/test-seed', { data: { fixture: 'overview' } });
  expect(out.ok(), await out.text()).toBe(true);
  return out.json() as Promise<Seeded>;
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
}

const main = (page: Page) => page.getByRole('main');
const block = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true });
const parts = (where: Locator) => where.getByRole('group', { name: COPY.NAV_PART_LABEL });
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const BLOCKS = [COPY.OVERVIEW_STAGES, COPY.OVERVIEW_MARKETS, COPY.OVERVIEW_PROGRAMS, COPY.OVERVIEW_RESULTS, COPY.OVERVIEW_DEALS];

test('Strategy opens the Overview, and it shows the checks and the blocks', async ({ page }) => {
  await signIn(page, 'Overview Reader');
  const sidebar = page.getByRole('complementary');
  await parts(sidebar).getByRole('button', { name: COPY.NAV_STRATEGY }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(sidebar.getByRole('navigation', { name: COPY.NAV_LABEL }).getByRole('link')).toHaveText([
    COPY.NAV_OVERVIEW, COPY.NAV_MARKETS, COPY.NAV_PROGRAMS, COPY.NAV_GUIDE, COPY.NAV_CALL_GUIDE, COPY.NAV_COMPANY_FACTS, COPY.NAV_SETTINGS,
  ]);
  await expect(sidebar.getByRole('link', { name: COPY.NAV_OVERVIEW, exact: true })).toHaveAttribute('aria-current', 'page');

  const { marketId, programId } = await seed(page);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([COPY.OVERVIEW_TO_CHECK, ...BLOCKS]);

  // Check 1, then check 3, each with what to check and a link to its market or program.
  const rows = block(page, COPY.OVERVIEW_TO_CHECK).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(COPY.OVERVIEW_CHECK_MARKET(MARKET, 5));
  await expect(rows.nth(0)).toContainText(COPY.OVERVIEW_CHECK_MARKET_TODO);
  await expect(rows.nth(0).getByRole('link', { name: COPY.OVERVIEW_CHECK_OPEN(MARKET) })).toHaveAttribute('href', `/markets/${marketId}`);
  await expect(rows.nth(1)).toContainText(COPY.OVERVIEW_CHECK_SIGNED(PROGRAM, 1, 3, CHECK_LIMITS.activationDays));
  await expect(rows.nth(1)).toContainText(COPY.OVERVIEW_CHECK_SIGNED_TODO);
  await expect(rows.nth(1).getByRole('link', { name: COPY.OVERVIEW_CHECK_OPEN(PROGRAM) })).toHaveAttribute('href', `/programs/${programId}/why`);

  // Both reviews of the quarter were read, and neither reached its target (none behind it: plain text): still no
  // check 4, which needs three.
  const results = block(page, COPY.OVERVIEW_RESULTS);
  await expect(results.getByRole('button', { name: COPY.OVERVIEW_REVIEWS_HELD('quarter', 2) })).toBeVisible();
  await expect(results.getByText(COPY.OVERVIEW_REACHED(0, 2), { exact: true })).toBeVisible();
  await expect(block(page, COPY.OVERVIEW_TO_CHECK)).not.toContainText(COPY.OVERVIEW_CHECK_TARGET_TODO);
});

test('a number opens the partners behind it', async ({ page }) => {
  await signIn(page, 'Overview Counter');
  const { marketId, accountIds } = await seed(page);
  await open(page, '/overview');

  // A count the Partners page filters exactly opens it filtered: the market's three at Qualification.
  await block(page, COPY.OVERVIEW_MARKETS).getByRole('link', { name: COPY.OVERVIEW_CELL(MARKET, STEP_LABELS.qualification, 3) }).click();
  await expect(page).toHaveURL(new RegExp(`/partners\\?view=potential&market=${marketId}&stage=qualification$`));
  await page.waitForLoadState('networkidle');
  const partnerRows = main(page).getByTestId('partner-row');
  await expect(partnerRows).toHaveCount(AT_QUALIFICATION.length);
  for (const company of AT_QUALIFICATION) await expect(partnerRows.filter({ hasText: company })).toHaveCount(1);

  // Any other count opens its short list right below its row: Signed 90+ days, the program's three.
  await page.goBack();
  await expect(page).toHaveURL(/\/overview$/);
  await page.waitForLoadState('networkidle');
  const programs = block(page, COPY.OVERVIEW_PROGRAMS);
  const signed90 = programs.getByRole('button', { name: COPY.OVERVIEW_CELL(PROGRAM, COPY.OVERVIEW_SIGNED_90, 3) });
  await signed90.click();
  await expect(signed90).toHaveAttribute('aria-expanded', 'true');
  const lines = programs.getByRole('list', { name: COPY.OVERVIEW_LIST_LABELS.partners }).getByRole('link');
  await expect(lines).toHaveText(IN_PROGRAM.map(asReseller));
  for (const [i, company] of IN_PROGRAM.entries()) {
    await expect(lines.nth(i), company).toHaveAttribute('href', `/partners/${accountIds[PROGRAM_FROM + i]}?type=reseller`);
  }
  await lines.first().click();
  await expect(page).toHaveURL(new RegExp(`/partners/${accountIds[PROGRAM_FROM]}\\?type=reseller$`));
  await expect(main(page).getByRole('heading', { level: 1 })).toContainText(IN_PROGRAM[0]!);
});

test('the period changes the numbers through the address', async ({ page }) => {
  await signIn(page, 'Overview Period', '/overview');
  await seed(page);
  await page.reload();
  await page.waitForLoadState('networkidle');
  const results = block(page, COPY.OVERVIEW_RESULTS);
  const period = main(page).getByRole('combobox', { name: COPY.OVERVIEW_PERIOD });
  await expect(results.getByRole('button', { name: COPY.OVERVIEW_REVIEWS_HELD('quarter', 2) })).toBeVisible();

  // Both reviews were held today: last quarter has none.
  await period.selectOption({ label: COPY.OVERVIEW_PERIOD_CHOICES['last-quarter'] });
  await expect(page).toHaveURL(/\/overview\?period=last-quarter$/);
  await expect(results).toContainText(COPY.OVERVIEW_NO_REVIEWS);
  await expect(results.getByRole('button')).toHaveCount(0);

  // The address keeps the period: a reload shows last quarter again.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(period).toHaveValue('last-quarter');
  await expect(results).toContainText(COPY.OVERVIEW_NO_REVIEWS);

  // This quarter has the plain address.
  await period.selectOption({ label: COPY.OVERVIEW_PERIOD_CHOICES.quarter });
  await expect(page).toHaveURL(/\/overview$/);
  await expect(results.getByRole('button', { name: COPY.OVERVIEW_REVIEWS_HELD('quarter', 2) })).toBeVisible();
});

test('pages in both parts keep the part', async ({ page }) => {
  await signIn(page, 'Overview Parts');
  const sidebar = page.getByRole('complementary');
  const strategy = parts(sidebar).getByRole('button', { name: COPY.NAV_STRATEGY });
  await strategy.click();
  await expect(page).toHaveURL(/\/overview$/);
  // How it works and Settings are in both parts: each keeps Strategy, shown last.
  for (const [name, path] of [[COPY.NAV_GUIDE, /\/guide$/], [COPY.NAV_SETTINGS, /\/settings$/]] as const) {
    await sidebar.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(sidebar.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(strategy).toHaveAttribute('aria-pressed', 'true');
    await expect(sidebar.getByRole('link', { name: COPY.NAV_OVERVIEW, exact: true })).toBeVisible();
  }

  // A fresh load of Settings starts in Operations.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(sidebar.getByRole('link', { name: COPY.NAV_THIS_WEEK, exact: true })).toBeVisible();
  await expect(parts(sidebar).getByRole('button', { name: COPY.NAV_OPERATIONS })).toHaveAttribute('aria-pressed', 'true');
  await expect(sidebar.getByRole('link', { name: COPY.NAV_OVERVIEW, exact: true })).toHaveCount(0);
});

test('a phone shows the switch in the panel and the Overview with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, 'Overview Phone');
  await seed(page);
  await page.getByRole('button', { name: COPY.NAV_OPEN }).click();
  const panel = page.getByRole('dialog', { name: COPY.NAV_LABEL });
  await parts(panel).getByRole('button', { name: COPY.NAV_STRATEGY }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(panel).toBeHidden();
  await page.waitForLoadState('networkidle');
  await expect(main(page).getByRole('heading', { level: 1, name: COPY.NAV_OVERVIEW })).toBeVisible();
  const programs = block(page, COPY.OVERVIEW_PROGRAMS);
  const signed90 = programs.getByRole('button', { name: COPY.OVERVIEW_CELL(PROGRAM, COPY.OVERVIEW_SIGNED_90, 3) });
  await expect(signed90).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);

  // The Programs table scrolls sideways in its card; the short list below a row stays in view as it scrolls.
  await signed90.click();
  const list = programs.getByRole('list', { name: COPY.OVERVIEW_LIST_LABELS.partners });
  await expect(list.getByRole('link')).toHaveText(IN_PROGRAM.map(asReseller));
  const width = page.viewportSize()!.width;
  for (const scrolled of ['right', 'left'] as const) {
    const scrollLeft = await programs.getByRole('table').evaluate((table, to) => {
      const card = table.parentElement!;
      card.scrollLeft = to === 'right' ? card.scrollWidth : 0;
      return card.scrollLeft;
    }, scrolled);
    // Wider than the phone: the table did scroll inside its card.
    if (scrolled === 'right') expect(scrollLeft).toBeGreaterThan(0);
    expect(await noSidewaysScroll(page), scrolled).toBe(true);
    const box = (await list.boundingBox())!;
    expect(box.x, scrolled).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, scrolled).toBeLessThanOrEqual(width);
  }
});

// A company server's viewer (plan 15): only an admin invites one, and only by email.
const ADMIN = 'admin@halden.example';

type Mail = { subject: string; text: string };
const outbox = async (request: APIRequestContext, to: string): Promise<Mail[]> =>
  ((await (await request.get(`/api/test-mail?to=${encodeURIComponent(to)}`)).json()) as { messages: Mail[] }).messages;

/** The confirm page link in the newest email to `to`, once there are more than `before`. */
async function newLink(request: APIRequestContext, to: string, before: number): Promise<string> {
  await expect.poll(async () => (await outbox(request, to)).length).toBeGreaterThan(before);
  const mail = (await outbox(request, to)).at(-1)!;
  const link = mail.text.match(/https?:\/\/\S+\/sign-in\/confirm\?token=[A-Za-z0-9]+/)?.[0];
  expect(link, mail.text).toBeTruthy();
  return link!;
}

/** Opens the link in a browser of its own and presses Sign in: the person lands on This week. */
async function signInWith(browser: Browser, link: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await open(page, link);
  await main(page).getByRole('button', { name: COPY.SIGN_IN_CONFIRM_BUTTON, exact: true }).click();
  await expect(page).toHaveURL(/\/this-week$/);
  await page.waitForLoadState('networkidle');
  return page;
}

test('a viewer reads the Overview on a company server', async ({ browser, page, request }) => {
  test.skip(edition() !== 'database', 'Only a company server has viewers');
  // Two sign-ins by email link.
  test.setTimeout(90_000);
  const viewerEmail = `ben.kim-${Date.now().toString(36)}@halden.example`;

  // [builder's call] The admin signs in by email link once here: with team.spec.ts and database-edition.spec.ts, three
  // links to that address in a run, the most the sign-in page sends one address in 15 minutes. Costs if wrong: a
  // fourth sign-in of the admin in one window says "That's a lot of links".
  const before = (await outbox(request, ADMIN)).length;
  await open(page, '/sign-in');
  await main(page).getByLabel(COPY.SIGN_IN_EMAIL_LABEL).fill(ADMIN);
  await main(page).getByRole('button', { name: COPY.SIGN_IN_EMAIL_SEND }).click();
  const admin = await signInWith(browser, await newLink(request, ADMIN, before));
  await open(admin, '/settings');
  const members = admin.getByRole('region', { name: COPY.MEMBERS_TITLE });
  await members.getByRole('textbox', { name: COPY.INVITE_EMAIL_LABEL }).fill(viewerEmail);
  await members.getByRole('combobox', { name: COPY.MEMBERS_ROLE_LABEL, exact: true }).selectOption({ label: COPY.MEMBERS_ROLES.viewer });
  await members.getByRole('button', { name: COPY.INVITE_SEND }).click();
  await expect(members.getByRole('status')).toHaveText(COPY.INVITE_SENT(viewerEmail));

  // The viewer signs in from the invite, and Strategy opens the Overview with its blocks.
  const viewer = await signInWith(browser, await newLink(request, viewerEmail, 0));
  const sidebar = viewer.getByRole('complementary');
  await parts(sidebar).getByRole('button', { name: COPY.NAV_STRATEGY }).click();
  await expect(viewer).toHaveURL(/\/overview$/);
  await viewer.waitForLoadState('networkidle');
  await expect(main(viewer).getByRole('heading', { level: 1, name: COPY.NAV_OVERVIEW })).toBeVisible();
  for (const name of BLOCKS) await expect(block(viewer, name), name).toBeVisible();
  await expect(main(viewer).getByRole('combobox', { name: COPY.OVERVIEW_PERIOD })).toBeVisible();
  for (const opened of [admin, viewer]) await opened.context().close();
});
