'use client';

import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useCallback, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { cn } from '@/ui/cn';
import { usePreviewPathname } from '@/ui/preview';
import { NAV_PART_ORDER, NAV_PARTS, type NavPart } from './nav-parts';
import { rememberPart } from './part-store';

/**
 * Whether an element shows any text, watched: the count streams in after the page and drops to nothing once every
 * answer is given, so whether it shows is only known from what it put on the page.
 */
function useShowsText(element: HTMLElement | null): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    if (element === null) return () => {};
    const watch = new MutationObserver(onChange);
    watch.observe(element, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [element]);
  return useSyncExternalStore(subscribe, () => (element?.textContent ?? '') !== '', () => false);
}

/**
 * The switch at the top of the sidebar (owner, 2026-11-26): a group of two buttons, the part shown pressed, in the look
 * of the Partners page's List and Board switch. A click on the other part opens its first page (This week or the
 * Overview), so the list never leaves out the page you are on `[builder's call]` (costs: a second click if the switch
 * should only swap the list); a click on the part shown does nothing. In a preview (the landing page's picture) both
 * buttons are inert. Shrunk to icons, the buttons stack, icon only, each keeping its name as its label and tooltip.
 * The words show alone in a wide sidebar, as the design draws it `[builder's call]` (costs: the icons there too).
 * `proposalsWaiting`: the count to show on Operations (NavLinks gives it while Strategy shows).
 */
export function PartSwitch({ part, onNavigate, proposalsWaiting }: { part: NavPart; onNavigate?: () => void; proposalsWaiting?: ReactNode }) {
  const router = useRouter();
  const inert = usePreviewPathname() !== null;
  const badgeId = useId();
  // The count's place is hidden while it is empty (`empty:hidden`), so the word stays centered, and only a count that
  // shows describes the button: an empty or hidden element is never referenced.
  const [badgePlace, setBadgePlace] = useState<HTMLSpanElement | null>(null);
  const badgeShows = useShowsText(badgePlace);
  const choose = (next: NavPart) => {
    if (next === part) return;
    rememberPart(next);
    onNavigate?.();
    router.push(NAV_PARTS[next].home);
  };
  return (
    <div role="group" aria-label={COPY.NAV_PART_LABEL} className="flex gap-0.5 rounded-lg border border-navigation-line bg-navigation-hover p-0.5 group-data-[collapsed=true]:flex-col">
      {NAV_PART_ORDER.map((value) => {
        const { label, Icon } = NAV_PARTS[value];
        const badge = value === 'operations' ? proposalsWaiting : undefined;
        return (
          <button
            key={value}
            type="button"
            title={label}
            aria-label={label}
            aria-describedby={badge && badgeShows ? badgeId : undefined}
            aria-pressed={value === part}
            disabled={inert}
            onClick={() => choose(value)}
            className={cn(
              'relative flex min-h-10 flex-auto items-center justify-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-ink-2 outline-none md:min-h-7',
              'focus-visible:z-10 focus-visible:desk-focus aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:shadow-xs',
              'group-data-[collapsed=true]:px-0',
              !inert && 'hover:text-ink',
            )}
          >
            <Icon className="hidden size-4 shrink-0 group-data-[collapsed=true]:block" aria-hidden />
            <span className="whitespace-nowrap group-data-[collapsed=true]:hidden">{label}</span>
            {badge && (
              <span id={badgeId} ref={setBadgePlace}
                className="flex empty:hidden group-data-[collapsed=true]:absolute group-data-[collapsed=true]:-top-1 group-data-[collapsed=true]:right-0">
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
