'use client';

// The line under a list of deals that come from a connected CRM: where the stages and values come from and when they
// were last read, with Read now, which reads the CRM's totals for the Overview too (Ruling Q). Opening the page reads
// once in the background when the last read is older than two minutes, the totals only with the day's full pass (Ruling
// U), then the page takes the new read. A refused key replaces the line with where to paste a new one, and a
// connection not matched yet with where to finish connecting.
import { COPY } from '@partner-desk/copy';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { RemoteOutcome } from '@/editor/remote';
import { CRM_SETUP_HREF } from '@/integrations-links';
import { Button } from '@/ui/button';
import { timeIn } from '@/ui/dates';
import type { DealsCrm } from './crm-info';

/** A page opened within this long of the last read shows it as it is. */
export const FRESH_FOR_MS = 2 * 60_000;

/** `totals`: the button's read, which reads the CRM's totals too; the read on opening gives none. */
export type ReadCrm = (input?: { totals: true }) => Promise<RemoteOutcome<{ changed: number; more: boolean }>>;

export function CrmFreshness({ crm, canRead, read, onRead }: {
  crm: Pick<DealsCrm, 'name' | 'status' | 'matched' | 'lastReadAt' | 'timeZone'>;
  /** False for a viewer: the line shows, and nothing is read. */
  canRead: boolean;
  read: ReadCrm;
  /** The read is done: the page reads its lists again. */
  onRead: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  // Once per opening: a page that is kept alive and shown again reads again, as a new mount.
  const started = useRef(false);
  const refused = crm.status === 'needs_key';

  /** Read now: holds its button while it reads, says how it went, and the page takes the new read. */
  const readNow = async () => {
    setBusy(true);
    try {
      const out = await read({ totals: true });
      if (!out.ok) {
        toast.error(out.message);
        return;
      }
      toast.success(COPY.CRM_READ_DONE);
      await onRead();
    } catch {
      toast.error(COPY.ACTION_FAILED);
    } finally {
      setBusy(false);
    }
  };

  const { lastReadAt, matched } = crm;
  useEffect(() => {
    if (started.current || !canRead || refused || !matched) return;
    if (lastReadAt !== null && Date.now() - Date.parse(lastReadAt) <= FRESH_FOR_MS) return;
    started.current = true;
    // Quietly: a failed read here is no news; the line keeps the time of the last good one.
    read().then((out) => (out.ok ? onRead() : undefined)).catch(() => undefined);
    // `read` and `onRead` are this opening's; the read is made once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead, refused, matched, lastReadAt]);

  // A refused key, or a connection not matched yet (final review, C2): the line says where to go on, no Read now.
  if (refused || !matched) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
        <span>{refused ? COPY.CRM_KEY_REFUSED(crm.name) : COPY.CRM_FINISH(crm.name)}</span>
        <Link href={CRM_SETUP_HREF} className="font-medium text-ink-2 underline underline-offset-2">{COPY.NAV_INTEGRATIONS}</Link>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="text-xs text-ink-3">
        {crm.lastReadAt === null ? COPY.CRM_NOT_READ(crm.name) : COPY.CRM_LAST_READ(crm.name, timeIn(crm.lastReadAt, crm.timeZone))}
      </p>
      {canRead && (
        <Button variant="ghost" size="sm" className="h-7 text-ink-2" disabled={busy} aria-busy={busy || undefined} onClick={() => void readNow()}>
          {COPY.CRM_READ_NOW}
        </Button>
      )}
    </div>
  );
}
