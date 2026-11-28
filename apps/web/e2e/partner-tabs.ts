import { expect, type Page } from '@playwright/test';
import { COPY } from '@partner-desk/copy';
import { STAGE_LABELS } from '@partner-desk/method';

/** The tabs inside an open partner type, by the key the address uses (`?tab=`). */
export type PartnerTab = 'recruitment' | 'plan' | 'cases' | 'program' | 'deals' | 'reviews';

/** Each tab's name, the sidebar's word for the same thing (the same values as `PARTNER_TAB_LABELS` in the app). */
export const PARTNER_TAB_NAMES: Record<PartnerTab, string> = {
  recruitment: STAGE_LABELS.recruitment,
  plan: COPY.MAP_TITLE,
  cases: COPY.NAV_BUSINESS_CASES,
  program: COPY.PROGRAM_TITLE,
  deals: COPY.NAV_DEALS,
  reviews: COPY.NAV_REVIEWS,
};

/**
 * Opens a tab of the open partner type and waits until it is the selected one and its address says so. The tab is found
 * in the list "Parts of this partner type": "Recruitment" is also a stage label in the header. It first waits for
 * `networkidle`, so the page is hydrated before the tab is read or clicked (a click before that would be lost).
 */
export async function openPartnerTab(page: Page, tab: PartnerTab) {
  await page.waitForLoadState('networkidle');
  const trigger = page.getByRole('tablist', { name: COPY.PARTNER_PARTS }).getByRole('tab', { name: PARTNER_TAB_NAMES[tab] });
  // A tab already open is not clicked again: a click on it pushes nothing.
  if ((await trigger.getAttribute('aria-selected')) !== 'true') await trigger.click();
  await expect(trigger).toHaveAttribute('aria-selected', 'true');
}

/**
 * Opens People's full list (Change, with Access and delete) and waits until it shows: the button then reads Done and is
 * expanded. It first waits for `networkidle`, so the page is hydrated before Change is clicked (a click before that would
 * be lost, and the Access buttons would never appear). Gives back the People line.
 */
export async function openPeopleList(page: Page) {
  await page.waitForLoadState('networkidle');
  const people = page.getByTestId('people-line');
  await people.getByRole('button', { name: COPY.CHANGE_PEOPLE }).click();
  await expect(people.getByRole('button', { name: COPY.DONE })).toHaveAttribute('aria-expanded', 'true');
  return people;
}
