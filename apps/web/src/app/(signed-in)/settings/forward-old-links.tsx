'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** The Settings panels that moved to Integrations (design issue 31), by the #hash their links and bookmarks carry. */
const MOVED = ['#crm', '#agents', '#storage'];

/**
 * An old link or bookmark to a panel that moved, such as `/settings#crm`, goes on to the same place on Integrations,
 * which opens it (`#crm` the CRM's panel, `#storage` the storage's, `#agents` the AI assistants). Replaced, so Back
 * doesn't land on Settings and forward again. Plain Settings and its other panels stay as they are.
 */
export function ForwardOldLinks() {
  const router = useRouter();
  useEffect(() => {
    const { hash } = window.location;
    if (MOVED.includes(hash)) router.replace(`/integrations${hash}`);
  }, [router]);
  return null;
}
