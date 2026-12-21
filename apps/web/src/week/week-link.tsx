import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { AppLink } from '@/ui/preview';

/** The timing or reason moves below the name on phones. The sample renders the same row without a link. */
export function WeekLink({ href, name, detail }: { href: string; name: string; detail: ReactNode }) {
  return (
    <AppLink href={href} className="-mx-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-[13px] outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:desk-focus">
      <span className="min-w-0 font-medium break-words text-ink">{name}</span>
      <span className="inline-flex w-full min-w-0 items-center justify-between gap-1.5 text-xs text-ink-3 tabular-nums md:ml-auto md:w-auto">
        <span>{detail}</span>
        <ChevronRight className="size-3.5 shrink-0" aria-hidden />
      </span>
    </AppLink>
  );
}
