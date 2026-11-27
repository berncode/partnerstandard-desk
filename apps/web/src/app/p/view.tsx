// The one view of a person at a partner (partner access, part 2): who is signed in, and their menu, read for the person
// of this request only. Server only. The actor comes from `currentPartnerPerson` and nowhere else, and nothing of the
// person is read except through the commands. Nothing here is cached across people: each request reads its own.
import { endPartnerSession, readPartnerView, type CommandResult, type Failure, type PartnerView } from '@partner-desk/commands';
import type { ViewKind } from '@partner-desk/core';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import { ReconnectRequired, StoreFailure, TokenUnavailable } from '@partner-desk/storage';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { PARTNER_PATH } from '@/server/partner-session';
import { currentPartnerPerson, partnerAccessDeps, type ActivePartnerPerson } from '@/server/runtime';
import { leavePartnerPage } from './actions';
import { ViewNav } from './menu';

export type ViewRead = { kind: 'ready'; person: ActivePartnerPerson; view: PartnerView; companyName: string } | { kind: 'unavailable' };

/**
 * A command whose store throws (the owner's Google access to reconnect, Google not answering) answers as a file that
 * can't be used: the page says it can't be shown, and the session stays. Anything else thrown is a bug and goes on. The
 * command's own answer keeps its type (the plan's `pauseMapId` included).
 */
export async function guarded<R extends CommandResult<unknown>>(run: () => Promise<R>): Promise<R | Failure> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ReconnectRequired || error instanceof StoreFailure || error instanceof TokenUnavailable) {
      return { ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE };
    }
    throw error;
  }
}

/** Their access is gone: the session ends here (a server component can't change the cookie; the next request reads none). */
export async function endSession(person: ActivePartnerPerson): Promise<void> {
  await endPartnerSession(partnerAccessDeps(), person.sessionToken);
}

/**
 * `forbidden` from any of a page's reads means the person's access is gone: the session ends here and the page goes to
 * the access-off note. A read the page did not make (null) is skipped.
 */
export async function endIfForbidden(read: Extract<ViewRead, { kind: 'ready' }>, ...outs: Array<CommandResult<unknown> | null>): Promise<void> {
  if (outs.some((out) => out !== null && !out.ok && out.error === 'forbidden')) {
    await endSession(read.person);
    redirect(`${PARTNER_PATH}?access=off`);
  }
}

/** A heading and the one sentence of why nothing else shows. */
export function ViewNote({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p role="alert" className="mt-2 text-ink-2">{text}</p>
    </div>
  );
}

/** The way back from one item to its list, above the item; not on paper. */
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <p className="mb-4 print:hidden">
      <Link href={href} className="rounded text-sm text-ink-2 underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">
        {children}
      </Link>
    </p>
  );
}

/**
 * The menu of a signed-in person. `forbidden` ends the session; anything else that fails is unavailable and keeps it.
 * [builder's call] (part 1) The company's name, else the owner's own name, names whose page this is. Costs if wrong: one
 * string.
 */
export async function viewFor(person: ActivePartnerPerson): Promise<ViewRead | { kind: 'forbidden' }> {
  const out = await guarded(() => readPartnerView(person.deps, person.actor, {}));
  if (!out.ok) {
    if (out.error !== 'forbidden') return { kind: 'unavailable' };
    await endSession(person);
    return { kind: 'forbidden' };
  }
  return { kind: 'ready', person, view: out.value, companyName: person.ourName || person.ownerName };
}

/**
 * The signed-in person and their menu, for a page under /p. Signed out, it goes to /p with the note of why
 * (`?access=off` for a link turned off, `?session=ended` for an ended session); `forbidden` ends the session and goes to
 * `/p?access=off`. [builder's call] (decision 6) After signing in again the person starts at /p, not at the deep link.
 * Costs if wrong: a `next` parameter.
 */
export async function readView(): Promise<ViewRead> {
  const person = await currentPartnerPerson();
  if (person.kind !== 'active') {
    redirect(person.kind === 'off' ? `${PARTNER_PATH}?access=off` : person.kind === 'expired' ? `${PARTNER_PATH}?session=ended` : PARTNER_PATH);
  }
  const read = await viewFor(person);
  if (read.kind === 'forbidden') redirect(`${PARTNER_PATH}?access=off`);
  return read;
}

/** Part 1's Sign out: ends this browser's session and goes back to /p. */
export function SignOutButton() {
  return (
    <form action={leavePartnerPage}>
      <button type="submit" className="rounded text-sm text-ink-2 underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">{COPY.SIGN_OUT}</button>
    </form>
  );
}

/** A menu that can't be read: a plain note, never the owner's storage words, and Sign out. The session stays. */
export function ViewUnavailable() {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_PAGE_TITLE}</h1>
      <p role="alert" className="mt-2 text-ink-2">{COPY.PARTNER_VIEW_UNAVAILABLE}</p>
      <div className="mt-6"><SignOutButton /></div>
    </div>
  );
}

/**
 * The frame of every page of the view (decision 8), inside `LinkFrame wide`: one header row, "Signed in as Lena Ortiz,
 * Litware Group." and Sign out, then, on a kind's page, the menu row when the person may open two or more kinds. The
 * landing (`current` null) draws no row: its own list holds the same entries, and they show and are heard once. The page
 * below keeps its own heading. It holds no state: a page kept alive shows what the latest read says.
 */
export function ViewFrame({ view, current, children }: { view: PartnerView; current: ViewKind | null; children: ReactNode }) {
  return (
    <div>
      {/* Not on paper, on every page of the view: "Signed in as" and Sign out are for the screen, so a case or a summary
          printed from the view is the page its own link prints, and any other page of the view prints without them. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 print:hidden">
        <p className="min-w-0 text-sm break-words text-ink-2">{COPY.REGISTER_SIGNED_IN_AS(view.personName, view.partnerName)}</p>
        <SignOutButton />
      </div>
      {view.kinds.length >= 2 && current !== null && <ViewNav kinds={view.kinds} current={current} />}
      <div className="mt-6 print:mt-0">{children}</div>
    </div>
  );
}

/**
 * A kind the person may not open now, in the frame: its name and the not-shared note (decision 6). Never another
 * person's data, an error page or a redirect. Every address of a kind answers with it, its present view too.
 */
export function NotShared({ view, kind }: { view: PartnerView; kind: ViewKind }) {
  return (
    <ViewFrame view={view} current={kind}>
      <h1 className="text-xl font-semibold tracking-tight">{PARTNER_VIEW_LABELS[kind]}</h1>
      <p className="mt-2 text-ink-2">{COPY.PARTNER_VIEW_NOT_SHARED}</p>
    </ViewFrame>
  );
}
