'use client';

// A deal's row on the page of a person at the partner, as a list item that can take the focus: after a refused next step
// read the page again, the deal's row takes it, whatever the deal now shows (`focus-after-read.ts`). Everything inside is
// the list's own row, rendered where the list renders.
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/ui/cn';
import { takeFocus } from './focus-after-read';

export function DealRowAnchor({ dealId, className, children }: { dealId: string; className?: string; children: ReactNode }) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    takeFocus(dealId, row.current);
  }, [dealId]);
  return (
    <li ref={row} tabIndex={-1} className={cn(className, 'outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset')}>
      {children}
    </li>
  );
}
