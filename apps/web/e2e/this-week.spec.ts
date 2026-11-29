import { COPY } from '@partner-desk/copy';
import { expect, test, type Page } from '@playwright/test';
import { actionAnswer } from './saves';

// This week (reviews spec 4.1, task 10), with the test sign-in and the test user's files in memory, as reviews.spec.ts.

/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;

interface Seeded { partnerIds: string[]; accountIds: string[] }

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok()).toBe(true);
  return out.json() as Promise<T>;
}

/** Today's date in Berlin: the browser's time zone in e2e (playwright.config.ts) and the owner's default one. */
function berlinNow(): Date {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  return new Date(parts.year!, parts.month! - 1, parts.day!);
}

/** A date `days` from today as YYYY-MM-DD, in the browser's own time zone (the date inputs'), whatever the runner's. */
function iso(days: number): string {
  const d = berlinNow();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const main = (page: Page) => page.getByRole('main');
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('after sign-in you land on This week, and a company with nothing yet sees four empty sections', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try with a test account' }).click();
  await expect(page).toHaveURL(/\/this-week$/);
  await expect(main(page).getByRole('heading', { level: 1, name: 'This week' })).toBeVisible();
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
    'Business reviews coming up', 'Partnerships that need you', 'Activities due', 'Recruitment waiting',
  ]);
  await expect(main(page)).toContainText('No reviews in the next three weeks.');
  await expect(main(page)).toContainText('Nothing is due this week.');
  await expect(page.getByRole('complementary').getByRole('link', { name: 'This week', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('a plain sign-in page with the test account lands on This week', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByRole('link', { name: 'Continue with a test account' }).click();
  await expect(page).toHaveURL(/\/this-week$/);
});

test('an overdue activity is listed under Activities due, and Mark done removes it, on a phone too', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/api/test-auth?name=Week+Keeper&next=/partners');
  const { accountIds, partnerIds } = await seed<Seeded>(page, { fixture: 'sample' });
  const { mapId } = await seed<{ mapId: string }>(page, { fixture: 'map', partnerId: partnerIds[SAMPLE.litware], health: 'at_risk' });
  await page.goto(`/partners/${accountIds[SAMPLE.litware]}`);
  await page.getByRole('button', { name: 'Mark signed' }).click();
  const dialog = page.getByRole('dialog', { name: /^Mark .* signed$/ });
  await dialog.getByLabel('Date signed').fill(iso(-5));
  await dialog.getByRole('button', { name: 'Mark signed' }).click();
  // The dialog closes at once and the signing saves after it: This week is opened once the signing's own save answers.
  const signed = actionAnswer(page, '"markSigned"');
  await dialog.getByRole('button', { name: 'Go ahead anyway' }).click();
  await expect(dialog).toBeHidden();
  await signed;

  await page.goto('/this-week');
  const due = main(page).getByRole('region', { name: 'Activities due' });
  await expect(due.getByRole('link', { name: 'Litware Group as reseller' })).toHaveAttribute('href', `/plans/${mapId}`);
  await expect(due.getByRole('link', { name: 'Kickoff with both sponsors' })).toBeVisible();
  await expect(due).toContainText('overdue');
  expect(await noSidewaysScroll(page)).toBe(true);

  // The line opens the MAP at the activity: the hash is there and the row is in view.
  await due.getByRole('link', { name: 'Kickoff with both sponsors' }).click();
  await expect(page).toHaveURL(new RegExp(`/plans/${mapId}#activity-a_`));
  await expect(main(page).locator('[id^="activity-"]').filter({ hasText: 'Kickoff with both sponsors' })).toBeInViewport();
  await page.goto('/this-week');

  await due.getByRole('button', { name: 'Mark done: Kickoff with both sponsors' }).click();
  await expect(due.getByRole('link', { name: 'Kickoff with both sponsors' })).toHaveCount(0);
  await expect(page.getByText('Marked done')).toBeVisible();
  await expect(due).toContainText('Nothing is due this week.');

  // The write reached the MAP: a new visit does not list it.
  await page.goto('/this-week');
  await expect(main(page).getByRole('region', { name: 'Activities due' })).toContainText('Nothing is due this week.');
});

// The paper partnership watch: a signed partner with nothing for 90 days (the seed `quiet`: signed 120 days ago straight
// through the store, so no signing event; with `quietMap`, a MAP as old with no activity).
const QUIET_COMPANY = 'Quietwater Trading';
const quiet = (page: Page) => main(page).getByRole('region', { name: COPY.WEEK_QUIET });
/** Waits until This week shows what it read (its first list), so that a check that a line is absent means something. */
async function weekIsRead(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(main(page).getByRole('region', { name: COPY.WEEK_REVIEWS })).toBeVisible();
}

test('a signed partner with no activity for 90 days is listed with its three buttons, on a phone too; a partner with no MAP is offered the MAP', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/api/test-auth?name=Quiet+Week&next=/this-week');
  await seed(page, { fixture: 'quiet', quietMap: true });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  const line = quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY });
  await expect(line).toBeVisible();
  await expect(quiet(page)).toContainText(COPY.WEEK_QUIET_TEXT);
  await expect(line).toContainText('Reseller');
  await expect(line.getByRole('button', { name: COPY.WEEK_QUIET_ADD_STEP_FOR(QUIET_COMPANY) })).toHaveText(COPY.WEEK_QUIET_ADD_STEP);
  await expect(line.getByRole('button', { name: COPY.WEEK_QUIET_SCHEDULE_FOR(QUIET_COMPANY) })).toHaveText(COPY.WEEK_QUIET_SCHEDULE);
  await expect(line.getByRole('button', { name: COPY.WEEK_QUIET_EXIT_FOR(QUIET_COMPANY) })).toHaveText(COPY.WEEK_QUIET_EXIT);
  expect(await noSidewaysScroll(page)).toBe(true);

  // With no MAP the steps have nowhere to go: the line offers the MAP, and the exit.
  await page.goto('/api/test-auth?name=Quiet+No+Map&next=/this-week');
  await seed(page, { fixture: 'quiet' });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  const bare = quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY });
  await expect(bare).toContainText(COPY.WEEK_QUIET_NO_MAP);
  await expect(bare.getByRole('link', { name: COPY.WEEK_QUIET_START_MAP_FOR(QUIET_COMPANY) })).toBeVisible();
  await expect(bare.getByRole('button', { name: COPY.WEEK_QUIET_ADD_STEP_FOR(QUIET_COMPANY) })).toHaveCount(0);
  await expect(bare.getByRole('button', { name: COPY.WEEK_QUIET_EXIT_FOR(QUIET_COMPANY) })).toBeVisible();
});

