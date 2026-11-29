'use client';

// Remove on a deal from the connected CRM asks every time what happens there (the owner, issue 14, 2026-11-29): also
// delete it in the CRM (its trash), or keep it there without a partner. Neither answer is picked for the person: the
// focus opens on Cancel, as ConfirmDialog's does; Keep is a plain button, Delete looks like ConfirmDialog's action. A deal
// that is only here, or any deal while no CRM is connected, keeps today's confirmation.
import type { Deal } from '@partner-desk/core';
import { COPY, CRM_BIN_WORDS } from '@partner-desk/copy';
import { Button } from '@/ui/button';
import { Dialog, DialogContent } from '@/ui/dialog';

/** The answer to the question, as `removeDeal` takes it (`inCrm`). */
export type InCrm = 'delete' | 'keep';

export function RemoveCrmDeal({ deal, crm, bin = CRM_BIN_WORDS.twenty, made, busy = false, onAnswer, onCancel }: {
  /** The deal asked about; null: no question open. */
  deal: Pick<Deal, 'name' | 'customer'> | null;
  /** The CRM's name as a person reads it ("Twenty"). */
  crm: string;
  /** What that CRM calls its place for deleted records ("trash"); Twenty's until the screen knows the CRM's kind. */
  bin?: string;
  /** PartnerStandard Desk added this deal to the CRM (a made row of the CRM tab has its id): the question says so. */
  made: boolean;
  /** The answer is on its way: nothing can be pressed again, and the question stays. */
  busy?: boolean;
  onAnswer: (inCrm: InCrm) => void;
  onCancel: () => void;
}) {
  const text = made ? `${COPY.REMOVE_CRM_MADE(crm)} ${COPY.REMOVE_CRM_TRASH(crm, bin)}` : COPY.REMOVE_CRM_TRASH(crm, bin);
  const answer = (inCrm: InCrm) => { if (!busy) onAnswer(inCrm); };
  return (
    <Dialog open={deal !== null} onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      {deal && (
        <DialogContent title={COPY.REMOVE_CRM_TITLE(deal.name || deal.customer)} description={text}>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onCancel}>{COPY.CANCEL}</Button>
            <Button disabled={busy} aria-busy={busy || undefined} onClick={() => answer('keep')}>{COPY.REMOVE_CRM_KEEP(crm)}</Button>
            {/* As ConfirmDialog's action that takes something away (confirm-dialog.tsx), so it reads as the same warning. */}
            <Button variant="danger" className="border border-danger/40" disabled={busy} aria-busy={busy || undefined} onClick={() => answer('delete')}>
              {COPY.REMOVE_CRM_DELETE(crm)}
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
