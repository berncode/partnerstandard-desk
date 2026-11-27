'use client';

// People belong to the partner.
import { activeSellerCount, PERSON_ROLES, type Person, type PersonRole } from '@partner-desk/core';
import { COPY, PERSON_ROLE_LABELS } from '@partner-desk/copy';
import type { PersonLinkView } from '@partner-desk/commands';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { partnerAccessRead } from '@/app/(signed-in)/actions/partner-access';
import { useViewer } from '@/storage-context';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { controlClass } from '@/ui/control';
import { InlineText } from '@/ui/inline-text';
import { Section } from '@/ui/pieces';
import { sayIfRefused, useAct, usePartner } from './partner-context';
import { PersonAccess } from './person-access';

const control = cn(controlClass, 'disabled:opacity-70');

/** An empty email is no email. */
const emailOf = (value: string) => value.trim() || null;

/**
 * What the page knows of the account's personal links: read when People opens, and again once a save that may have
 * turned a link off has landed (see `People`).
 */
type AccessState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; links: Record<string, PersonLinkView>; mail: boolean };

function PersonItem({ person, access, timeZone, onLink }: {
  person: Person; access: AccessState; timeZone?: string; onLink: (personId: string, link: PersonLinkView | null) => void;
}) {
  const { dispatch, readOnly } = usePartner();
  const viewer = useViewer();
  const act = useAct();
  const [showAccess, setShowAccess] = useState(false);
  const hasEmail = Boolean(person.email?.trim());
  const update = (patch: Partial<Person>) =>
    dispatch({ kind: 'update', entity: 'person', id: person.id, patch }, { label: COPY.PERSON_UPDATED });
  // Only sellers can be active sellers.
  const setRole = (role: PersonRole) => update(role === 'seller' ? { role } : { role, activeSeller: false });

  return (
    <li className="px-3 py-2">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-x-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_15rem] lg:items-center">
          <InlineText value={person.name} label={COPY.FIELD_NAME} field="name" disabled={readOnly} className="text-sm font-medium"
            onCommit={(name) => update({ name })} />
          <InlineText value={person.title} label={COPY.FIELD_TITLE} field="title" disabled={readOnly} placeholder={COPY.FIELD_TITLE}
            className="text-sm text-ink-2" onCommit={(title) => update({ title })} />
          <InlineText value={person.email ?? ''} label={COPY.FIELD_EMAIL} field="email" disabled={readOnly} placeholder={COPY.FIELD_EMAIL}
            className="text-sm text-ink-2" onCommit={(email) => update({ email: emailOf(email) })} />
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label={COPY.FIELD_ROLE} value={person.role} disabled={readOnly} className={cn(control, 'h-7 w-auto')}
              onChange={(e) => sayIfRefused(setRole(e.target.value as PersonRole))}>
              {PERSON_ROLES.map((role) => <option key={role} value={role}>{PERSON_ROLE_LABELS[role]}</option>)}
            </select>
            {person.role === 'seller' && (
              <label className="inline-flex items-center gap-2 text-sm">
                <input type="checkbox" checked={person.activeSeller} disabled={readOnly} className="h-4 w-4 accent-brand-strong"
                  onChange={(e) => sayIfRefused(update({ activeSeller: e.target.checked }))} />
                {COPY.ACTIVE_SELLER}
              </label>
            )}
          </div>
        </div>
        {hasEmail && access.status === 'ready' && (
          <Button variant="ghost" size="sm" className="h-7 text-ink-2" aria-label={COPY.ACCESS_FOR(person.name)} aria-expanded={showAccess}
            onClick={() => setShowAccess(!showAccess)}>
            <KeyRound className="h-3.5 w-3.5" aria-hidden />
            {COPY.ACCESS_BUTTON}
          </Button>
        )}
        {!hasEmail && !readOnly && <span className="self-center text-xs text-ink-3">{COPY.ACCESS_NO_EMAIL}</span>}
        {!readOnly && (
          <Button variant="ghost" size="icon" className="h-7 w-7 text-ink-3" aria-label={COPY.DELETE_NAMED(person.name)}
            onClick={() => act({ kind: 'delete', entity: 'person', id: person.id }, { label: COPY.PERSON_DELETED })}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        )}
      </div>
      {showAccess && hasEmail && access.status === 'ready' && (
        <PersonAccess person={person} link={access.links[person.id] ?? null} mail={access.mail} readOnly={readOnly || viewer} timeZone={timeZone}
          onChanged={(link) => onLink(person.id, link)} />
      )}
    </li>
  );
}

