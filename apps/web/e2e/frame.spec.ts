import { expect, test } from '@playwright/test';
import { signInEntry } from './edition';

async function signIn(page: import('@playwright/test').Page, name = 'Anna') {
  await page.goto(`/api/test-auth?name=${name}&next=/partners`);
  await expect(page).toHaveURL(/\/partners$/);
}

const parts = (where: import('@playwright/test').Locator) => where.getByRole('group', { name: 'Part of the app' });

test('page search works across parts, from the icon rail, and restores focus on Escape', async ({ page }) => {
  await signIn(page);
  const sidebar = page.getByRole('complementary');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(trail).toContainText('Operations');
  await expect(trail).toContainText('Partners');
  await sidebar.getByRole('button', { name: 'Shrink menu' }).click();
  const find = sidebar.getByRole('button', { name: 'Find a page' });
  await find.click();
  const dialog = page.getByRole('dialog', { name: 'Find a page' });
  const input = dialog.getByRole('combobox');
  await expect(input).toBeFocused();
  await input.fill('xyzzy');
  await expect(dialog.getByText('No pages found.')).toBeVisible();
  await input.press('Escape');
  await expect(find).toBeFocused();

  for (const shortcut of ['Control+k', 'Meta+k']) {
    await page.keyboard.press(shortcut);
    await expect(input).toBeFocused();
    await input.press(shortcut);
    await expect(find).toBeFocused();
  }
  await page.keyboard.press('Control+k');
  await expect(input).toHaveValue('');
  await input.fill('markets');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/markets$/);
  await expect(dialog).toBeHidden();
  await expect(trail).toContainText('Strategy');
  await expect(trail).toContainText('Markets');
  await expect(sidebar.getByRole('button', { name: 'Strategy' })).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Meta+k');
  await input.fill('guide');
  await dialog.getByRole('option', { name: 'Call guide' }).click();
  await expect(page).toHaveURL(/\/call-guide$/);
  await expect(trail).toContainText('Guides');
  await expect(sidebar.getByRole('button', { name: 'Strategy' })).toHaveAttribute('aria-pressed', 'true');
});

test('the finder does not interrupt editing or reopen on a history visit', async ({ page }) => {
  await signIn(page, 'Finder Keeper');
  const sidebar = page.getByRole('complementary');
  await sidebar.getByRole('link', { name: 'Settings', exact: true }).click();
  const name = page.getByLabel('Company name', { exact: true });
  await name.fill('Still editing');
  await name.press('Control+k');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Still editing');
  const dialog = page.getByRole('dialog', { name: 'Find a page' });
  await expect(dialog).toHaveCount(0);
  await sidebar.getByRole('button', { name: 'Find a page' }).click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/partners$/);
  await expect(dialog).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(dialog).toHaveCount(0);
});

test('Back closes the phone menu and finder even between views of the same page', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, 'Finder History');
  const seeded = await page.request.post('/api/test-seed', { data: { fixture: 'sample' } });
  expect(seeded.ok()).toBe(true);
  await page.reload();
  await page.getByRole('tab', { name: 'Potential 6' }).click();
  await expect(page).toHaveURL(/view=potential/);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Find a page' }).click();
  await expect(page.getByRole('combobox', { name: 'Find a page' })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Active 2' })).toHaveAttribute('aria-selected', 'true');

  // Returning focus to a tab activates it. Back must not take us straight to Potential again.
  await page.goForward();
  const potential = page.getByRole('tab', { name: 'Potential 6' });
  await expect(potential).toHaveAttribute('aria-selected', 'true');
  await potential.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Find a page' })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Active 2' })).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(potential).toHaveAttribute('aria-selected', 'true');
});

