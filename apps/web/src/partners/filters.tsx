'use client';

// The view tabs follow the Recruitment app's tabs.
import {
  PARTNER_CATEGORIES,
  PARTNER_CATEGORY_INFO,
  PARTNER_TYPE_LABELS,
  partnerTypesIn,
  VIEWS,
  VIEW_LABELS,
  type PartnerType,
  type View,
} from '@partner-desk/method';
import {
  COPY,
} from '@partner-desk/copy';
import { Tabs } from 'radix-ui';
import { mapHealthLabel } from '@/maps/badges';
import { cn } from '@/ui/cn';
import { LayoutSwitch } from '@/ui/board';
import { controlClass } from '@/ui/control';
import type { ProgramOption } from '@/programs/title';
import {
  HEALTH_CHOICES, hasBoard, NO_PROGRAM, STAGE_CHOICES, type HealthChoice, type MarketOption, type PartnerQuery,
} from './partners-model';

/** Every partner type, grouped by its category, as the options of a select. */
export function PartnerTypeOptions() {
  return (
    <>
      {PARTNER_CATEGORIES.map((category) => (
        <optgroup key={category} label={PARTNER_CATEGORY_INFO[category].shortName}>
          {partnerTypesIn(category).map((type) => <option key={type} value={type}>{PARTNER_TYPE_LABELS[type]}</option>)}
        </optgroup>
      ))}
      <option value="other">{PARTNER_TYPE_LABELS.other}</option>
    </>
  );
}

