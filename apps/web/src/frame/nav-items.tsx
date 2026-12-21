'use client';

import { COPY } from '@partner-desk/copy';
import { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useSyncExternalStore, type ReactNode } from 'react';
import { answeredCount, subscribeAnswered, syncRead } from '@/proposals/waiting-store';
import { cn } from '@/ui/cn';
import { AppLink, usePreviewPathname } from '@/ui/preview';
import { isCurrent, NAV_PARTS, partOfPath, SHARED_GROUPS, type NavItem } from './nav-parts';
import { rememberPart, shownPart, subscribePart } from './part-store';
import { PartSwitch } from './part-switch';

export { isCurrent, NAV_PART_ORDER, NAV_PARTS, partOfPath, SHARED_GROUPS, type NavGroup, type NavItem, type NavPart } from './nav-parts';

const WEEK_HREF = '/this-week';

/**
 * One link of the sidebar, marked as the page you are on. Labels hide in a shrunk sidebar; the name stays. `badge`:
 * what shows at the link's end (This week's waiting proposals), read out as the link's description.
 */
export function NavLink({ item: { href, label, Icon }, onNavigate, badge }: { item: NavItem; onNavigate?: () => void; badge?: ReactNode }) {
  const appPathname = usePathname();
  const pathname = usePreviewPathname() ?? appPathname;
  const current = isCurrent(pathname, href);
  const badgeId = useId();
  return (
    <AppLink
      href={href}
      title={label}
      aria-label={label}
      aria-describedby={badge ? badgeId : undefined}
      aria-current={current ? 'page' : undefined}
      onClick={onNavigate}
      className={cn(
        'relative flex min-h-11 items-center gap-2.5 rounded-md px-3 text-sm outline-none transition-colors focus-visible:desk-focus md:min-h-8 md:text-[13.5px] group-data-[collapsed=true]:justify-center group-data-[collapsed=true]:px-0',
        current
          ? 'bg-brand-soft font-semibold text-ink before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r before:bg-brand-strong'
          : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
      )}
    >
      <Icon className={cn('size-4 shrink-0', current ? 'text-brand-strong' : 'text-ink-3')} aria-hidden />
      <span className="truncate group-data-[collapsed=true]:hidden">{label}</span>
      {badge && <span id={badgeId} className="ml-auto flex group-data-[collapsed=true]:absolute group-data-[collapsed=true]:top-0 group-data-[collapsed=true]:right-0.5">{badge}</span>}
      <PendingDot alone={!badge} />
    </AppLink>
  );
}

/**
 * How many answers wait for the person, proposals and registrations together (the layout reads them): a number beside This week, nothing at
 * 0. Answers given on this visit come off at once; a new count from the server starts again (`readAt`, the time of
 * the read), while the same read mounted again (the phone menu's panel) keeps them off.
 */
export function ProposalsWaiting({ count, readAt }: { count: number; readAt?: string }) {
  const answered = useSyncExternalStore(subscribeAnswered, answeredCount, () => 0);
  // The desktop column and the phone menu each show a copy; only a new read from the server starts again.
  useEffect(() => syncRead(readAt ?? `count:${count}`), [count, readAt]);
  const shown = Math.max(0, count - answered);
  if (shown === 0) return null;
  return (
    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-brand-strong px-1 text-[10.5px] leading-none font-semibold text-on-brand tabular-nums">
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{COPY.NAV_ANSWERS_WAITING(shown)}</span>
    </span>
  );
}

/**
 * A pulsing dot at the end of the link you clicked, until its page starts to show. Always there, so nothing moves.
 * `alone`: no badge before it, so it takes the end of the link itself.
 */
function PendingDot({ alone }: { alone: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <span aria-hidden className={cn(
      'h-1.5 w-1.5 shrink-0 rounded-full bg-brand group-data-[collapsed=true]:hidden', alone && 'ml-auto',
      pending ? 'link-pending' : 'opacity-0',
    )} />
  );
}

/**
 * The sidebar's links: the switch between the app's two parts, the part's own pages, then the guides, Company facts
 * and Settings in both (owner, 2026-11-26). The part follows the page; a page in both keeps the part shown last
 * (part-store.ts). Inside a parent with `group` and `data-collapsed=true` the labels hide and the icons stay; the label
 * stays as the link's name and tooltip. `proposalsWaiting`: the count (`ProposalsWaiting`, read by the layout inside
 * Suspense), beside This week while Operations shows, else on the switch's Operations, so it is never hidden.
 */
export function NavLinks({ onNavigate, proposalsWaiting }: { onNavigate?: () => void; proposalsWaiting?: ReactNode }) {
  const appPathname = usePathname();
  const preview = usePreviewPathname();
  const pathname = preview ?? appPathname;
  // The server knows no part shown before: the page's own, else Operations, as a fresh load in the browser starts.
  const shown = useSyncExternalStore(subscribePart, () => shownPart(pathname), () => partOfPath(pathname) ?? 'operations');
  // A preview is a picture of its own page: what this tab showed last never changes it.
  const part = preview === null ? shown : (partOfPath(preview) ?? 'operations');
  useEffect(() => {
    if (preview !== null) return;
    const own = partOfPath(pathname);
    if (own) rememberPart(own);
  }, [pathname, preview]);
  const groups = [{ items: NAV_PARTS[part].items }, ...SHARED_GROUPS];
  return (
    <nav aria-label={COPY.NAV_LABEL} className="flex flex-1 flex-col gap-2.5">
      <PartSwitch part={part} onNavigate={onNavigate} proposalsWaiting={part === 'strategy' ? proposalsWaiting : undefined} />
      {groups.map((group, index) => (
        // The last group (Settings) sits at the bottom of the sidebar.
        <div key={group.label ?? index} className={cn('flex flex-col gap-0.5', index === groups.length - 1 && 'mt-auto border-t border-line pt-2.5')}>
          {group.label && (
            <p className="px-3 pt-2 pb-0.5 text-[10.5px] font-semibold tracking-wider text-ink-3 uppercase group-data-[collapsed=true]:hidden">{group.label}</p>
          )}
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} onNavigate={onNavigate} badge={item.href === WEEK_HREF ? proposalsWaiting : undefined} />
          ))}
        </div>
      ))}
    </nav>
  );
}
