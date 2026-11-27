// The one view's menu (decision 7): only the kinds the person may open, in VIEW_KINDS order, each at its own address.
// The row of links sits in the frame of every kind's page; the landing at /p lists the same kinds with a line each,
// in place of the row.
import type { PartnerView } from '@partner-desk/commands';
import type { ViewKind } from '@partner-desk/core';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import Link from 'next/link';
import { VIEW_PATHS } from '@/server/partner-session';
import { cn } from '@/ui/cn';

/** The menu row: one link per kind, the current one marked for assistive technology. Scrolls sideways on a phone. */
export function ViewNav({ kinds, current }: { kinds: readonly ViewKind[]; current: ViewKind | null }) {
  return (
    <nav aria-label={COPY.PARTNER_PAGE_TITLE} className="mt-3 flex gap-1 overflow-x-auto border-b border-line print:hidden">
      {kinds.map((kind) => (
        <Link key={kind} href={VIEW_PATHS[kind]} aria-current={kind === current ? 'page' : undefined}
          className={cn(
            '-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-ink-3 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand',
            kind === current && 'border-brand text-ink',
          )}>
          {PARTNER_VIEW_LABELS[kind]}
        </Link>
      ))}
    </nav>
  );
}

/** What the Deals row says: what the person can do there follows their ticks. */
function dealsLine(view: PartnerView): string {
  const register = view.access.includes('registerDeals');
  const shared = view.access.includes('sharedDeals');
  return register && shared ? COPY.PARTNER_VIEW_LINES.both : shared ? COPY.PARTNER_VIEW_LINES.shared : COPY.PARTNER_VIEW_LINES.register;
}

const LINES: Record<Exclude<ViewKind, 'deals'>, string> = {
  plan: COPY.PARTNER_VIEW_LINES.plan, cases: COPY.PARTNER_VIEW_LINES.cases, reviews: COPY.PARTNER_VIEW_LINES.reviews,
};

/** The landing at /p for two or more kinds: "What Contoso shares with you", then one row per kind with its line. */
export function ViewMenu({ view, companyName }: { view: PartnerView; companyName: string }) {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_VIEW_TITLE(companyName)}</h1>
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-surface">
        {view.kinds.map((kind) => (
          // The link stretches over its row, so the whole row opens it; its name stays the kind's label alone, and the
          // line under it is its description, heard with it.
          <li key={kind} className="relative grid gap-0.5 px-3 py-2 hover:bg-surface-2">
            <Link href={VIEW_PATHS[kind]} aria-describedby={`view-line-${kind}`}
              className="w-fit rounded text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">
              {PARTNER_VIEW_LABELS[kind]}
            </Link>
            <p id={`view-line-${kind}`} className="text-xs text-ink-3">{kind === 'deals' ? dealsLine(view) : LINES[kind]}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
