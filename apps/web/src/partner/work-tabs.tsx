'use client';

import { COPY } from '@partner-desk/copy';
import { Tabs } from 'radix-ui';
import type { ReactNode } from 'react';
import { PARTNER_TAB_LABELS, type PartnerTab } from './partner-model';

/**
 * The work of the open partner type in tabs, under its header. Only the open tab's panel is mounted. `waiting`: the 4C
 * proposals waiting for this type, shown as a small count on Recruitment and read with its name.
 * [builder's call] The row copies the market page's tab triggers. Costs if wrong: a restyle.
 */
export function WorkTabs({ tabs, value, onValueChange, waiting, children }: {
  tabs: PartnerTab[];
  value: PartnerTab;
  onValueChange: (tab: PartnerTab) => void;
  waiting: number;
  children: Record<PartnerTab, ReactNode>;
}) {
  return (
    <Tabs.Root value={value} onValueChange={(next) => onValueChange(next as PartnerTab)} className="grid gap-4">
      <Tabs.List aria-label={COPY.PARTNER_PARTS} className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((key) => (
          <Tabs.Trigger key={key} value={key}
            className="-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-ink-3 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand data-[state=active]:border-brand data-[state=active]:text-ink">
            {PARTNER_TAB_LABELS[key]}
            {key === 'recruitment' && waiting > 0 && (
              <>
                <span aria-hidden className="ml-1.5 rounded-full bg-brand/15 px-1.5 text-xs text-ink-2">{waiting}</span>
                <span className="sr-only">, {COPY.PARTNER_TAB_WAITING(waiting)}</span>
              </>
            )}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((key) => (
        <Tabs.Content key={key} value={key} className="grid gap-4 outline-none">
          {key === value ? children[key] : null}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
