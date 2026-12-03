import { COPY, INTEGRATION_TOOLS } from '@partner-desk/copy';
import { expect, test, type Page } from '@playwright/test';
import { byEdition } from './edition';

// The Integrations page (design issue 31), in both editions: its sidebar link, its four sections, a side panel opened
// by an old Settings link, a prompt copied from a tool's panel, and the page on a phone. The words come from the app's copy.

async function signIn(page: Page, name: string, next = '/integrations') {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=${next}`);
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

const main = (page: Page) => page.getByRole('main');
const SECTIONS = [COPY.INTEGRATIONS_BUILT_IN, COPY.INTEGRATIONS_ASSISTANTS, COPY.INTEGRATIONS_IN_DESK, COPY.INTEGRATIONS_THROUGH];
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('the sidebar opens Integrations, between Company facts and Settings, and its four sections show', async ({ page }) => {
  await signIn(page, 'Integrations Reader', '/partners');
  const sidebar = page.getByRole('complementary');
  const links = sidebar.getByRole('navigation').getByRole('link');
  expect(await links.evaluateAll((all) => all.slice(-3).map((a) => a.getAttribute('href')))).toEqual(['/company-facts', '/integrations', '/settings']);

  await sidebar.getByRole('link', { name: COPY.NAV_INTEGRATIONS, exact: true }).click();
  await expect(page).toHaveURL(/\/integrations$/);
  await expect(sidebar.getByRole('link', { name: COPY.NAV_INTEGRATIONS, exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(main(page).getByRole('heading', { level: 1, name: COPY.INTEGRATIONS_TITLE })).toBeVisible();
  await expect(main(page).getByText(COPY.INTEGRATIONS_SUBTITLE)).toBeVisible();
  for (const name of SECTIONS) await expect(main(page).getByRole('region', { name })).toBeVisible();

  // Where the work lives: a test account's server memory on hosted, the company's database on a company server.
  const builtIn = main(page).getByRole('region', { name: COPY.INTEGRATIONS_BUILT_IN });
  await expect(builtIn).toContainText(byEdition({ hosted: COPY.INTEGRATION_TEST_STORAGE, database: COPY.INTEGRATION_DATABASE }));
  await expect(main(page).getByRole('button', { name: 'Connect Claude' })).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Connect Twenty' })).toBeVisible();
  await expect(main(page).getByRole('button', { name: `Connect ${COPY.INTEGRATION_API}` })).toBeVisible();
  for (const tool of INTEGRATION_TOOLS) await expect(main(page).getByRole('button', { name: `Set up ${tool.name}` })).toBeVisible();
});

test('#crm opens Twenty’s panel with the Connect form, and the row opens it again after a close', async ({ page }) => {
  await signIn(page, 'Integrations Admin', '/partners');
  await page.goto('/integrations#crm');
  const panel = page.getByRole('dialog', { name: 'Twenty' });
  await expect(panel.getByLabel(COPY.CRM_ADDRESS_LABEL)).toBeVisible();
  await panel.getByRole('button', { name: COPY.CLOSE }).click();
  await expect(panel).toBeHidden();
  // Closing reads the page again and leaves the address as it was.
  await expect(page).toHaveURL(/\/integrations#crm$/);
  // Once that read is in, the row opens again.
  await main(page).getByRole('button', { name: 'Connect Twenty' }).click();
  await expect(panel.getByLabel(COPY.CRM_ADDRESS_LABEL)).toBeVisible();
});

test('Granola’s panel copies its prompt', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signIn(page, 'Prompt Copier');
  const granola = INTEGRATION_TOOLS.find((tool) => tool.id === 'granola')!;
  await main(page).getByRole('button', { name: 'Set up Granola' }).click();
  const panel = page.getByRole('dialog', { name: 'Granola' });
  await expect(panel.getByText(granola.prompt)).toBeVisible();
  // No assistant yet: step 1 points to the assistants on this page.
  await expect(panel.getByText(COPY.INTEGRATION_STEP_DESK_HOW)).toBeVisible();
  await panel.getByRole('button', { name: COPY.INTEGRATION_COPY_PROMPT }).click();
  await expect(panel.getByRole('button', { name: COPY.COPIED })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(granola.prompt);
});

test('fits a phone: no sideways scroll, and a side panel fills the width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, 'Phone Reader');
  await expect(main(page).getByRole('region', { name: COPY.INTEGRATIONS_THROUGH })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  await main(page).getByRole('button', { name: 'Connect Claude' }).click();
  const panel = page.getByRole('dialog', { name: 'Claude' });
  await expect(panel.getByText(COPY.INTEGRATION_ASSISTANT_INTRO('Claude'))).toBeVisible();
  expect((await panel.boundingBox())!.width).toBe(375);
  expect(await noSidewaysScroll(page)).toBe(true);
});