/** Potential, Active and Closed, each with how many partners it holds. The panel is the list under them. */
export function ViewTabs({ view, counts, onChange, toolbar, children }: {
  view: View; counts: Record<View, number>; onChange: (view: View) => void; toolbar?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <Tabs.Root value={view} onValueChange={(value) => onChange(value as View)}>
      <div className="-mx-4 flex flex-col border-b border-line bg-canvas sm:-mx-7 xl:min-h-10 xl:flex-row xl:items-center xl:justify-between xl:gap-x-4 xl:px-7 print:mx-0 print:px-0">
        <Tabs.List aria-label={COPY.PARTNER_VIEWS} className="flex max-w-full items-center gap-4 overflow-x-auto border-b border-line px-4 sm:px-7 xl:border-b-0 xl:px-0 print:px-0">
          {VIEWS.map((v) => (
            <Tabs.Trigger
              key={v}
              value={v}
              className="group inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium whitespace-nowrap text-ink-3 outline-none transition-colors hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-strong data-[state=active]:border-brand-strong data-[state=active]:font-semibold data-[state=active]:text-ink"
            >
              {VIEW_LABELS[v]}{' '}
              <span className="inline-flex h-[17px] min-w-[18px] items-center justify-center rounded bg-surface-2 px-1.5 text-[11px] font-semibold tabular-nums text-ink-3 group-data-[state=active]:bg-brand-soft group-data-[state=active]:text-brand-strong">{counts[v]}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {toolbar && <div className="flex max-w-full flex-wrap items-center gap-1.5 px-4 py-1.5 sm:px-7 xl:px-0 print:px-0">{toolbar}</div>}
      </div>
      <Tabs.Content value={view} className="outline-none focus-visible:desk-focus">{children}</Tabs.Content>
    </Tabs.Root>
  );
}

function filterSelect(value: string | null) {
  return cn(controlClass, 'h-9 max-w-full px-2 text-xs text-ink-2 first:col-span-full md:h-7 md:w-auto',
    value !== null && 'border-brand-border bg-brand-soft font-semibold text-brand-strong');
}

const FILTER_BUTTON = 'col-span-full min-h-9 rounded-md border border-line-strong bg-surface px-2 text-xs font-medium text-ink-2 outline-none hover:bg-surface-2 hover:text-ink focus-visible:desk-focus aria-pressed:border-brand-border aria-pressed:bg-brand-soft aria-pressed:text-brand-strong md:min-h-7';

/**
 * Partner type, market, program (once the company has one), stage (the stage choices are the view's own) and MAP
 * health (once a partner type has a MAP, with the order by it), the filter for no activity for 90 days (Active only),
 * and the list and board switch.
 */
export function FilterBar({ query, markets, programs = [], programsListed = true, mapHealth = false, onChange }: {
  query: PartnerQuery; markets: readonly MarketOption[]; programs?: readonly ProgramOption[];
  /** False when the list of programs couldn't be read: an id in the address is then unknown, not deleted. */
  programsListed?: boolean;
  /** Shows the MAP health filter and the order by it (spec 5.7). */
  mapHealth?: boolean;
  onChange: (patch: Partial<PartnerQuery>) => void;
}) {
  const known = markets.some((m) => m.marketId === query.market);
  const knownProgram = query.program === NO_PROGRAM || programs.some((p) => p.programId === query.program);
  return (
    <div role="group" aria-label={COPY.PARTNER_FILTERS} className="grid w-full min-w-0 grid-cols-2 items-center gap-1.5 md:flex md:w-auto md:flex-wrap [&>div]:col-span-full">
      <select aria-label={COPY.FILTER_PARTNER_TYPE} value={query.type ?? ''} className={filterSelect(query.type)}
        onChange={(e) => onChange({ type: (e.target.value || null) as PartnerType | null })}>
        <option value="">{COPY.ALL_PARTNER_TYPES}</option>
        <PartnerTypeOptions />
      </select>
      <select aria-label={COPY.FILTER_MARKET} value={query.market ?? ''} className={filterSelect(query.market)}
        onChange={(e) => onChange({ market: e.target.value || null })}>
        <option value="">{COPY.ALL_MARKETS}</option>
        {markets.map((m) => <option key={m.marketId} value={m.marketId}>{m.displayName}</option>)}
        {query.market && !known && <option value={query.market}>{query.market}</option>}
      </select>
      {(programs.length > 0 || query.program !== null) && (
        <select aria-label={COPY.FILTER_PROGRAM} value={query.program ?? ''} className={filterSelect(query.program)}
          onChange={(e) => onChange({ program: e.target.value || null })}>
          <option value="">{COPY.ALL_PROGRAMS}</option>
          {programs.map((p) => <option key={p.programId} value={p.programId}>{p.title}</option>)}
          <option value={NO_PROGRAM}>{COPY.NO_PROGRAM}</option>
          {query.program && !knownProgram && <option value={query.program}>{programsListed ? COPY.PROGRAM_GONE : query.program}</option>}
        </select>
      )}
      <select aria-label={COPY.FILTER_STAGE} value={query.stage ?? ''} className={filterSelect(query.stage)}
        onChange={(e) => onChange({ stage: e.target.value || null })}>
        <option value="">{COPY.ALL_STAGES}</option>
        {STAGE_CHOICES[query.view].map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
      {mapHealth && (
        <>
          <select aria-label={COPY.FILTER_MAP_HEALTH} value={query.health ?? ''} className={filterSelect(query.health)}
            onChange={(e) => onChange({ health: (e.target.value || null) as HealthChoice | null })}>
            <option value="">{COPY.ALL_MAP_HEALTH}</option>
            {HEALTH_CHOICES.map((h) => <option key={h} value={h}>{h === 'none' ? COPY.NO_MAP : mapHealthLabel(h)}</option>)}
          </select>
          {query.layout === 'list' && (
            <button type="button" aria-pressed={query.sort === 'health'} onClick={() => onChange({ sort: query.sort === 'health' ? 'recent' : 'health' })}
              className={FILTER_BUTTON}>
              {COPY.SORT_BY_MAP_HEALTH}
            </button>
          )}
        </>
      )}
      {query.view === 'active' && (
        // [builder's call] One choice, so a button that is pressed while it is on (as the order by MAP health is), not a select
        // with an "all" option that would need words of its own. Costs if wrong: a select and one more line of copy.
        <button type="button" aria-pressed={query.activity === 'none'} onClick={() => onChange({ activity: query.activity === 'none' ? null : 'none' })}
          className={FILTER_BUTTON}>
          {COPY.FILTER_NO_ACTIVITY}
        </button>
      )}
      {hasBoard(query.view) && <LayoutSwitch layout={query.layout} onChange={(layout) => onChange({ layout })} />}
    </div>
  );
}
