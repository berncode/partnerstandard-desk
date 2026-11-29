'use client';

import { useEffect } from 'react';

/**
 * Settings streams its panels in (Suspense): a link to one, such as `/settings#crm` from the Deals page, arrives before
 * the panel does, so the browser finds nothing to scroll to. Once the panel `id` is there and the address names it, it
 * is scrolled into view (final review, C3, found by the end-to-end check).
 */
export function ScrollToHash({ id }: { id: string }) {
  useEffect(() => {
    if (window.location.hash !== `#${id}`) return;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [id]);
  return null;
}
