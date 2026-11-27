import { endPartnerSession, readMyRegistrations } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { currentPartnerPerson, partnerAccessDeps } from '@/server/runtime';
import { leavePartnerPage, requestPartnerLink } from './actions';
import { RegisterPage } from './register-page';
import { SignInForm } from './sign-in-form';

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const SignOut = () => (
  <form action={leavePartnerPage} className="mt-6">
    <button type="submit" className="rounded text-sm text-ink-2 underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">{COPY.SIGN_OUT}</button>
  </form>
);

/** The sign-in form, with a plain note above it on why the person is here. */
function SignedOut({ note }: { note: string | null }) {
  return (
    <div>
      {note && <p role="status" className="mb-6 rounded-lg border border-line bg-surface px-3 py-2 text-sm">{note}</p>}
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_SIGN_IN_TITLE}</h1>
      <p className="mt-2 text-ink-2">{COPY.PARTNER_SIGN_IN_TEXT}</p>
      <SignInForm onRequest={requestPartnerLink} />
    </div>
  );
}

/** A day in the owner's time zone, as an IsoDate: what "today" means for a protection that ends on a day. */
const todayIn = (timeZone: string, now: string): string => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

/**
 * What /p shows, read inside a Suspense child (cookies and searchParams). With a session and the tick Register deals it
 * is the person's page, from `readMyRegistrations` alone. With a session and no tick left it says nothing is shared and
 * reads nothing (decision 5): the person stays signed in. Anything else shows the email form, with a plain note on why.
 * No note says whether a link ever existed beyond what the person already knows.
 */
export async function PartnerPageBody({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const person = await currentPartnerPerson();
  if (person.kind === 'active') {
    if (!person.actor.access.includes('registerDeals')) {
      return (
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_PAGE_TITLE}</h1>
          <p className="mt-2 text-ink-2">{COPY.PARTNER_NOTHING_SHARED}</p>
          <SignOut />
        </div>
      );
    }
    const read = await readMyRegistrations(person.deps, person.actor, {});
    if (!read.ok) {
      if (read.error === 'forbidden') {
        // Their access is gone. A server component can't change the cookie: the session ends here, and the cookie it left
        // is a session that no longer exists, which the next request answers as an ended session.
        await endPartnerSession(partnerAccessDeps(), person.sessionToken);
        return <SignedOut note={COPY.PARTNER_ACCESS_OFF} />;
      }
      // Never the owner's storage words: the file can't be used, and the person can only wait or tell their contact.
      return (
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_PAGE_TITLE}</h1>
          <p role="alert" className="mt-2 text-ink-2">{COPY.REGISTER_UNAVAILABLE}</p>
          <SignOut />
        </div>
      );
    }
    // [builder's call] The company's name, else the owner's own name, in the heading. Costs if wrong: one string.
    return <RegisterPage page={read.value} companyName={person.ourName || person.ownerName} today={todayIn(read.value.timeZone, read.value.now)} />;
  }
  const params = await searchParams;
  const link = first(params.link);
  // [builder's call] An off or ended session wins over the address's note: it is what this browser just learned. An
  // `expired` session may only be this browser's 30 days, so it says nothing of the link; only `?link=expired`, where
  // the route saw the link itself idle, says the link stopped working. Costs if wrong: one string.
  const note = person.kind === 'off' ? COPY.PARTNER_ACCESS_OFF
    : person.kind === 'expired' ? COPY.PARTNER_SESSION_ENDED
    : link === 'expired' ? COPY.PARTNER_LINK_EXPIRED
    : link === 'invalid' ? COPY.PARTNER_LINK_INVALID
    : first(params.access) === 'off' ? COPY.PARTNER_ACCESS_OFF
    : first(params.signed) === 'out' ? COPY.PARTNER_SIGNED_OUT
    : null;
  return <SignedOut note={note} />;
}
