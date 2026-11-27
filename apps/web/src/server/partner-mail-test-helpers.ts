// Test support for the partner emails (partner-link-mail, registration-mail). Not imported by app code.
import {
  acceptRegistration, changePartner, declineRegistration, issuePartnerLink, MemoryNotificationLog, readPartners, type Actor, type Deps,
} from '@partner-desk/commands';
import { makeTestDeps } from '@partner-desk/commands/testing';
import { MemoryMailer } from './mailer';
import type { MailSender } from './map-link-mail';
import type { OwnerContact } from './map-notifications';
import type { PartnerLinkMailDeps } from './partner-link-mail';
import type { RegistrationMailDeps } from './registration-mail';

export const NOW = '2026-11-27T09:30:00.000Z';
export const COMPANY = 'co_test000001';
export const OWNER = 'u1';
export const ruth: Actor = { kind: 'owner', userId: OWNER, displayName: 'Ruth' };
/** Who presses Send link or Accept: Ruth, with her address as replies' destination. */
export const ruthSender: MailSender = { actor: ruth, name: 'Ruth', email: 'ruth@example.com' };

export function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

const hosted: OwnerContact = {
  userId: OWNER, name: 'Ruth', email: 'ruth@example.com', recipients: [{ name: 'Ruth', email: 'ruth@example.com' }], team: false,
};
const team: OwnerContact = {
  userId: OWNER, name: 'Halden', email: null, team: true,
  recipients: [
    { name: 'Ada Admin', email: 'ada@halden.example' }, { name: 'Bo Admin', email: 'bo@halden.example' }, { name: 'Pia Manager', email: 'pia@halden.example' },
  ],
};

/**
 * Ruth's company (Litware Group with Lena Ortiz, Ben Kim; reseller type signed), Lena's waiting registration of Northwind
 * (registered at NOW) and Lena's link, made by Ruth. `server: 'company'` makes the owner a company server's.
 */
export async function mailWorld(options: { server?: 'hosted' | 'company'; mailer?: MemoryMailer | null; ourName?: string | null } = {}) {
  const deps: Deps = makeTestDeps({ companies: { [OWNER]: COMPANY } });
  deps.clock = () => NOW;
  value(await readPartners(deps, ruth, { companyId: COMPANY }));
  const add = async (entity: string, values: Record<string, unknown>) =>
    value(await changePartner(deps, ruth, { companyId: COMPANY, change: { kind: 'add', entity, values } as never }));
  await add('account', { id: 'a_lit001', company: 'Litware Group' });
  await add('person', { id: 'e_lena01', accountId: 'a_lit001', name: 'Lena Ortiz', role: 'seller', email: 'lena.ortiz@example.com' });
  await add('person', { id: 'e_benk01', accountId: 'a_lit001', name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
  await add('partner', { id: 'p_res001', accountId: 'a_lit001', partnerType: 'reseller' });
  value(await changePartner(deps, ruth, { companyId: COMPANY, change: { kind: 'markSigned', partnerId: 'p_res001', signedDate: '2026-10-01' } }));
  const issued = value(await issuePartnerLink(deps, ruth, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: ['registerDeals'] }));
  const dealFile = (await deps.directory.dealBook(COMPANY))!.fileId;
  const registered = await deps.dealBooks.apply({ fileId: dealFile }, {
    kind: 'register', registeredOn: '2026-11-27', answerHours: 48,
    values: { partnerId: 'p_res001', registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example', workDone: 'Calls.' },
  }, { now: NOW, actor: 'Test' });
  if (!registered.ok) throw new Error('setup');
  const registrationId = registered.entityId!;

  const mailer = options.mailer === undefined ? new MemoryMailer() : options.mailer;
  const contact = options.server === 'company' ? team : hosted;
  const logged: Array<[string, Record<string, string>]> = [];
  const base: PartnerLinkMailDeps = {
    mailer, owner: async (id) => (id === OWNER ? { contact, deps } : null),
    ourName: async () => (options.ourName === undefined ? 'Contoso' : options.ourName), appUrl: 'https://desk.example',
    log: (event, ids) => { logged.push([event, ids]); },
  };
  const dedupe = new MemoryNotificationLog();
  const mail: RegistrationMailDeps = { ...base, dedupe, links: deps.partnerLinks, timeZoneOf: async () => 'Europe/Berlin', clock: () => NOW };
  const stamp = async (id: string) => {
    const read = await deps.dealBooks.read({ fileId: dealFile });
    if (!read.ok) throw new Error('read');
    return read.snapshot.value.registrations.find((r) => r.id === id)!.updatedAt;
  };
  const accept = async () => value(await acceptRegistration(deps, ruth, { companyId: COMPANY, id: registrationId, expectedUpdatedAt: await stamp(registrationId) }));
  const decline = async (reason: string, note: string) =>
    value(await declineRegistration(deps, ruth, { companyId: COMPANY, id: registrationId, expectedUpdatedAt: await stamp(registrationId), reason, note }));
  const to = { ownerUserId: OWNER, companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', email: 'lena.ortiz@example.com' };
  const input = { ownerUserId: OWNER, companyId: COMPANY, registrationId };
  return { deps, mailer, base, mail, dedupe, logged, token: issued.token, registrationId, accept, decline, to, input, contact };
}