test('Add a step to the plan saves the step on the MAP, and the line stays gone after a reload', async ({ page }) => {
  await page.goto('/api/test-auth?name=Quiet+Step&next=/this-week');
  const { mapId } = await seed<{ accountId: string; mapId: string }>(page, { fixture: 'quiet', quietMap: true });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  const line = quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY });
  await expect(line).toBeVisible();

  await line.getByRole('button', { name: COPY.WEEK_QUIET_ADD_STEP_FOR(QUIET_COMPANY) }).click();
  await line.getByLabel(COPY.MAP_ACTIVITY).fill('Joint webinar');
  await expect(line).toContainText(COPY.WEEK_QUIET_STEP_HINT);
  const saved = actionAnswer(page, '"Joint webinar"');
  await line.getByRole('button', { name: COPY.SAVE }).click();
  await expect(page.getByText(COPY.MAP_CHANGED.activityAdded)).toBeVisible();
  await saved;
  // The only quiet partner is gone, and with it the list (the MAP's overdue review stays under Business reviews coming up).
  await expect(quiet(page)).toHaveCount(0);

  // The write reached the MAP: a new visit still does not list the partner (its MAP changed today), and the step is on its plan.
  await page.reload();
  await weekIsRead(page);
  await expect(quiet(page)).toHaveCount(0);
  await page.goto(`/plans/${mapId}`);
  await page.waitForLoadState('networkidle');
  await expect(main(page).locator('[id^="activity-"]').filter({ hasText: 'Joint webinar' })).toBeVisible();
});

test('Undo of Add a step to the plan leaves the MAP as if the step was never saved: the line comes back, and it is still there after a reload', async ({ page }) => {
  await page.goto('/api/test-auth?name=Quiet+Step+Undo&next=/this-week');
  await seed(page, { fixture: 'quiet', quietMap: true });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  const line = quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY });
  await expect(line).toBeVisible();

  await line.getByRole('button', { name: COPY.WEEK_QUIET_ADD_STEP_FOR(QUIET_COMPANY) }).click();
  await line.getByLabel(COPY.MAP_ACTIVITY).fill('Joint webinar');
  const saved = actionAnswer(page, '"Joint webinar"');
  await line.getByRole('button', { name: COPY.SAVE }).click();
  await expect(page.getByText(COPY.MAP_CHANGED.activityAdded)).toBeVisible();
  await saved;
  await expect(quiet(page)).toHaveCount(0);

  // Undo takes the step out and puts the MAP's last change back, so the partner is quiet again. The test goes on once the
  // Undo's own answer is in: its request is the delete of the step.
  const undone = actionAnswer(page, '"delete"');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await undone;
  await expect(line).toBeVisible();

  await page.reload();
  await weekIsRead(page);
  await expect(quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY })).toBeVisible();
});

