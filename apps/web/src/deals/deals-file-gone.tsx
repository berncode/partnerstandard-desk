'use client';

import { COPY } from '@partner-desk/copy';
import { FilePlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import type { RemoteOutcome } from '@/editor/remote';
import { useCopy, useViewer } from '@/storage-context';
import { Button } from '@/ui/button';

/** The server action that starts the Deals list again (`dealsRecreate`). */
export type RecreateDeals = () => Promise<RemoteOutcome>;

/**
 * The Deals file can't be found (a partner's page and the Deals page): what to do, and for a person who may change a
 * button that starts a new, empty list. Its words follow `file-problem.tsx`'s for the Partners file, but no dialog: the
 * text says how to get the old file back first [builder's call: the Partners button has none either. Costs if wrong:
 * one dialog]. `onStarted` reads the list again (the section); without it the page refreshes (the Deals page).
 * `canStart` is false for a page that is read only; a company server's viewer never gets the button either.
 */
export function DealsFileGone({ recreate, onStarted, canStart = true }: {
  recreate: RecreateDeals; onStarted?: () => void | Promise<void>; canStart?: boolean;
}) {
  const copy = useCopy();
  const viewer = useViewer();
  const router = useRouter();
  // Busy until the new read has landed too, as `StartNewButton` is: the transition lasts while `onStarted` runs, or the
  // page refreshes.
  const [pending, startTransition] = useTransition();

  const start = () => startTransition(async () => {
    try {
      const answer = await recreate();
      if (!answer.ok) return void toast.error(answer.message);
      if (onStarted) await onStarted();
      else router.refresh();
    } catch {
      toast.error(COPY.ACTION_FAILED);
    }
  });

  return (
    <div role="alert" className="grid justify-items-start gap-2 text-sm">
      {/* [builder's call] role="alert" with a medium-weight line, not a heading: the section has its own title and the
          page its h1. Costs if wrong: a heading element here, and the tests that look for the text by role. */}
      <div>
        <p className="font-medium">{COPY.DEALS_PROBLEM_GONE}</p>
        <p className="mt-0.5 text-ink-2">{copy.DEALS_PROBLEM_GONE_TEXT}</p>
      </div>
      {canStart && !viewer && (
        <Button variant="primary" size="sm" aria-busy={pending} disabled={pending} onClick={start}>
          <FilePlus className="h-4 w-4" aria-hidden />
          {pending ? COPY.STARTING_NEW_DEALS_FILE : COPY.START_NEW_DEALS_FILE}
        </Button>
      )}
    </div>
  );
}
