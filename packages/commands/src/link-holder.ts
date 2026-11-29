// Who holds a personal link now, by the company's Partners file: one rule for every command of the person (`standing`)
// and for the company's "who can see it" (`opens` in `readPartnerAccess`). Not exported from the package.
import type { PartnerAccount, PartnerBook, Person } from '@partner-desk/core';
import type { PartnerLink } from './directory';
import { emailHash } from './map-links';

/**
 * The link's person as Partners has them now: in People, of the link's account (which Partners still lists), with an
 * address that hashes as the link's. Else null: the link is not theirs any more, whatever our table says. The one rule
 * for `standing` (every command of the person) and for the company's `opens`.
 */
export function holderOf(book: PartnerBook, link: Pick<PartnerLink, 'personId' | 'accountId' | 'emailHash'>): { person: Person; account: PartnerAccount } | null {
  const person = book.people.find((p) => p.id === link.personId);
  const account = person && person.accountId === link.accountId ? book.accounts.find((a) => a.id === person.accountId) : undefined;
  return person && account && emailHash(person.email ?? '') === link.emailHash ? { person, account } : null;
}