/** *Add person*: name, title, email and role. Escape or Cancel closes it. */
function AddPerson({ onClose }: { onClose: () => void }) {
  const { account, dispatch } = usePartner();
  const [draft, setDraft] = useState({ name: '', title: '', email: '', role: 'contact' as PersonRole });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formId = useId();
  const set = (patch: Partial<typeof draft>) => { setDraft({ ...draft, ...patch }); setErrors({}); };

  const add = () => {
    const values = { accountId: account.id, name: draft.name, title: draft.title, email: emailOf(draft.email), role: draft.role };
    const outcome = dispatch({ kind: 'add', entity: 'person', values }, { label: COPY.PERSON_ADDED });
    if (!outcome.ok) return setErrors(outcome.fieldErrors ?? { name: outcome.message });
    onClose();
  };
  const field = (key: 'name' | 'title' | 'email', label: string, input: ReactNode) => (
    <label className="grid gap-1 text-xs font-medium text-ink-3">
      {label}
      {input}
      {errors[key] && <span id={`${formId}-${key}`} className="font-normal text-danger">{errors[key]}</span>}
    </label>
  );
  const textInput = (key: 'name' | 'title' | 'email') => (
    <input autoFocus={key === 'name'} type={key === 'email' ? 'email' : 'text'} value={draft[key]} className={control}
      aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `${formId}-${key}` : undefined}
      onChange={(e) => set({ [key]: e.target.value })} />
  );

  return (
    <form aria-label={COPY.NEW_PERSON} noValidate className="mt-3 grid gap-2 rounded-xl bg-surface-2/60 p-3 sm:grid-cols-2"
      onSubmit={(e) => { e.preventDefault(); add(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      {field('name', COPY.FIELD_NAME, textInput('name'))}
      {field('title', COPY.FIELD_TITLE, textInput('title'))}
      {field('email', COPY.FIELD_EMAIL, textInput('email'))}
      <label className="grid gap-1 text-xs font-medium text-ink-3">
        {COPY.FIELD_ROLE}
        <select value={draft.role} className={control} onChange={(e) => set({ role: e.target.value as PersonRole })}>
          {PERSON_ROLES.map((role) => <option key={role} value={role}>{PERSON_ROLE_LABELS[role]}</option>)}
        </select>
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" size="sm">{COPY.ADD}</Button>
        <Button variant="ghost" size="sm" onClick={onClose}>{COPY.CANCEL}</Button>
      </div>
    </form>
  );
}

/**
 * The people on the partner's side: contacts, sponsors and sellers. Active sellers answer recruitment question 3.
 * `settled` is false while the page's changes are still saving (the partner page's editor); `timeZone` is the owner's
 * (Settings), for the days in the Access panel.
 */
export function People({ settled = true, timeZone }: { settled?: boolean; timeZone?: string }) {
  const { account, book, readOnly } = usePartner();
  const [adding, setAdding] = useState(false);
  /** Set when the form closes, so *Add person* takes focus once it is back. */
  const refocus = useRef(false);
  const close = () => {
    refocus.current = true;
    setAdding(false);
  };
  const people = book.people.filter((p) => p.accountId === account.id);
  // What the links depend on: who is here, and with which address. Saving a new address, a removal, or the row back by
  // Undo turns a link off on the server (the sweep after a Partners write), so the access is read again once that save
  // has landed; until then the panel shows what it read last. The case of an address changes nothing.
  const key = [account.id, ...people.map((p) => `${p.id}:${(p.email ?? '').trim().toLowerCase()}`).sort()].join('|');
  const [read, setRead] = useState<{ key: string; access: AccessState } | null>(null);
  const access: AccessState = read?.access ?? { status: 'loading' };
  const wanted = settled ? key : (read?.key ?? key);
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
  return (
    <Section title={COPY.PEOPLE_TITLE} description={COPY.PEOPLE_TEXT}
      actions={<span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-ink-2">{COPY.ACTIVE_SELLERS(activeSellerCount(book, account.id))}</span>}>
      {people.length > 0
        ? <ul className="divide-y divide-line rounded-lg border border-line">{people.map((person) => <PersonItem key={person.id} person={person} access={access} timeZone={timeZone} onLink={setLink} />)}</ul>
        : <p className="text-sm text-ink-3">{COPY.PEOPLE_EMPTY}</p>}
      {access.status === 'failed' && people.length > 0 && <p role="status" className="mt-2 text-xs text-ink-3">{COPY.ACCESS_LOAD_FAILED}</p>}
      {!readOnly && (adding
        ? <AddPerson onClose={close} />
        : (
          <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={() => setAdding(true)}
            ref={(el) => {
              if (el && refocus.current) {
                refocus.current = false;
                el.focus();
              }
            }}>
            <Plus className="h-4 w-4" aria-hidden />
            {COPY.ADD_PERSON}
          </Button>
        ))}
    </Section>
  );
}
