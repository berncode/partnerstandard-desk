import { expect, test, type Page } from '@playwright/test';
import { openPartnerTab } from './partner-tabs';
import { actionAnswer } from './saves';

// The deals list end to end (deals list, task 13): add a deal on a signed partner, set it to Won, see it on the Deals
// page, paste a table, and take the deals won into a business review's scorecard. Both editions, as reviews.spec.ts.

/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok()).toBe(true);
  return out.json() as Promise<T>;
}

/** Today's date in Berlin, the browser's time zone in e2e (playwright.config.ts). */
function iso(days: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, Number(p.value)]));
  const d = new Date(parts.year!, parts.month! - 1, parts.day!);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const main = (page: Page) => page.getByRole('main');
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/**
 * Litware as a reseller with a MAP and one person on each side, signed 5 days ago: the review's horizon 1 runs from
 * then for 90 days, so today (the close date of a deal set to Won) is inside it.
 */
async function signedPartner(page: Page, name: string): Promise<{ mapId: string; accountId: string }> {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=/partners`);
  await expect(page).toHaveURL(/\/partners/);
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const { mapId } = await seed<{ mapId: string }>(page, { fixture: 'map', partnerId: partnerIds[SAMPLE.litware], health: 'on_track', people: true });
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
  return { mapId, accountId };
}

test('deals on a signed partner: add, set to Won, the Deals page, a pasted table, and the review offers the deals won', async ({ page }) => {
  const { mapId, accountId } = await signedPartner(page, 'Deals Holder');
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const area = main(page).getByRole('region', { name: 'Deals we work on together' });
  await expect(area).toContainText('No deals yet. Add the first one you work on together.');

  // Add Northwind, worth 5000, and set it to Won.
  await area.getByRole('button', { name: 'Add deal' }).click();
  const form = area.getByRole('form', { name: 'Add deal' });
  await form.getByLabel('Customer').fill('Northwind');
  const added = actionAnswer(page, '"customer":"Northwind"');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await added;
  await expect(area.getByRole('listitem').filter({ hasText: 'Northwind' })).toHaveCount(1);
  const value = area.getByRole('textbox', { name: 'Value' });
  await value.fill('5000');
  const valueSaved = actionAnswer(page, '"value"');
  await value.blur();
  await valueSaved;
  const won = actionAnswer(page, '"status":"won"');
  // Exact: an open deal's "Who leads this stage" holds the word too (operating models, rewritten on purpose).
  await area.getByLabel('Stage', { exact: true }).selectOption('won');
  await won;
  await expect(area.getByLabel('Stage', { exact: true })).toHaveValue('won');
  await expect(area.getByRole('button', { name: /^Closed on/ })).toBeVisible();

  // The Deals page lists it under Won, and links back to the partner.
  await page.getByRole('complementary').getByRole('link', { name: 'Deals', exact: true }).click();
  await expect(page).toHaveURL(/\/deals$/);
  await expect(main(page).getByRole('heading', { level: 1, name: 'Deals' })).toBeVisible();
  await main(page).getByRole('radio', { name: 'Won' }).click();
  const list = main(page).getByRole('list', { name: 'Deals' });
  await expect(list).toContainText('Northwind');
  await expect(list).toContainText('Litware Group');
  await expect(list).toContainText(/5,?000/);
  await main(page).getByRole('radio', { name: 'Open' }).click();
  await expect(main(page)).toContainText('No open deals.');
  expect(await noSidewaysScroll(page)).toBe(true);
  await main(page).getByRole('radio', { name: 'Won' }).click();
  await list.getByRole('link', { name: 'Litware Group' }).click();
  await expect(page).toHaveURL(new RegExp(`/partners/${accountId}`));

  // Paste a table of two deals: the preview, then Add.
  await expect(area).toBeVisible();
  await area.getByRole('button', { name: 'Paste a table' }).click();
  const paste = page.getByRole('dialog', { name: 'Paste a table of deals' });
  await paste.getByLabel('Paste the table').fill(['Customer, Deal, Value, Status, Closed on', 'Contoso, Renewal, 3000, Open,', 'Fabrikam, Pilot, 1200, Lost, 2026-10-01'].join('\n'));
  await paste.getByRole('button', { name: 'Show preview' }).click();
  await expect(paste.getByRole('table', { name: 'Preview' })).toContainText('Contoso');
  await expect(paste.getByRole('table', { name: 'Preview' })).toContainText('Fabrikam');
  await paste.getByRole('button', { name: 'Add 2 deals' }).click();
  await expect(paste).toBeHidden();
  await expect(area.getByRole('listitem').filter({ hasText: 'Contoso' })).toHaveCount(1);
  await expect(area.getByRole('listitem').filter({ hasText: 'Fabrikam' })).toHaveCount(1);
  await expect(area.getByRole('listitem')).toHaveCount(3);

  // Saved, not only shown: after a reload the three deals are there, each with its value.
  await page.reload();
  await expect(area.getByRole('listitem')).toHaveCount(3);
  await expect(area.getByRole('listitem').filter({ hasText: 'Northwind' }).getByRole('textbox', { name: 'Value' })).toHaveValue(/5,?000/);
  await expect(area.getByRole('listitem').filter({ hasText: 'Contoso' }).getByRole('textbox', { name: 'Value' })).toHaveValue(/3,?000/);
  await expect(area.getByRole('listitem').filter({ hasText: 'Fabrikam' }).getByRole('textbox', { name: 'Value' })).toHaveValue(/1,?200/);

  // The review: the deals won row offers 1 (Northwind only; deals are brought by the partner unless set otherwise), and Use puts it in the row.
  await page.goto(`/plans/${mapId}/review`);
  await main(page).getByRole('button', { name: 'Start the prep' }).click();
  const actual = main(page).getByRole('textbox', { name: 'Deals won: actual' });
  await expect(actual).toHaveValue('');
  await expect(main(page)).toContainText('1 on the deals list, brought by the partner');
  // Open deals offers 1 as well (Contoso): the button is the deals won row's own.
  const row = main(page).getByRole('row', { name: /^Deals won/ });
  await expect(row.getByRole('button', { name: 'Use 1', exact: true })).toBeVisible();
  const saved = actionAnswer(page, '"dealsWon"');
  await row.getByRole('button', { name: 'Use 1', exact: true }).click();
  await saved;
  await expect(actual).toHaveValue('1');
  await expect(row.getByRole('button', { name: 'Use 1', exact: true })).toHaveCount(0);
  // The pasted, saved Contoso deal feeds the open rows.
  await expect(main(page).getByRole('row', { name: /^Open deals(?! value)/ }).getByRole('button', { name: 'Use 1', exact: true })).toBeVisible();
  await expect(main(page).getByRole('row', { name: /^Open deals value/ }).getByRole('button', { name: 'Use 3,000', exact: true })).toBeVisible();
  await page.reload();
  await expect(main(page).getByRole('textbox', { name: 'Deals won: actual' })).toHaveValue('1');
});

const GONE = 'Your deals file is missing';
const START = 'Start a new Deals file';

/** A signed partner with one deal, then its Deals file thrown away as if trashed in Drive. */
async function withLostDeals(page: Page, name: string): Promise<{ accountId: string }> {
  const { accountId } = await signedPartner(page, name);
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const area = main(page).getByRole('region', { name: 'Deals we work on together' });
  await area.getByRole('button', { name: 'Add deal' }).click();
  const form = area.getByRole('form', { name: 'Add deal' });
  await form.getByLabel('Customer').fill('Northwind');
  const added = actionAnswer(page, '"customer":"Northwind"');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await added;
  await expect(area.getByRole('listitem').filter({ hasText: 'Northwind' })).toHaveCount(1);
  await seed(page, { fixture: 'loseDeals' });
  return { accountId };
}

test('a Deals file that is gone: a partner’s page starts a new list, and the next deal is saved', async ({ page }) => {
  const { accountId } = await withLostDeals(page, 'Deals Loser');
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const area = main(page).getByRole('region', { name: 'Deals we work on together' });
  await expect(area.getByText(GONE)).toBeVisible();
  await area.getByRole('button', { name: START }).click();
  await expect(area).toContainText('No deals yet. Add the first one you work on together.');
  await expect(area.getByText(GONE)).toBeHidden();

  await area.getByRole('button', { name: 'Add deal' }).click();
  const form = area.getByRole('form', { name: 'Add deal' });
  await form.getByLabel('Customer').fill('Contoso');
  const added = actionAnswer(page, '"customer":"Contoso"');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await added;
  await page.reload();
  await expect(area.getByRole('listitem')).toHaveCount(1);
  await expect(area.getByRole('listitem').filter({ hasText: 'Contoso' })).toHaveCount(1);
});

test('a Deals file that is gone: the Deals page starts a new list and shows it empty without a reload', async ({ page }) => {
  await withLostDeals(page, 'Deals Page Loser');
  await page.goto('/deals');
  await expect(main(page).getByText(GONE)).toBeVisible();
  await main(page).getByRole('button', { name: START }).click();
  await expect(main(page).getByText('No deals yet. You add a deal on a partner')).toBeVisible();
  await expect(main(page).getByText(GONE)).toBeHidden();
});
