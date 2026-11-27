// Deals in the one view (`/p/deals`, and `/p` in place for a person whose one kind it is): Register deals, See all
// shared deals, or both on one page. It reads only what the link row's ticks open now, each through its command, for the
// session's person. `forbidden` from either read ends the session; anything else that fails says it can't be shown and
// keeps the session.
import { readMyRegistrations, readSharedDeals, type CommandResult, type SharedDeals } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { redirect } from 'next/navigation';
import { PARTNER_PATH } from '@/server/partner-session';
import { todayIn } from '@/ui/dates';
import { RegisterPage } from './register-page';
import { SharedDealsList } from './shared-deals';
import { endSession, guarded, type ViewRead } from './view';

function Note({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p role="alert" className="mt-2 text-ink-2">{text}</p>
    </div>
  );
}

/**
 * The company's list where `RegisterPage` doesn't hold it (one of the two reads failed): under its heading, or, when it
 * can't be read, the plain note in its place.
 */
function SharedSection({ all, companyName }: { all: CommandResult<SharedDeals>; companyName: string }) {
  return (
    <section aria-labelledby="shared-deals-title" className="mt-8">
      <h2 id="shared-deals-title" className="text-base font-semibold">{COPY.DEALS_AREA_TITLE}</h2>
      {all.ok
        ? <SharedDealsList key={all.value.now} shared={all.value} companyName={companyName} />
        : <p role="alert" className="mt-2 text-sm text-ink-2">{COPY.PARTNER_VIEW_UNAVAILABLE}</p>}
    </section>
  );
}

/**
 * With both ticks `RegisterPage` renders the form and, below it, the company's list: it is that list's one owner, and
 * this body never renders `SharedDealsList` beside it. Each client part is keyed by its reads' own clock, so a fresh read
 * replaces what the page kept. [builder's call] One read that fails takes only its own part: the other still shows, and
 * the failed part's place says it can't be shown (part 1's words for the register part). Costs if wrong: one note.
 */
export async function DealsBody({ read }: { read: Extract<ViewRead, { kind: 'ready' }> }) {
  const { person, view, companyName } = read;
  const register = view.access.includes('registerDeals');
  const shared = view.access.includes('sharedDeals');
  const [mine, all] = await Promise.all([
    register ? guarded(() => readMyRegistrations(person.deps, person.actor, {})) : null,
    shared ? guarded(() => readSharedDeals(person.deps, person.actor, {})) : null,
  ]);
  if ((mine && !mine.ok && mine.error === 'forbidden') || (all && !all.ok && all.error === 'forbidden')) {
    await endSession(person);
    redirect(`${PARTNER_PATH}?access=off`);
  }
  if (mine?.ok) {
    const page = mine.value;
    const today = todayIn(page.timeZone, page.now);
    if (all?.ok) {
      return <RegisterPage key={`${page.now}|${all.value.now}`} page={page} companyName={companyName} today={today} shared={all.value} />;
    }
    return (
      <>
        <RegisterPage key={page.now} page={page} companyName={companyName} today={today} />
        {all && <SharedSection all={all} companyName={companyName} />}
      </>
    );
  }
  if (mine) {
    // Never the owner's storage words: the file can't be used, and the person can only wait or tell their contact.
    return (
      <>
        <Note title={COPY.REGISTER_TITLE(companyName)} text={COPY.REGISTER_UNAVAILABLE} />
        {all && <SharedSection all={all} companyName={companyName} />}
      </>
    );
  }
  if (!all || !all.ok) return <Note title={COPY.DEALS_AREA_TITLE} text={COPY.PARTNER_VIEW_UNAVAILABLE} />;
  return (
    <div key={all.value.now}>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.DEALS_AREA_TITLE}</h1>
      <div className="mt-4"><SharedDealsList shared={all.value} companyName={companyName} /></div>
    </div>
  );
}
