import { Suspense, type ReactNode } from 'react';
import { SiteFooter } from '@/ui/site-footer';
import { Breadcrumbs } from './breadcrumbs';
import { Sidebar } from './sidebar';

/**
 * The sidebar's place while it waits for the address: on a page with an id in its address (/partners/[accountId]) the
 * sidebar can only know the current link once the request comes, so the static shell holds this empty column.
 */
function SidebarPlaceholder() {
  return (
    <>
      <div aria-hidden className="hidden w-64 shrink-0 md:block print:hidden" />
      <div aria-hidden className="h-11 border-b border-navigation-line bg-navigation md:hidden print:hidden" />
    </>
  );
}

/**
 * The frame of every signed-in screen: the sidebar, then the page. The company name, the account and the count of
 * waiting proposals come in as slots, so the layout can read the session inside Suspense and this shell stays static (cacheComponents).
 * The frame owns `<main>`: a page renders its content inside it.
 */
export function AppFrame({ company, user, proposalsWaiting, children }: {
  company: ReactNode; user: ReactNode; proposalsWaiting?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-navigation text-[13px] leading-[1.45] md:flex-row">
      <Suspense fallback={<SidebarPlaceholder />}>
        <Sidebar company={company} account={user} proposalsWaiting={proposalsWaiting} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col bg-work-area md:my-2 md:mr-2 md:overflow-clip md:rounded-xl md:border md:border-navigation-line md:shadow-xs print:m-0 print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        <div className="hidden h-11 shrink-0 items-center border-b border-navigation-line px-7 md:flex print:hidden">
          <Suspense fallback={null}><Breadcrumbs /></Suspense>
        </div>
        <main className="w-full flex-1 px-4 py-5 sm:px-7 print:max-w-none print:p-0">{children}</main>
        <SiteFooter compact />
      </div>
    </div>
  );
}
