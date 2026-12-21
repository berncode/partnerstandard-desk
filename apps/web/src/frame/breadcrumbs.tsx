'use client';

import { COPY } from '@partner-desk/copy';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isCurrent, PAGE_GROUPS } from './nav-parts';

// Never show a record id or read a file for a breadcrumb. The page heading names the record.
function detailLabel(pathname: string) {
  switch (pathname) {
    case '/markets/new': return COPY.NEW_MARKET;
    case '/markets/copy': return COPY.COPY_MARKET;
    case '/business-cases/new': return COPY.NEW_CASE;
    case '/programs/new': return COPY.NAV_ADD_PROGRAM;
  }
  if (/^\/plans\/[^/]+\/review(\/|$)/.test(pathname)) return COPY.REVIEW_TITLE;
  return COPY.DETAILS_TITLE;
}

export function Breadcrumbs() {
  const pathname = usePathname();
  const group = PAGE_GROUPS.find(({ items }) => items.some(({ href }) => isCurrent(pathname, href)));
  if (!group) return null;
  const page = group.items.find(({ href }) => isCurrent(pathname, href));
  if (!page) return null;
  const nested = pathname !== page.href;
  return (
    <nav aria-label={COPY.NAV_BREADCRUMB} className="min-w-0 text-sm">
      <ol className="flex items-center gap-2 text-ink-2">
        <li className="shrink-0 max-sm:hidden">{group.label}</li>
        <li aria-hidden className="text-ink-3 max-sm:hidden">/</li>
        {nested && (
          <>
            <li className="min-w-0">
              <Link className="block truncate rounded-sm outline-none hover:text-ink hover:underline focus-visible:desk-focus" href={page.href}>
                {page.label}
              </Link>
            </li>
            <li aria-hidden className="text-ink-3">/</li>
          </>
        )}
        <li aria-current="page" className="truncate font-medium text-ink">{nested ? detailLabel(pathname) : page.label}</li>
      </ol>
    </nav>
  );
}
