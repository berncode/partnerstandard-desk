'use client';

import { COPY } from '@partner-desk/copy';
import { Tabs } from 'radix-ui';
import { Activity, useState, type ReactNode } from 'react';
import { PARTNER_TAB_LABELS, type PartnerTab } from './partner-model';

/**
 * The work of the open partner type in tabs, under its header. A tab's part is mounted the first time the tab opens, so it
 * is read only then; after that its panel stays, hidden with `<Activity>`, while another tab is open, so a call being
 * written or a deal being added is still there when its tab opens again. Switching the partner type starts these tabs
 * afresh. `waiting`: the 4C proposals waiting for this type, shown as a small count on Recruitment and read with its name.
 * [builder's call] The row copies the market page's tab triggers. A hidden panel keeps its state in memory and its effects
 * paused; they run again when it shows, so a part reads again then, as it did when it mounted again. Costs if wrong: a
 * restyle; the memory of up to six panels.
 */
export function WorkTabs({ tabs, value, onValueChange, waiting, children }: {
  tabs: PartnerTab[];
  value: PartnerTab;
  onValueChange: (tab: PartnerTab) => void;
  waiting: number;
  children: Record<PartnerTab, ReactNode>;
}) {
  // The tabs opened so far in this partner type.
  const [opened, setOpened] = useState<readonly PartnerTab[]>([value]);
  if (!opened.includes(value)) setOpened([...opened, value]);
  return (
    <Tabs.Root value={value} onValueChange={(next) => onValueChange(next as PartnerTab)} className="grid gap-4">
      <Tabs.List aria-label={COPY.PARTNER_PARTS} className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((key) => (
          <Tabs.Trigger key={key} value={key}
            className="-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-ink-3 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand data-[state=active]:border-brand data-[state=active]:text-ink">
            {PARTNER_TAB_LABELS[key]}
            {/* The look of the sidebar's count (ProposalsWaiting): the number for the eye, the words for screen readers. */}
            {key === 'recruitment' && waiting > 0 && (
              <span className="ml-1.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand px-1 text-[11px] leading-none font-semibold text-white tabular-nums">
                <span aria-hidden>{waiting}</span>
                <span className="sr-only">{COPY.PARTNER_TAB_WAITING(waiting)}</span>
              </span>
            )}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {/* Every panel is in the page, hidden but the open one; only a tab opened once holds its part. */}
      {tabs.map((key) => (
        <Tabs.Content key={key} value={key} forceMount hidden={key !== value} className="grid gap-4 outline-none focus-visible:ring-2 focus-visible:ring-brand">
          {(key === value || opened.includes(key)) && <Activity mode={key === value ? 'visible' : 'hidden'}>{children[key]}</Activity>}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