test('phone search closes the menu after a selection, and leaves other dialogs alone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await signIn(page);
  await page.getByRole('main').getByRole('button', { name: 'Add a partner' }).first().click();
  const add = page.getByRole('dialog', { name: 'Add a partner' });
  await expect(add).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Find a page' })).toHaveCount(0);
  await expect(add).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const panel = page.getByRole('dialog', { name: 'Main menu' });
  const find = panel.getByRole('button', { name: 'Find a page' });
  await find.click();
  const search = page.getByRole('dialog', { name: 'Find a page' });
  await search.getByRole('combobox').press('Escape');
  await expect(find).toBeFocused();
  await find.click();
  await search.getByRole('option', { name: 'Overview' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('moving keyboard focus keeps the current page marked, even with the menu shrunk', async ({ page }) => {
  await signIn(page);
  await page.waitForLoadState('networkidle');
  const sidebar = page.getByRole('complementary');
  const current = sidebar.getByRole('link', { name: 'Partners', exact: true });
  const next = sidebar.getByRole('link', { name: 'Business cases', exact: true });
  for (const collapsed of [false, true]) {
    if (collapsed) await sidebar.getByRole('button', { name: 'Shrink menu' }).click();
    await current.focus();
    await page.keyboard.press('Tab');
    await expect(next).toBeFocused();
    await expect(next).toHaveCSS('outline-style', 'solid');
    await expect(next).toHaveCSS('outline-width', '2px');
    expect(await current.evaluate((el) => getComputedStyle(el, '::before').width)).toBe('3px');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test('the sidebar shows the company and Operations’ pages, its switch opens Strategy, and it shrinks to icons', async ({ page }) => {
  await signIn(page);
  await page.waitForLoadState('networkidle');
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByRole('link', { name: 'PartnerStandard' })).toBeVisible();
  // The logo says PartnerStandard and the badge beside it Desk; the link carries the whole name.
  await expect(sidebar).toContainText('Desk');
  await expect(sidebar.getByRole('link', { name: 'PartnerStandard Desk', exact: true })).toBeVisible();
  await expect(sidebar.getByTestId('company-name').getByRole('link', { name: 'Name your company' })).toHaveAttribute('href', '/settings');
  for (const name of ['Partners', 'Call guide', 'Settings']) {
    await expect(sidebar.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(sidebar.getByRole('link', { name: 'Partners', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('link', { name: 'Markets', exact: true })).toHaveCount(0);
  await expect(parts(sidebar).getByRole('button', { name: 'Operations' })).toHaveAttribute('aria-pressed', 'true');

  // Strategy opens its first page, the Overview, and shows its own pages.
  await parts(sidebar).getByRole('button', { name: 'Strategy' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(parts(sidebar).getByRole('button', { name: 'Strategy' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sidebar.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('link', { name: 'Markets', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Partners', exact: true })).toHaveCount(0);
  const wide = (await sidebar.boundingBox())!.width;

  await sidebar.getByRole('button', { name: 'Shrink menu' }).click();
  await expect(sidebar).toHaveAttribute('data-collapsed', 'true');
  await expect(sidebar.getByTestId('company-name')).toBeHidden();
  const brand = (await sidebar.getByRole('link', { name: 'PartnerStandard Desk', exact: true }).boundingBox())!;
  expect(brand.x + brand.width).toBeLessThanOrEqual((await sidebar.boundingBox())!.width);
  await expect(sidebar.getByRole('link', { name: 'Markets', exact: true })).toBeVisible();
  // The switch's two buttons stay, icons only, one above the other.
  const [operations, strategy] = [parts(sidebar).getByRole('button', { name: 'Operations' }), parts(sidebar).getByRole('button', { name: 'Strategy' })];
  await expect(operations).toBeVisible();
  await expect(strategy).toBeVisible();
  await expect(parts(sidebar).getByText('Strategy', { exact: true })).toBeHidden();
  expect((await strategy.boundingBox())!.y).toBeGreaterThan((await operations.boundingBox())!.y);
  expect((await sidebar.boundingBox())!.width).toBeLessThan(wide / 2);
  await operations.click();
  await expect(page).toHaveURL(/\/this-week$/);
  await expect(sidebar.getByRole('link', { name: 'This week', exact: true })).toHaveAttribute('aria-current', 'page');

  await sidebar.getByRole('button', { name: 'Expand menu' }).click();
  await expect(sidebar).toHaveAttribute('data-collapsed', 'false');
});

test('Strategy, then How it works, keeps Strategy; a reload of How it works shows Operations', async ({ page }) => {
  await signIn(page);
  await page.waitForLoadState('networkidle');
  const sidebar = page.getByRole('complementary');
  await parts(sidebar).getByRole('button', { name: 'Strategy' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  // Settings and How it works are in both parts: each keeps the part shown last.
  for (const [name, path] of [['Settings', /\/settings$/], ['How it works', /\/guide$/]] as const) {
    await sidebar.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(sidebar.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(parts(sidebar).getByRole('button', { name: 'Strategy' })).toHaveAttribute('aria-pressed', 'true');
    await expect(sidebar.getByRole('link', { name: 'Markets', exact: true })).toBeVisible();
  }

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(sidebar.getByRole('link', { name: 'Partners', exact: true })).toBeVisible();
  await expect(parts(sidebar).getByRole('button', { name: 'Operations' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sidebar.getByRole('link', { name: 'Markets', exact: true })).toHaveCount(0);
});

test('the account menu offers Settings and the theme, and signs out to the landing page', async ({ page }) => {
  await signIn(page, 'Anna Keller');
  await page.getByRole('complementary').getByRole('button', { name: 'Account: Anna Keller' }).click();
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeVisible();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('complementary').getByRole('button', { name: 'Account: Anna Keller' }).click();
  await page.getByRole('menuitemradio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.getByRole('complementary').getByRole('button', { name: 'Account: Anna Keller' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(signInEntry(page)).toBeVisible();
});

test('on a phone a top bar button opens the panel and Escape closes it, with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page);
  await expect(page.getByRole('complementary')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const panel = page.getByRole('dialog', { name: 'Main menu' });
  await expect(panel).toBeVisible();
  for (const name of ['Partners', 'Call guide', 'Settings']) {
    const link = panel.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // The panel has the same switch: Strategy closes it and opens the Overview, whose panel shows Markets.
  await page.getByRole('button', { name: 'Open menu' }).click();
  await parts(panel).getByRole('button', { name: 'Strategy' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(parts(panel).getByRole('button', { name: 'Strategy' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('link', { name: 'Markets', exact: true })).toBeVisible();
});

test('the sign-in page says where the work lives and links the terms (hosted only: a company server’s are checked in database-edition.spec.ts)', { tag: '@drive-only' }, async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in to PartnerStandard Desk' })).toBeVisible();
  await expect(page.getByText('Your partner work lives in your own Google Drive. We never store it.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
});

test('at 375 px the call guide, the legal pages and sign-in fit without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  for (const path of ['/privacy', '/terms', '/imprint', '/sign-in']) {
    await page.goto(path);
    expect(await fits(), path).toBe(true);
  }
  await signIn(page);
  await page.goto('/call-guide');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await fits(), '/call-guide').toBe(true);
});
