import { COPY } from '@partner-desk/copy';
import { currentPartnerPerson } from '@/server/runtime';
import { requestPartnerLink } from './actions';
import { KIND_BODIES } from './kinds';
import { ViewMenu } from './menu';
import { SignInForm } from './sign-in-form';
import { viewFor, ViewFrame, ViewUnavailable } from './view';

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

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

/**
 * What /p shows, read inside a Suspense child (cookies and searchParams). Signed in, it is the person's menu from
 * `readPartnerView`: nothing ticked, it says nothing is shared and reads nothing more (part 1's decision 5: the person
 * stays signed in); one kind with a page, that page in place; two or more, the menu. `forbidden` ends the session and
 * shows the email form with the note; a menu that can't be read says so and keeps the session. Signed out, the email
 * form, with a plain note on why. No note says whether a link ever existed beyond what the person already knows.
 * [builder's call] (decision 6) One kind shows its page in place, so the address the emails open stays /p. Costs if
 * wrong: one redirect.
 */
export async function PartnerPageBody({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const person = await currentPartnerPerson();
  if (person.kind === 'active') {
    const read = await viewFor(person);
    if (read.kind === 'forbidden') return <SignedOut note={COPY.PARTNER_ACCESS_OFF} />;
    if (read.kind === 'unavailable') return <ViewUnavailable />;
    const { view, companyName } = read;
    if (view.kinds.length === 0) {
      return (
        <ViewFrame view={view} companyName={companyName} current={null}>
          <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_PAGE_TITLE}</h1>
          <p className="mt-2 text-ink-2">{COPY.PARTNER_NOTHING_SHARED}</p>
        </ViewFrame>
      );
    }
    const only = view.kinds.length === 1 ? view.kinds[0]! : null;
    const Body = only ? KIND_BODIES[only] : undefined;
    if (only && Body) return <ViewFrame view={view} companyName={companyName} current={only}>{await Body({ read })}</ViewFrame>;
    return <ViewFrame view={view} companyName={companyName} current={null}><ViewMenu view={view} companyName={companyName} /></ViewFrame>;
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
    : first(params.session) === 'ended' ? COPY.PARTNER_SESSION_ENDED
    : first(params.signed) === 'out' ? COPY.PARTNER_SIGNED_OUT
    : null;
  return <SignedOut note={note} />;
}
