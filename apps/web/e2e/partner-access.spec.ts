import { expect, test, type Browser, type BrowserContext, type Page, type Request } from '@playwright/test';
import { COPY } from '@partner-desk/copy';
import { openPartnerTab } from './partner-tabs';
import { actionAnswer } from './saves';

// Personal links and deal registration end to end (partner access, part 1, task 21), in both editions as the other
// specs are: the owner gives a person at a signed partner their link, the person registers deals at /p, the owner
// answers on the Deals page, and Turn off ends it all, the person's plan link too.

/** The sample book's partners, in /api/test-seed's order. */
const SAMPLE = { litware: 4 } as const;

async function seed<T>(page: Page, data: Record<string, unknown>): Promise<T> {
  const out = await page.request.post('/api/test-seed', { data });
  expect(out.ok()).toBe(true);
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
 * Litware as a reseller, signed 5 days ago, with a MAP whose people carry the tagged addresses (the deals spec's
 * signedPartner, with `emailTag`).
 */
async function signedPartner(page: Page, name: string, tag: string): Promise<{ mapId: string; accountId: string }> {
  await page.goto(`/api/test-auth?name=${encodeURIComponent(name)}&next=/partners`);
  await expect(page).toHaveURL(/\/partners/);
  const { accountIds, partnerIds } = await seed<{ partnerIds: string[]; accountIds: string[] }>(page, { fixture: 'sample' });
  const { mapId } = await seed<{ mapId: string }>(page, { fixture: 'map', partnerId: partnerIds[SAMPLE.litware], health: 'on_track', people: true, emailTag: tag });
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

/** Opens `url` in a fresh browser with no session, as the person the link went to (the MAP spec's openAsGuest). */
async function openAsGuest(browser: Browser, url: string): Promise<{ context: BrowserContext; guest: Page }> {
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(url);
  return { context, guest };
}

/** Opens Share on the MAP page and copies a new plan link for `name` (the MAP spec's copyLink). */
async function copyPlanLink(page: Page, mapId: string, name: string): Promise<string> {
  await page.goto(`/plans/${mapId}`);
  await main(page).getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Share this MAP' });
  await dialog.getByRole('button', { name: `Copy link for ${name}` }).click();
  const field = dialog.getByLabel(`Link for ${name}`, { exact: true });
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
  await people.getByRole('button', { name: `Access for ${name}` }).click();
  return people.getByRole('group', { name: `Access for ${name}` });
}

/** The registration form at /p. */
function form(guest: Page) {
  const at = main(guest);
  return {
    customer: at.getByLabel('Customer', { exact: true }),
    website: at.getByLabel('Customer website'),
    deal: at.getByLabel('Deal', { exact: true }),
    value: at.getByLabel('Value'),
    work: at.getByLabel('What you have done so far'),
    register: at.getByRole('button', { name: 'Register', exact: true }),
  };
}

const myRows = (guest: Page) => main(guest).locator('section', { has: guest.getByRole('heading', { name: 'Your registrations', exact: true }) }).getByRole('listitem');
const sidebarWeek = (page: Page) => page.getByRole('complementary').getByRole('link', { name: 'This week', exact: true });
const partnerCookie = async (context: BrowserContext) => (await context.cookies()).find((c) => c.name === 'pd_p');

test('a personal link: the person registers at /p, the owner accepts, extends and declines, and Turn off ends it all', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const tag = emailTag();
  const lena = `lena.ortiz+${tag}@example.com`;
  const OWNER = 'Access Holder';

  // 1. A signed reseller, Lena Ortiz as a seller in People, and the MAP shared with her by a copied plan link.
  const { mapId, accountId } = await signedPartner(page, OWNER, tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', title: 'Sales lead', role: 'seller', emailTag: tag });
  const planLink = await copyPlanLink(page, mapId, 'Lena Ortiz');
  const owner = await ownerAddress(page, OWNER);

  // 2. People › Access for Lena Ortiz: Register deals is ticked from her role; Send link emails it.
  const panel = await accessPanel(page, accountId, 'Lena Ortiz');
  await expect(panel.getByRole('checkbox', { name: 'Register deals' })).toBeChecked();
  await expect(panel).toContainText('No link yet');
  await panel.getByRole('button', { name: 'Send link' }).click();
  await expect(panel.getByRole('status')).toHaveText(`Link sent to ${lena}.`);
  await expect(panel).toContainText(`Link made ${day(0)}`);
  await expect(panel.getByRole('button', { name: 'Turn off' })).toBeVisible();

  // The first email: her personal link, on the owner's behalf.
  const [linkMail, ...more] = await mails(page, lena);
  expect(more).toEqual([]);
  expect(linkMail!.subject).toBe(`${OWNER} shared a page with you`);
  expect(linkMail!.text).toContain('Hi Lena Ortiz,');
  const link = personalLinkIn(linkMail!);

  // 3. /p and a personal link's address are kept out of search engines and never sent on as a referrer, as the other
  // link pages are. (A made-up token: the real one stays unused until Lena opens it.)
  for (const path of ['/p', `/p/${'x'.repeat(43)}`]) {
    const answer = await page.request.get(path, { maxRedirects: 0 });
    expect(answer.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
    expect(answer.headers()['referrer-policy'], path).toBe('no-referrer');
  }
  // The link swaps its token for a session: the address is /p, the cookie is the session's, never the token.
  const { context: lenaContext, guest } = await openAsGuest(browser, link);
  await expect(guest).toHaveURL(/\/p$/);
  // She holds two kinds, Deals and the plan she is in: /p is the menu, listed once (no row of links above it), and every
  // page of a kind shows its row of links.
  await expect(main(guest).getByRole('heading', { level: 1 })).toHaveText(`What ${OWNER} shares with you`);
  await expect(main(guest).getByRole('list').getByRole('link')).toHaveText(['Deals', 'Mutual Action Plan']);
  await expect(main(guest).getByRole('navigation', { name: 'Your page' })).toHaveCount(0);
  const cookie = await partnerCookie(lenaContext);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/p' });
  expect(cookie!.value).not.toBe(link.split('/').at(-1));
  // Deals is one of her two kinds: her page there is part 1's register page.
  await guest.goto('/p/deals');
  await expect(main(guest).getByRole('heading', { level: 1 })).toHaveText(`Register a deal with ${OWNER}`);
  // The row of links of her two kinds, Deals marked as the page she is on.
  const menuRow = main(guest).getByRole('navigation', { name: 'Your page' });
  await expect(menuRow.getByRole('link')).toHaveText(['Deals', 'Mutual Action Plan']);
  await expect(menuRow.getByRole('link', { name: 'Deals' })).toHaveAttribute('aria-current', 'page');
  await expect(menuRow.getByRole('link', { name: 'Mutual Action Plan' })).not.toHaveAttribute('aria-current');
  await expect(main(guest)).toContainText('Signed in as Lena Ortiz, Litware Group.');
  await expect(main(guest)).toContainText('A deal you register is protected for 90 days from the day you register it.');
  await expect(main(guest)).toContainText('While you work on it, it can be extended once, by 30 days.');
  await expect(main(guest)).toContainText('You get an answer within 48 hours.');
  await expect(main(guest)).toContainText('No registrations yet.');
  // Her plan link opens the MAP in the same browser.
  await guest.goto(planLink);
  await expect(guest).toHaveURL(new RegExp(`/m/${mapId}$`));
  await expect(main(guest).getByRole('heading', { level: 1, name: 'Litware Group as reseller' })).toBeVisible();
  await guest.goto('/p/deals');
  await guest.waitForLoadState('networkidle');

  // 4. A value typed as "12.000" is refused as unclear, and nothing is sent.
  const fields = form(guest);
  await fields.customer.fill('Northwind');
  await fields.website.fill('northwind.example');
  await fields.work.fill('Two calls with their IT lead. A demo is booked.');
  await fields.value.fill('12.000');
  await fields.register.click();
  await expect(main(guest)).toContainText('We couldn’t tell whether “12.000” means 12 or 12000. Write it without the dot.');
  await expect(fields.value).toHaveValue('12.000');
  await expect(main(guest)).toContainText('No registrations yet.');
  // Without the value, a double click registers it once.
  await fields.value.fill('');
  const registered = actionAnswer(guest, '"customer":"Northwind"');
  await fields.register.dblclick();
  await registered;
  await expect(main(guest).getByRole('status')).toHaveText('Registered. You get an answer within 48 hours.');
  await expect(myRows(guest)).toHaveCount(1);
  await expect(myRows(guest).first()).toContainText('Northwind');
  await expect(myRows(guest).first()).toContainText('Waiting for an answer');
  await expect(myRows(guest).first()).toContainText(`Registered ${day(0)}`);
  await expect(myRows(guest).first()).toContainText(/You get an answer by .+\./);
  await guest.reload();
  await expect(myRows(guest)).toHaveCount(1);
  // The same customer again, while the first waits: refused with the first one's date.
  await fields.customer.fill('Northwind');
  await fields.website.fill('https://northwind.example');
  await fields.work.fill('A second try.');
  await fields.register.click();
  await expect(main(guest)).toContainText(`You registered this customer on ${day(0)} already.`);
  await expect(fields.customer).toHaveValue('Northwind');
  await guest.reload();
  await expect(myRows(guest)).toHaveCount(1);

  // 5. The owner is told once by email; This week lists it, and the sidebar counts it.
  const subject = 'Lena Ortiz at Litware Group registered a deal: Northwind';
  await expect.poll(async () => (await mails(page, owner)).map((m) => m.subject)).toEqual([subject]);
  const [inMail] = await mails(page, owner);
  const dealsLink = inMail!.text.match(/https?:\/\/\S+\/deals\?registration=dr_[0-9a-z]+/)?.[0];
  expect(dealsLink).toBeTruthy();
  await page.goto('/this-week');
  const week = main(page).getByRole('region', { name: 'Registrations waiting for your answer' });
  await expect(week.getByRole('link')).toHaveCount(1);
  await expect(week.getByRole('link')).toContainText('Litware Group · Northwind');
  await expect(week.getByRole('link')).toContainText(/Answer by /);
  await expect(sidebarWeek(page)).toHaveAccessibleDescription('1 waits for your answer');

  // 6. The owner's own deal with the same customer, by another address of its website.
  await page.goto(`/partners/${accountId}`);
  await openPartnerTab(page, 'deals');
  const area = main(page).getByRole('region', { name: 'Deals we work on together' });
  await area.getByRole('button', { name: 'Add deal' }).click();
  const add = area.getByRole('form', { name: 'Add deal' });
  await add.getByLabel('Customer').fill('Northwind GmbH');
  const added = actionAnswer(page, '"customer":"Northwind GmbH"');
  await add.getByRole('button', { name: 'Add', exact: true }).click();
  await added;
  const own = area.getByRole('listitem').filter({ hasText: 'Northwind GmbH' });
  await own.getByRole('button', { name: /^Customer website: / }).click();
  await own.getByRole('textbox', { name: 'Customer website' }).fill('https://www.northwind.example/en');
  const website = actionAnswer(page, '"customerWebsite"');
  await own.getByRole('textbox', { name: 'Customer website' }).press('Enter');
  await website;
  // Its own Value field refuses "12.000" too, keeps what was typed, and saves nothing: no server action carries a value
  // of 12 (what "12.000" would be read as), 12000 or the text itself.
  const valueSaves: string[] = [];
  const watchValue = (request: Request) => {
    const body = request.postData() ?? '';
    if (request.headers()['next-action'] !== undefined && /"value":\s*(12|12000)\b|12\.000/.test(body)) valueSaves.push(body);
  };
  page.on('request', watchValue);
  const ownValue = own.getByRole('textbox', { name: 'Value' });
  await ownValue.fill('12.000');
  await ownValue.blur();
  await expect(own).toContainText('We couldn’t tell whether “12.000” means 12 or 12000. Write it without the dot.');
  await expect(ownValue).toHaveValue('12.000');
  await page.reload();
  await expect(area.getByRole('listitem').filter({ hasText: 'Northwind GmbH' }).getByRole('textbox', { name: 'Value' })).toHaveValue('');
  page.off('request', watchValue);
  expect(valueSaves).toEqual([]);

  // The email's link opens the answer on a cold load of Deals: the other claim, the rule and the pipeline sentence.
  await page.goto(new URL(dealsLink!).pathname + new URL(dealsLink!).search);
  const answer = page.getByRole('dialog', { name: 'Registration of Northwind' });
  await expect(answer).toBeVisible();
  await expect(answer).toContainText('Registered by Lena Ortiz on');
  await expect(answer).toContainText('What they have done so far: Two calls with their IT lead. A demo is booked.');
  const claims = answer.getByRole('list', { name: 'Other deals and registrations with this customer' });
  await expect(claims.getByRole('listitem')).toHaveCount(1);
  await expect(claims).toContainText('Litware Group');
  await expect(claims).toContainText('Northwind GmbH');
  await expect(claims).toContainText('Deal · Open');
  await expect(answer).toContainText('Your rule: First to register wins, with proof of work');
  await expect(answer).toContainText('PartnerStandard Desk can’t see your own sales pipeline. Check it for this customer before you accept, until a CRM is connected.');
  // Accept: the toast names the protection's last day, the waiting row goes, and so does the count.
  const accepted = actionAnswer(page, '"expectedUpdatedAt"');
  await answer.getByRole('button', { name: 'Accept', exact: true }).click();
  await accepted;
  await expect(page.getByText(`Accepted. Northwind is on the list, protected until ${day(90)}.`)).toBeVisible();
  await expect(answer).toBeHidden();
  await expect(page).toHaveURL(/\/deals$/);
  await expect(main(page).getByRole('list', { name: 'Waiting for your answer', exact: true })).toHaveCount(0);
  await expect(sidebarWeek(page)).toHaveAccessibleDescription('');
  const dealRow = main(page).getByRole('list', { name: 'Deals', exact: true }).getByRole('listitem').filter({ hasText: 'Registered by Lena Ortiz' });
  await expect(dealRow).toHaveCount(1);
  await expect(dealRow).toContainText(`Registered by Lena Ortiz on ${day(0)}. Protected until ${day(90)}.`);
  // Extend once: the date moves by Company facts' 30 days, the row says so, and the button goes.
  const extended = actionAnswer(page, '"expectedUpdatedAt"');
  await dealRow.getByRole('button', { name: 'Extend by 30 days' }).click();
  await extended;
  await expect(page.getByText(`Protection extended to ${day(120)}.`)).toBeVisible();
  await expect(dealRow).toContainText(`Registered by Lena Ortiz on ${day(0)}. Protected until ${day(120)}, extended once.`);
  await expect(dealRow.getByRole('button', { name: /^Extend by/ })).toHaveCount(0);
  await page.reload();
  await expect(dealRow).toContainText(`Protected until ${day(120)}, extended once.`);
  await expect(dealRow.getByRole('button', { name: /^Extend by/ })).toHaveCount(0);

  // 7. Lena sees the answer on her page, and in her inbox.
  await guest.reload();
  await expect(myRows(guest).first()).toContainText('Accepted');
  await expect(myRows(guest).first()).toContainText(`Protected until ${day(120)}, extended once`);
  await expect.poll(async () => (await mails(page, lena)).map((m) => m.subject)).toEqual([linkMail!.subject, 'Your registration of Northwind was accepted']);
  const acceptedMail = (await mails(page, lena))[1]!;
  expect(acceptedMail.text).toContain(`It is protected until ${day(90)}.`);
  expect(acceptedMail.text).toMatch(/https?:\/\/\S+\/p(?![/A-Za-z0-9])/);

  // 8. Contoso: the owner declines it with a reason and a line; a second tab that still shows it can't answer it again.
  await fields.customer.fill('Contoso');
  await fields.website.fill('contoso.example');
  await fields.work.fill('We met their buyer at a fair.');
  const second = actionAnswer(guest, '"customer":"Contoso"');
  await fields.register.click();
  await second;
  await expect(myRows(guest)).toHaveCount(2);
  await expect(myRows(guest).first()).toContainText('Contoso');
  await expect.poll(async () => (await mails(page, owner)).length).toBe(2);
  await page.goto('/deals');
  const tab = await page.context().newPage();
  await tab.goto('/deals');
  const waiting = main(page).getByRole('list', { name: 'Waiting for your answer', exact: true }).getByRole('listitem');
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText('Contoso');
  await expect(waiting).toContainText('What they have done so far: We met their buyer at a fair.');
  await waiting.getByRole('button', { name: 'Decline' }).click();
  const decline = page.getByRole('dialog', { name: 'Registration of Contoso' });
  await expect(decline).toContainText('No other deal or registration with this customer.');
  await expect(decline.getByRole('button', { name: 'Decline' })).toBeDisabled();
  await decline.getByRole('radio', { name: 'Required details are missing' }).check();
  await decline.getByLabel('Add a line (optional)').fill('Add the deal’s name.');
  // While the answer is being saved (held here on its way), Escape and Close leave the dialog open.
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  // The Deals page, whatever its query: an open answer keeps ?registration= in the address, and the action posts there.
  const dealsPage = (url: URL) => url.pathname === '/deals';
  await page.route(dealsPage, async (route) => {
    if ((route.request().postData() ?? '').includes('"reason":"details"')) await held;
    await route.continue();
  });
  const declined = actionAnswer(page, '"reason":"details"');
  await decline.getByRole('button', { name: 'Decline' }).click();
  await expect(decline.getByRole('button', { name: 'Accept', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await decline.getByRole('button', { name: 'Close' }).click();
  await expect(decline).toBeVisible();
  release();
  await declined;
  await page.unroute(dealsPage);
  await expect(page.getByText('Declined. Lena Ortiz sees the reason.')).toBeVisible();
  await expect(main(page).getByRole('list', { name: 'Waiting for your answer', exact: true })).toHaveCount(0);
  // The other tab: its Accept gets the conflict message, and no deal is made of Contoso.
  await main(tab).getByRole('list', { name: 'Waiting for your answer', exact: true }).getByRole('button', { name: 'Accept' }).click();
  const stale = tab.getByRole('dialog', { name: 'Registration of Contoso' });
  await stale.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(tab.getByText('This registration was answered already. The list now shows the answer.')).toBeVisible();
  await expect(stale).toBeHidden();
  await expect(main(tab).getByRole('list', { name: 'Waiting for your answer', exact: true })).toHaveCount(0);
  await tab.close();
  await page.reload();
  await expect(main(page).getByRole('list', { name: 'Deals', exact: true }).getByRole('listitem').filter({ hasText: 'Contoso' })).toHaveCount(0);
  // The filter Declined lists Contoso with its reason, its line and the day.
  await main(page).getByRole('radio', { name: 'Declined' }).click();
  const declinedList = main(page).getByRole('list', { name: 'Declined', exact: true }).getByRole('listitem');
  await expect(declinedList).toHaveCount(1);
  await expect(declinedList).toContainText('Contoso');
  await expect(declinedList).toContainText('Required details are missing');
  await expect(declinedList).toContainText('Add the deal’s name.');
  await expect(declinedList).toContainText(`Declined on ${day(0)}`);
  // Lena: declined, the reason as a sentence and the line; the answer by email too.
  await guest.reload();
  const contoso = myRows(guest).filter({ hasText: 'Contoso' });
  await expect(contoso).toContainText('Declined');
  await expect(contoso).toContainText('Required details are missing');
  await expect(contoso).toContainText('Add the deal’s name.');
  await expect.poll(async () => (await mails(page, lena)).map((m) => m.subject))
    .toEqual([linkMail!.subject, 'Your registration of Northwind was accepted', 'Your registration of Contoso was declined']);
  const declinedMail = (await mails(page, lena))[2]!;
  expect(declinedMail.text).toContain('The reason: Required details are missing.');
  expect(declinedMail.text).toContain('They added: Add the deal’s name.');
  // The owner got one email per registration, the double click's included.
  expect((await mails(page, owner)).map((m) => m.subject)).toEqual([subject, 'Lena Ortiz at Litware Group registered a deal: Contoso']);

  // 9. A second browser of Lena's is signed in too. The owner turns her access off, her plan link with it.
  const { context: phone, guest: lenaPhone } = await openAsGuest(browser, link);
  await expect(lenaPhone).toHaveURL(/\/p$/);
  await lenaPhone.goto('/p/deals');
  await expect(myRows(lenaPhone)).toHaveCount(2);
  const panelAgain = await accessPanel(page, accountId, 'Lena Ortiz');
  await panelAgain.getByRole('button', { name: 'Turn off' }).click();
  const confirm = page.getByRole('dialog', { name: 'Turn off access for Lena Ortiz?' });
  await expect(confirm).toContainText('Lena Ortiz can no longer open their page or their links to Mutual Action Plans, on any device. Links you sent for a business case or a review summary stay open. Stop those where you shared them.');
  await confirm.getByRole('button', { name: 'Turn off' }).click();
  await expect(confirm).toBeHidden();
  await expect(panelAgain.getByRole('status')).toHaveText('Access turned off, and 1 plan link too.');
  await expect(panelAgain).toContainText('No link yet');
  await expect(panelAgain.getByRole('button', { name: 'Turn off' })).toHaveCount(0);
  // Its button is gone: focus goes to Send link, not to the page.
  await expect(panelAgain.getByRole('button', { name: 'Send link' })).toBeFocused();
  // The page Lena still has open: Register takes her to the note, and the cookie is gone.
  await fields.customer.fill('Fabrikam');
  await fields.website.fill('fabrikam.example');
  await fields.work.fill('A first call.');
  await fields.register.click();
  await expect(guest).toHaveURL(/\/p\?access=off$/);
  await expect(main(guest).getByRole('status')).toHaveText('Your access was turned off. Ask your contact if you think this is a mistake.');
  await expect(main(guest).getByRole('heading', { level: 1, name: 'Sign in with your link' })).toBeVisible();
  expect(await partnerCookie(lenaContext)).toBeUndefined();
  // Her other browser, on its next page, says so too.
  await lenaPhone.reload();
  await expect(main(lenaPhone).getByRole('status')).toHaveText('Your access was turned off. Ask your contact if you think this is a mistake.');
  await expect(main(lenaPhone).getByText('Northwind')).toHaveCount(0);
  // Her plan link's session shows the removed page; the link itself opens nothing.
  await guest.goto(`/m/${mapId}`);
  await expect(guest).toHaveURL(/\/c\/removed$/);
  await expect(main(guest).getByRole('heading', { level: 1, name: 'Your access to this MAP was removed' })).toBeVisible();
  // The plan link itself, opened in a browser with no session, no longer reaches the plan.
  const stranger = await openAsGuest(browser, planLink);
  await expect(stranger.guest).not.toHaveURL(new RegExp(`/m/${mapId}`));
  await expect(main(stranger.guest).getByRole('heading', { level: 1, name: 'This link doesn’t work' })).toBeVisible();
  await expect(main(stranger.guest).getByRole('heading', { name: 'Litware Group as reseller' })).toHaveCount(0);
  await stranger.context.close();
  // The personal link no longer signs in, and nothing was registered after Turn off.
  await guest.goto(link);
  await expect(guest).toHaveURL(/\/p\?link=invalid$/);
  await page.goto('/deals');
  await expect(main(page)).not.toContainText('Fabrikam');
  await lenaContext.close();
  await phone.close();
});

test('two people at one partner each see only their own; with no tick a person stays signed in and sees nothing; a new link goes only to a live one', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const tag = emailTag();
  const lena = `lena.ortiz+${tag}@example.com`;
  const ben = `ben.kim+${tag}@example.com`;
  const { accountId } = await signedPartner(page, 'Access Pair', tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', role: 'seller', emailTag: tag });
  await seed(page, { fixture: 'contact', accountId, name: 'Ben Kim', role: 'seller', emailTag: tag });

  // Lena's link by email; Ben's copied, where the browser refuses the clipboard: the address shows in a field to copy.
  const lenaPanel = await accessPanel(page, accountId, 'Lena Ortiz');
  await lenaPanel.getByRole('button', { name: 'Send link' }).click();
  await expect(lenaPanel.getByRole('status')).toHaveText(`Link sent to ${lena}.`);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  });
  // accessPanel left People's rows open on this page.
  const people = page.getByTestId('people-line');
  await people.getByRole('button', { name: 'Access for Ben Kim' }).click();
  const benPanel = people.getByRole('group', { name: 'Access for Ben Kim' });
  await expect(benPanel.getByRole('checkbox', { name: 'Register deals' })).toBeChecked();
  await benPanel.getByRole('button', { name: 'Copy link' }).click();
  const field = benPanel.getByLabel('Link for Ben Kim', { exact: true });
  await expect(field).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
  await expect(field).toHaveAttribute('readonly', '');
  await field.focus();
  expect(await field.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0))).toBe(await field.inputValue());
  const benLink = await field.inputValue();
  expect(await mails(page, ben)).toEqual([]);

  // Two people, two browsers: each registers, and each sees only their own.
  const [linkMail] = await mails(page, lena);
  const lenaAt = await openAsGuest(browser, personalLinkIn(linkMail!));
  const benAt = await openAsGuest(browser, benLink);
  await expect(main(benAt.guest)).toContainText('Signed in as Ben Kim, Litware Group.');
  for (const [at, customer, website] of [[lenaAt.guest, 'Northwind', 'northwind.example'], [benAt.guest, 'Tailspin Toys', 'tailspin.example']] as const) {
    const fields = form(at);
    await fields.customer.fill(customer);
    await fields.website.fill(website);
    await fields.work.fill('One call so far.');
    await fields.register.click();
    await expect(myRows(at)).toHaveCount(1);
  }
  await lenaAt.guest.reload();
  await benAt.guest.reload();
  await expect(myRows(lenaAt.guest)).toHaveCount(1);
  await expect(myRows(lenaAt.guest)).toContainText('Northwind');
  await expect(main(lenaAt.guest)).not.toContainText('Tailspin Toys');
  await expect(myRows(benAt.guest)).toHaveCount(1);
  await expect(myRows(benAt.guest)).toContainText('Tailspin Toys');
  await expect(main(benAt.guest)).not.toContainText('Northwind');

  // Ben's tick comes off: he stays signed in, and his page says nothing is shared, without his rows.
  await page.reload();
  const benAgain = await accessPanel(page, accountId, 'Ben Kim');
  const unticked = actionAnswer(page, '"access":[]');
  await benAgain.getByRole('checkbox', { name: 'Register deals' }).uncheck();
  await unticked;
  await expect(benAgain.getByRole('checkbox', { name: 'Register deals' })).not.toBeChecked();
  await benAt.guest.reload();
  await expect(main(benAt.guest)).toContainText('Nothing is shared with you right now.');
  await expect(main(benAt.guest)).not.toContainText('Tailspin Toys');
  await expect(main(benAt.guest).getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(main(benAt.guest).getByLabel('Work email')).toHaveCount(0);
  expect(await partnerCookie(benAt.context)).toBeTruthy();
  await benAt.guest.reload();
  await expect(main(benAt.guest)).toContainText('Nothing is shared with you right now.');

  // Lena's access is turned off.
  const lenaAgain = await accessPanel(page, accountId, 'Lena Ortiz');
  await lenaAgain.getByRole('button', { name: 'Turn off' }).click();
  await page.getByRole('dialog', { name: 'Turn off access for Lena Ortiz?' }).getByRole('button', { name: 'Turn off' }).click();
  await expect(lenaAgain.getByRole('status')).toHaveText('Access turned off.');

  // 10. At /p with no session: an unknown address and Lena's get the same answer, and no email. Ben's link is live (no
  // tick is not off), so his address gets a new link: once it has arrived, the two before it had their turn.
  const fresh = await openAsGuest(browser, '/p');
  await expect(main(fresh.guest).getByRole('heading', { level: 1, name: 'Sign in with your link' })).toBeVisible();
  const lenaBefore = (await mails(page, lena)).length;
  const relinkSent = 'If that address can use this page, a new link is on its way. Check your inbox.';
  for (const address of [`nobody+${tag}@example.com`, lena, ben]) {
    // A page read again for each address: the form keeps its last answer on screen, so only an empty form shows that
    // what appears next is this address's own answer. (The answer's body is not read from the network: once the page
    // has taken it in, the browser may no longer hold it.)
    await fresh.guest.goto('/p');
    // Until the page's scripts have run, the browser would send the form its own way and no answer would come.
    await fresh.guest.waitForLoadState('networkidle');
    await expect(main(fresh.guest).getByRole('status')).toHaveCount(0);
    await expect(main(fresh.guest).getByRole('alert')).toHaveCount(0);
    await main(fresh.guest).getByLabel('Work email').fill(address);
    const answered = actionAnswer(fresh.guest, JSON.stringify(address));
    await main(fresh.guest).getByRole('button', { name: 'Send me a link' }).click();
    await answered;
    await expect(main(fresh.guest).getByRole('status'), address).toHaveText(relinkSent);
    await expect(main(fresh.guest).getByRole('alert'), address).toHaveCount(0);
  }
  await expect.poll(async () => (await mails(page, ben)).length).toBe(1);
  expect(personalLinkIn((await mails(page, ben))[0]!)).not.toBe(benLink);
  expect(await mails(page, `nobody+${tag}@example.com`)).toEqual([]);
  expect(await mails(page, lena)).toHaveLength(lenaBefore);
  expect(await partnerCookie(fresh.context)).toBeUndefined();

  for (const at of [lenaAt, benAt, fresh]) await at.context.close();
});

test('Deals open from before a registration: This week’s line opens its answer; after a decline the same customer is taken again; a new email in People ends the page', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const tag = emailTag();
  const lena = `lena.ortiz+${tag}@example.com`;
  const { accountId } = await signedPartner(page, 'Access Changer', tag);
  await seed(page, { fixture: 'contact', accountId, name: 'Lena Ortiz', role: 'seller', emailTag: tag });
  const panel = await accessPanel(page, accountId, 'Lena Ortiz');
  await panel.getByRole('button', { name: 'Send link' }).click();
  await expect(panel.getByRole('status')).toHaveText(`Link sent to ${lena}.`);
  const { context, guest } = await openAsGuest(browser, personalLinkIn((await mails(page, lena))[0]!));
  await expect(guest).toHaveURL(/\/p$/);
  const fields = form(guest);
  const register = async (customer: string, website: string) => {
    await fields.customer.fill(customer);
    await fields.website.fill(website);
    await fields.work.fill('One call so far.');
    const sent = actionAnswer(guest, `"customer":"${customer}"`);
    await fields.register.click();
    await sent;
  };

  // The owner has Deals open while nothing waits yet.
  await page.goto('/deals');
  await expect(main(page)).toContainText('No deals yet.');
  await register('Northwind', 'northwind.example');
  await expect(myRows(guest)).toHaveCount(1);

  // This week by the sidebar, a move inside the app, then its line: Deals shows the answer to the new registration.
  const answerFromWeek = async () => {
    await sidebarWeek(page).click();
    await expect(page).toHaveURL(/\/this-week$/);
    const line = main(page).getByRole('region', { name: 'Registrations waiting for your answer' }).getByRole('link');
    await expect(line).toHaveCount(1);
    await line.click();
    await expect(page).toHaveURL(/\/deals\?registration=dr_[0-9a-z]+$/);
    const answer = page.getByRole('dialog', { name: 'Registration of Northwind' });
    await expect(answer).toBeVisible();
    return answer;
  };
  const first = await answerFromWeek();
  await expect(first).toContainText('No other deal or registration with this customer.');
  await first.getByRole('radio', { name: 'The customer is already known' }).check();
  const declined = actionAnswer(page, '"reason":"known"');
  await first.getByRole('button', { name: 'Decline' }).click();
  await declined;
  await expect(first).toBeHidden();
  await expect(page).toHaveURL(/\/deals$/);
  // No registration waits any more and the row that opened it never was: focus goes to the page's heading.
  await expect(page.getByRole('heading', { level: 1, name: 'Deals' })).toBeFocused();

  // After the decline, Lena registers the same customer again, and it is taken.
  await guest.reload();
  await expect(myRows(guest).first()).toContainText('Declined');
  await register('Northwind', 'https://www.northwind.example');
  await expect(main(guest).getByRole('status')).toHaveText('Registered. You get an answer within 48 hours.');
  await expect(myRows(guest)).toHaveCount(2);
  await expect(myRows(guest).first()).toContainText('Waiting for an answer');
  // The owner, still on the Deals page from before: This week's line opens the new one, which lists the declined one.
  const second = await answerFromWeek();
  const claims = second.getByRole('list', { name: 'Other deals and registrations with this customer' });
  await expect(claims.getByRole('listitem')).toHaveCount(1);
  await expect(claims).toContainText('Registration · Declined');
  await page.keyboard.press('Escape');
  await expect(second).toBeHidden();
  await expect(page).toHaveURL(/\/deals$/);
  await expect(main(page).getByRole('list', { name: 'Waiting for your answer', exact: true }).getByRole('listitem')).toHaveCount(1);

  // While Lena's page is open, the owner changes her email in People: that ends her link on that save.
  await page.goto(`/partners/${accountId}`);
  const people = page.getByTestId('people-line');
  await people.getByRole('button', { name: COPY.CHANGE_PEOPLE }).click();
  const row = people.getByRole('listitem').filter({ hasText: 'Lena Ortiz' });
  await row.getByRole('button', { name: /^Email: / }).click();
  await row.getByRole('textbox', { name: 'Email' }).fill(`lena+${tag}@litware.example`);
  const changed = actionAnswer(page, '"email"');
  await row.getByRole('textbox', { name: 'Email' }).press('Enter');
  await changed;
  // Her Access panel says so: no live link is shown.
  await people.getByRole('button', { name: 'Access for Lena Ortiz' }).click();
  const access = people.getByRole('group', { name: 'Access for Lena Ortiz' });
  await expect(access).toContainText('No link yet');
  await expect(access.getByRole('button', { name: 'Turn off' })).toHaveCount(0);
  // Her next action lands on the note, and the cookie is gone.
  await fields.customer.fill('Fabrikam');
  await fields.website.fill('fabrikam.example');
  await fields.work.fill('A first call.');
  await fields.register.click();
  await expect(guest).toHaveURL(/\/p\?access=off$/);
  await expect(main(guest).getByRole('status')).toHaveText('Your access was turned off. Ask your contact if you think this is a mistake.');
  expect(await partnerCookie(context)).toBeUndefined();
  await context.close();
});
