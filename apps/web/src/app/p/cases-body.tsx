// Business cases in the one view (`/p/cases`, `/p/cases/{caseId}`, and `/p` in place for a person whose one kind it is):
// the cases shared with the person's company, and one case opened by its id. Read only: no field, no action that writes,
// no event. Everything shown is what `listSharedCases` and `readSharedCase` answered for the session's person; a case
// shows through the `/s` link's own `OnePageCase`, fed by the very object that link shows, and its token or address is
// never read or shown. `forbidden` ends the session; anything else that fails says it can't be shown and keeps it.
import { listSharedCases, readSharedCase } from '@partner-desk/commands';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { DownloadPdfButton } from '@/cases/download-pdf-button';
import { OnePageCase } from '@/cases/one-page-case';
import { casePath, VIEW_PATHS } from '@/server/partner-session';
import { shareDeps } from '@/server/runtime';
import { dayIn } from '@/ui/dates';
import { ByType, typesOf } from './by-type';
import { BackLink, endIfForbidden, guarded, ViewNote, type ViewRead } from './view';

type Ready = Extract<ViewRead, { kind: 'ready' }>;

/**
 * `/p/cases`: "Business cases shared with you", one row per case, "Reseller, shared 12 Nov 2026" (the day its current link
 * was made, in the owner's time zone), each opening the case at `/p/cases/{caseId}`; by partner type when the rows span
 * two. Keyed by the list's own time, so a fresh read replaces what a page kept alive holds. [builder's call] One case
 * still shows as a list of one row, unlike the plan: the row says when it was shared, which the one-pager does not, and
 * the person opens it from there. Costs if wrong: one case in place, as the plan's.
 */
export async function CasesBody({ read }: { read: Ready }): Promise<ReactNode> {
  const { person, view } = read;
  const out = await guarded(() => listSharedCases(person.deps, person.actor, {}));
  await endIfForbidden(read, out);
  if (!out.ok) return <ViewNote title={COPY.PARTNER_CASES_TITLE} text={COPY.PARTNER_VIEW_UNAVAILABLE} />;
  const { cases, timeZone, now } = out.value;
  return (
    <div key={now}>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_CASES_TITLE}</h1>
      <div className="mt-4">
        <ByType rows={cases} types={typesOf(view.partnerTypes, cases)} group="shared-cases" empty={COPY.PARTNER_CASES_EMPTY} level={2}
          item={(row) => (
            <li key={row.caseId} className="relative px-3 py-2 hover:bg-surface-2">
              <Link href={casePath(row.caseId)}
                className="w-fit rounded text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">
                {COPY.PARTNER_CASE_ROW(PARTNER_TYPE_LABELS[row.partnerType], dayIn(row.sharedAt, timeZone))}
              </Link>
            </li>
          )} />
      </div>
    </div>
  );
}

/**
 * `/p/cases/{caseId}`: the case as its `/s` link shows it (`readSharedCase` runs the same function as that link), with
 * Download PDF, and the way back to the list. A case not (or no longer) shared with the person, of another partner or
 * company, or an id that isn't one: the same "no longer shared" note, which tells nothing about whether it exists
 * [builder's call]: a malformed id reads as a case no longer shared, never an error page. Costs if wrong: one case.
 */
export async function CaseOfId({ read, caseId }: { read: Ready; caseId: string }): Promise<ReactNode> {
  const { person } = read;
  const out = await guarded(() => readSharedCase(person.deps, person.actor, { caseId }, shareDeps()));
  await endIfForbidden(read, out);
  const back = <BackLink href={VIEW_PATHS.cases}>{COPY.PARTNER_BACK_CASES}</BackLink>;
  if (!out.ok) {
    const gone = out.error === 'not_found' || out.error === 'invalid';
    return <>{back}<ViewNote title={PARTNER_VIEW_LABELS.cases} text={gone ? COPY.PARTNER_CASE_GONE : COPY.PARTNER_VIEW_UNAVAILABLE} /></>;
  }
  return (
    <>
      {back}
      <OnePageCase view={out.value} />
      <div className="mx-auto mt-3.5 flex max-w-[840px] justify-end print:hidden">
        <DownloadPdfButton />
      </div>
    </>
  );
}
