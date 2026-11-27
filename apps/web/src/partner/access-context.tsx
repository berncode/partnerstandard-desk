'use client';

// What the partner page knows of the account's personal links, read once for the whole page: People shows and changes
// them in its Access panel, and Deals we work on together names who can see the list (part 2, decision 15). One read,
// one state: a tick saved in People changes the Deals line at once, without another read.
import type { PersonLinkView } from '@partner-desk/commands';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { partnerAccessRead } from '@/app/(signed-in)/actions/partner-access';
import { usePartner } from './partner-context';

/**
 * What the page knows of the account's personal links: read when the page opens, and again once a save that may have
 * turned a link off has landed (see `AccessProvider`).
 */
export type AccessState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; links: Record<string, PersonLinkView>; mail: boolean };

interface AccessValue {
  access: AccessState;
  /** A link as a save answered it (null: none now): on screen at once, for People and for Deals. */
  setLink(personId: string, link: PersonLinkView | null): void;
}

// [builder's call] Outside a provider (a component test of one section) nothing is known: no Access button, no line.
// Costs if wrong: a section rendered without the provider shows less, never a wrong name.
const AccessContext = createContext<AccessValue>({ access: { status: 'loading' }, setLink: () => {} });

/**
 * The page's access read. Mounted inside `PartnerContext.Provider`: it needs the account and its people. `settled` is
 * false while the page's changes are still saving (the partner page's editor), as `People` took it before.
 */
export function AccessProvider({ settled = true, children }: { settled?: boolean; children: ReactNode }) {
  const { account, book } = usePartner();
  const people = book.people.filter((p) => p.accountId === account.id);
  // What the links depend on: who is here, and with which address. Saving a new address, a removal, or the row back by
  // Undo turns a link off on the server (the sweep after a Partners write), so the access is read again once that save
  // has landed; until then the panel shows what it read last. The case of an address changes nothing.
  const key = [account.id, ...people.map((p) => `${p.id}:${(p.email ?? '').trim().toLowerCase()}`).sort()].join('|');
  const [read, setRead] = useState<{ key: string; access: AccessState } | null>(null);
  const access: AccessState = read?.access ?? { status: 'loading' };
  // While a save is on its way, only what was read already is wanted: with nothing read yet (the first read still on its
  // way when an address changed), nothing is, so no read starts before the server has turned the old address's link off.
  const wanted = settled ? key : (read?.key ?? null);
  useEffect(() => {
    if (wanted !== key) return;
    let current = true;
    const show = (next: AccessState) => { if (current) setRead({ key, access: next }); };
    partnerAccessRead({ accountId: account.id }).then(
      (out) => show(out.ok
        ? { status: 'ready', links: Object.fromEntries(out.links.map((link) => [link.personId, link])), mail: out.mailConfigured }
        : { status: 'failed' }),
      () => show({ status: 'failed' }),
    );
    return () => { current = false; };
  }, [account.id, key, wanted]);
  const setLink = (personId: string, link: PersonLinkView | null) =>
    setRead((now) => {
      if (!now || now.access.status !== 'ready') return now;
      const links = { ...now.access.links };
      if (link) links[personId] = link;
      else delete links[personId];
      return { ...now, access: { ...now.access, links } };
    });
  return <AccessContext.Provider value={{ access, setLink }}>{children}</AccessContext.Provider>;
}

/** The page's access read, for People and for Deals we work on together. */
export const useAccess = (): AccessValue => useContext(AccessContext);
