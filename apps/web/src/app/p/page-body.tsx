import { COPY } from '@partner-desk/copy';
import { currentPartnerPerson } from '@/server/runtime';
import { leavePartnerPage, requestPartnerLink } from './actions';
import { SignInForm } from './sign-in-form';

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * What /p shows, read inside a Suspense child (cookies and searchParams). A session shows the person's page (a
 * placeholder until Register a deal and Your registrations arrive); anything else shows the email form, with a plain
 * note on why. No note says whether a link ever existed beyond what the person already knows.
 */
export async function PartnerPageBody({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const person = await currentPartnerPerson();
  if (person.kind === 'active') {
    return (
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_PAGE_TITLE}</h1>
        <form action={leavePartnerPage} className="mt-6">
          <button type="submit" className="rounded text-sm text-ink-2 underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">{COPY.SIGN_OUT}</button>
        </form>
      </div>
    );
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
    : first(params.signed) === 'out' ? COPY.PARTNER_SIGNED_OUT
    : null;
  return (
    <div>
      {note && <p role="status" className="mb-6 rounded-lg border border-line bg-surface px-3 py-2 text-sm">{note}</p>}
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_SIGN_IN_TITLE}</h1>
      <p className="mt-2 text-ink-2">{COPY.PARTNER_SIGN_IN_TEXT}</p>
      <SignInForm onRequest={requestPartnerLink} />
    </div>
  );
}