test('Schedule a business review sets the MAP’s next review date, and the line stays gone after a reload', async ({ page }) => {
  await page.goto('/api/test-auth?name=Quiet+Review&next=/this-week');
  await seed(page, { fixture: 'quiet', quietMap: true });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  const line = quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY });
  await line.getByRole('button', { name: COPY.WEEK_QUIET_SCHEDULE_FOR(QUIET_COMPANY) }).click();
  await line.getByLabel(COPY.REVIEW_DATE).fill(iso(10));
  const saved = actionAnswer(page, iso(10));
  await line.getByRole('button', { name: COPY.SAVE }).click();
  await expect(page.getByText(COPY.REVIEW_DATE_CHANGED)).toBeVisible();
  await saved;
  await expect(quiet(page)).toHaveCount(0);

  await page.reload();
  await weekIsRead(page);
  await expect(quiet(page)).toHaveCount(0);
  // The review is due in ten days: it is on the list of reviews coming up.
  await expect(main(page).getByRole('region', { name: COPY.WEEK_REVIEWS })).toContainText('Quietwater Trading');
});

test('Start the exit asks first, and then the partner is in Exit on its page; Undo of it brings the line back', async ({ page }) => {
  await page.goto('/api/test-auth?name=Quiet+Exit&next=/this-week');
  const { accountId } = await seed<{ accountId: string }>(page, { fixture: 'quiet', stage: 'growth' });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  const line = quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY });
  await line.getByRole('button', { name: COPY.WEEK_QUIET_EXIT_FOR(QUIET_COMPANY) }).click();
  const dialog = page.getByRole('dialog', { name: COPY.WEEK_QUIET_EXIT_QUESTION('Reseller', QUIET_COMPANY) });
  await expect(dialog).toContainText(COPY.WEEK_QUIET_EXIT_TEXT);
  // Nothing moved yet: cancelling leaves the line.
  await dialog.getByRole('button', { name: COPY.CANCEL }).click();
  await expect(dialog).toBeHidden();
  await expect(line).toBeVisible();

  await line.getByRole('button', { name: COPY.WEEK_QUIET_EXIT_FOR(QUIET_COMPANY) }).click();
  const moved = actionAnswer(page, '"to":"exit"');
  await dialog.getByRole('button', { name: COPY.WEEK_QUIET_EXIT }).click();
  await expect(page.getByText(COPY.MOVED_TO('Exit'))).toBeVisible();
  await moved;
  await expect(quiet(page)).toHaveCount(0);

  // The partner is in Exit on its page, from Growth: the stage is a stage of the signed partner, not a step further.
  await page.goto(`/partners/${accountId}`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('list', { name: 'Stage' }).locator('[aria-current="step"]')).toContainText('Exit');
  await page.goto('/this-week');
  await weekIsRead(page);
  await expect(quiet(page)).toHaveCount(0);

  // Undo brings the partner back to Growth, and the line with it.
  await page.goto('/api/test-auth?name=Quiet+Undo&next=/this-week');
  const second = await seed<{ accountId: string }>(page, { fixture: 'quiet', stage: 'growth' });
  await page.goto('/this-week');
  await page.waitForLoadState('networkidle');
  await quiet(page).getByRole('button', { name: COPY.WEEK_QUIET_EXIT_FOR(QUIET_COMPANY) }).click();
  const again = actionAnswer(page, '"to":"exit"');
  await page.getByRole('dialog').getByRole('button', { name: COPY.WEEK_QUIET_EXIT }).click();
  await again;
  const undone = actionAnswer(page, '"to":"growth"');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await undone;
  await expect(quiet(page).getByRole('listitem').filter({ hasText: QUIET_COMPANY })).toBeVisible();
  await page.goto(`/partners/${second.accountId}`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('list', { name: 'Stage' }).locator('[aria-current="step"]')).toContainText('Growth');
});
