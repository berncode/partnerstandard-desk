'use client';

import { COPY } from '@partner-desk/copy';
import { Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/ui/button';
import { AppLink } from '@/ui/preview';
import { shownBrand } from '@/ui/brand';
import { BADGE_COMMUNITY, BADGE_PARTNERSTANDARD, CommunityLogo, CommunitySquare, Logo } from '@/ui/logo';
import { Breadcrumbs } from './breadcrumbs';
import { NavLinks } from './nav-items';
import { FindButton, PageFinder, usePageFinder } from './page-finder';

export interface SidebarSlots {
  /** The company's name (read from the session, so the caller wraps it in Suspense). */
  company: ReactNode;
  /** The account menu, at the foot. */
  account: ReactNode;
  /**
   * How many proposals wait (`ProposalsWaiting`, read from the session, so wrapped in Suspense): beside This week, or on
   * the switch's Operations while Strategy shows.
   */
  proposalsWaiting?: ReactNode;
}

/**
 * The logo and the "Desk" badge read as the name; collapsed, only the "P" shows. The link always carries the full name.
 * The Community Edition shows its own mark, badge and square instead (brand.ts).
 */
function Brand({ onNavigate }: { onNavigate?: () => void }) {
  const ours = shownBrand() === 'partnerstandard';
  return (
    <AppLink href="/" aria-label={ours ? COPY.APP_NAME : COPY.COMMUNITY_APP_NAME} onClick={onNavigate} className="flex w-fit min-w-0 items-center gap-1.5 rounded-md outline-none focus-visible:desk-focus">
      {ours ? (
        <>
          <span className="group-data-[collapsed=true]:hidden"><Logo className="h-5 w-auto" /></span>
          <span className={`text-[10.5px] leading-tight group-data-[collapsed=true]:hidden ${BADGE_PARTNERSTANDARD}`}>{COPY.APP_BADGE}</span>
          <span aria-hidden className="hidden size-7 items-center justify-center rounded-md border border-brand-border bg-brand-soft text-xs font-bold text-brand-strong group-data-[collapsed=true]:flex">P</span>
        </>
      ) : (
        <>
          <span aria-hidden className="group-data-[collapsed=true]:hidden"><CommunityLogo /></span>
          <span className={`text-[10.5px] leading-tight group-data-[collapsed=true]:hidden ${BADGE_COMMUNITY}`}>{COPY.COMMUNITY_BADGE}</span>
          <span className="hidden group-data-[collapsed=true]:flex"><CommunitySquare className="size-7 rounded-md text-xs" /></span>
        </>
      )}
    </AppLink>
  );
}

/**
 * Brand, company, links and account: the same in the desktop column and in the phone panel. The links start with the
 * switch between Operations and Strategy, under the company's name (NavLinks).
 */
function SidebarBody({ company, account, proposalsWaiting, onNavigate, onFind, toggle }: SidebarSlots & {
  onNavigate?: () => void; onFind?: (trigger: HTMLButtonElement) => void; toggle: ReactNode;
}) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-3 group-data-[collapsed=true]:flex-col group-data-[collapsed=true]:px-0">
        <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] group-data-[collapsed=true]:block group-data-[collapsed=true]:flex-none">
          <div className="contents group-data-[collapsed=true]:hidden">{company}</div>
          <Brand onNavigate={onNavigate} />
        </div>
        {toggle}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-1 pb-2 group-data-[collapsed=true]:px-1.5">
        <FindButton onOpen={onFind} />
        <NavLinks onNavigate={onNavigate} proposalsWaiting={proposalsWaiting} />
      </div>
      <div className="mx-3 shrink-0 border-t border-navigation-line py-2 empty:hidden group-data-[collapsed=true]:mx-1.5">{account}</div>
    </>
  );
}

/**
 * The same column as a still picture of the app (the landing page's sample): as tall as its box, not sticky, no shrink
 * button, no phone panel; hidden on a phone, as the app's column is, and from screen readers. Put it inside a
 * `PreviewProvider`.
 */
export function SidebarPreview({ company, account, proposalsWaiting }: SidebarSlots) {
  return (
    // A picture of the menu, not a menu: hidden from screen readers, so the page has no landmark that leads nowhere.
    <aside aria-hidden className="hidden w-64 shrink-0 flex-col bg-navigation md:flex">
      <SidebarBody company={company} account={account} proposalsWaiting={proposalsWaiting} toggle={null} />
    </aside>
  );
}

/**
 * The Recruitment app's look (logo with a badge, tokens, ghost buttons) as a left column. It shrinks to icons on a desktop;
 * on a phone a top bar button slides the same column in.
 */
export function Sidebar({ company, account, proposalsWaiting }: SidebarSlots) {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const finder = usePageFinder(pathname);
  // The panel is open for the page it was opened on, so any change of page (a link, the back button) closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  if (openOn !== null && openOn !== pathname) setOpenOn(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);
  // Tabs can change just the query string. Back and Forward should reveal the chosen view.
  const closeFinder = finder.close;
  useEffect(() => {
    const dismiss = () => { closeFinder(); setOpenOn(null); };
    window.addEventListener('popstate', dismiss);
    return () => window.removeEventListener('popstate', dismiss);
  }, [closeFinder]);

  // Widening the window past the phone layout hides the panel, but Radix would keep its focus trap and scroll lock.
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 768px)');
    const close = (event: { matches: boolean }) => { if (event.matches) setOpenOn(null); };
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);

  return (
    <>
      <aside
        data-collapsed={collapsed}
        className={`group sticky top-0 hidden h-dvh shrink-0 flex-col bg-navigation md:flex print:hidden ${collapsed ? 'w-14' : 'w-64'}`}
      >
        <SidebarBody
          company={company}
          account={account}
          proposalsWaiting={proposalsWaiting}
          onFind={finder.open}
          toggle={(
            <Button
              variant="ghost"
              size="icon"
              aria-label={collapsed ? COPY.NAV_EXPAND : COPY.NAV_SHRINK}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4 text-ink-3" aria-hidden /> : <PanelLeftClose className="h-4 w-4 text-ink-3" aria-hidden />}
            </Button>
          )}
        />
      </aside>

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <header className="sticky top-0 z-30 flex h-11 items-center gap-2 border-b border-navigation-line bg-navigation/95 px-3 backdrop-blur md:hidden print:hidden">
          <Dialog.Trigger asChild>
            <Button variant="ghost" size="icon" className="size-9" aria-label={COPY.NAV_OPEN}><MenuIcon size={16} aria-hidden /></Button>
          </Dialog.Trigger>
          <Breadcrumbs />
        </header>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40 md:hidden" />
          <Dialog.Content data-desk-menu="" className="slide-in-left fixed inset-y-0 left-0 z-50 flex w-72 max-w-[90vw] flex-col border-r border-navigation-line bg-navigation text-ink shadow-xl outline-none md:hidden">
            <Dialog.Title className="sr-only">{COPY.NAV_LABEL}</Dialog.Title>
            <Dialog.Description className="sr-only">{COPY.NAV_LABEL}</Dialog.Description>
            <SidebarBody
              company={company}
              account={account}
              proposalsWaiting={proposalsWaiting}
              onNavigate={() => setOpen(false)}
              onFind={finder.open}
              toggle={(
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" className="size-9" aria-label={COPY.NAV_CLOSE}><X size={16} aria-hidden /></Button>
                </Dialog.Close>
              )}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {finder.active && <PageFinder from={finder.active.from} close={finder.close} onNavigate={() => setOpen(false)} />}
    </>
  );
}
