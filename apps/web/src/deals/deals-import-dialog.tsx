'use client';

// *Paste a table* on a partner's deals: a pasted table or an uploaded file, a preview with a tick box for each row that can
// be added, then one button that says what it does. The ticked rows go to the import in one write, all or nothing, sent
// once: a refusal keeps the preview open and says why, with no Retry. Nothing is added without the preview. The same
// pattern as the partner import (market/import-dialog.tsx). Words from COPY. An agent's deals proposal opens on the same
// preview, its rules unchanged (design "What partnerships bring, from your CRM": Review the deals).
import {
  dealImportChanges, MAX_DEAL_ROWS, parseTable, previewDealImport, DEAL_TABLE,
  type DealBook, type DealChange, type DealPreviewRow, type Deal, type ParsedTable,
} from '@partner-desk/core';
import { COPY, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { useId, useMemo, useState, type ChangeEvent } from 'react';
import type { RemoteOutcome } from '@/editor/remote';
import { MAX_FILE_BYTES } from '@/market/import-model';
import { formatNumber } from '@/programs/number-input';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { controlClass } from '@/ui/control';
import { Dialog, DialogContent } from '@/ui/dialog';
import { DisabledReason } from '@/ui/pieces';

export type ImportDeals = (input: { partnerId: string; changes: DealChange[] }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook>; added: number }>>;
/**
 * Accepts an agent's deals proposal (`acceptProposal`): the rows ticked, by their place in the preview; the rest are
 * rejected. Done, or why not.
 */
export type AcceptDealsProposal = (input: { proposalId: string; ticked: number[] }) => Promise<{ ok: true } | { ok: false; message: string }>;

/** The table the person gave, and the rows they ticked or unticked themselves (by row of the table). */
interface Pasted { table: ParsedTable; ticks: Record<number, boolean> }

/** A row that is new is ticked until the person unticks it; one that is the same, twice or invalid never is. */
const isTicked = (row: DealPreviewRow, ticks: Readonly<Record<number, boolean>>): boolean => row.state === 'new' && (ticks[row.index] ?? true);

/**
 * `deals` are this partner's deals as the section holds them: the preview checks them again whenever they change, so a
 * deal that got in meanwhile is never added twice. `onImported` hears how many were added; the section reads again.
 * With `proposal` (an agent's deals) it opens on the preview of `initial`, the proposal's deals as the paste's table:
 * Add accepts the ticked ones and rejects the rest through `acceptProposal`, in place of the import; closing changes
 * nothing. Mount it with the proposal, so it starts on it.
 */
export function DealsImportDialog({ open, onOpenChange, partnerId, deals, importDeals, onImported, onRefused, initial, proposal, acceptProposal }: {
  open: boolean; onOpenChange: (open: boolean) => void; partnerId: string; deals: readonly Deal[];
  importDeals: ImportDeals; onImported: (added: number) => void; onRefused?: () => void;
  /** The table the preview opens on: an agent's deals proposal. */
  initial?: ParsedTable;
  proposal?: { proposalId: string };
  acceptProposal?: AcceptDealsProposal;
}) {
  const start = (): Pasted | null => (initial ? { table: initial, ticks: {} } : null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState<Pasted | null>(start);
  const [adding, setAdding] = useState(false);
  const [refusal, setRefusal] = useState<string[] | null>(null);
  const textId = useId();
  const fileId = useId();
  const errorId = useId();
  const nothingTickedId = useId();

  // The preview only reads this partner's open deals, so the company's id is not needed: '' is safe [builder's call].
  const preview = useMemo(
    () => (pasted ? previewDealImport(pasted.table, { companyId: '', deals: [...deals], registrations: [], dealFlows: [], crm: [] }, partnerId) : null),
    [pasted, deals, partnerId],
  );
  const rows = preview?.rows ?? [];
  const ticked = new Set(rows.filter((row) => isTicked(row, pasted?.ticks ?? {})).map((row) => row.index));
  const changes = dealImportChanges(rows, ticked, partnerId);
  const tooMany = preview?.tooMany ?? false;

  const reset = () => {
    setText('');
    setError(null);
    setPasted(start());
    setRefusal(null);
  };
  const changeOpen = (next: boolean) => {
    if (adding) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const showPreview = (input: string) => {
    const parsed = parseTable(input, DEAL_TABLE);
    if (!parsed.ok) {
      setPasted(null);
      // The partner import's message speaks of the AI's prompt: a table of deals has its own.
      return setError(COPY.DEALS_IMPORT_NO_COLUMNS);
    }
    setError(null);
    setRefusal(null);
    setPasted({ table: parsed.table, ticks: {} });
  };

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setPasted(null);
      return setError(COPY.FILE_TOO_BIG);
    }
    let content: string;
    try {
      content = await file.text();
    } catch {
      setPasted(null);
      return setError(COPY.FILE_UNREADABLE);
    }
    setText(content);
    showPreview(content);
  };

  const toggle = (index: number, selected: boolean) => {
    setRefusal(null);
    setPasted((p) => p && { ...p, ticks: { ...p.ticks, [index]: selected } });
  };

  /**
   * The import, or a proposal's accept: its rows by their place in the preview. The server runs the same preview on the
   * files as they are then, and the list read again shows what it added.
   */
  const send = async (): Promise<{ ok: true; added: number } | { ok: false; message: string }> => {
    if (!proposal) return importDeals({ partnerId, changes });
    if (!acceptProposal) return { ok: false, message: COPY.ACTION_FAILED };
    const answer = await acceptProposal({ proposalId: proposal.proposalId, ticked: [...ticked].sort((a, b) => a - b) });
    return answer.ok ? { ok: true, added: changes.length } : answer;
  };

  const add = async () => {
    if (adding || changes.length === 0 || tooMany) return;
    setAdding(true);
    setRefusal(null);
    // Sent once: this dialog says why it failed, and offers no Retry.
    const outcome = await send().catch((): { ok: false; message: string } => ({ ok: false, message: COPY.ACTION_FAILED }));
    setAdding(false);
    if (!outcome.ok) {
      onRefused?.();
      return setRefusal(outcome.message ? [COPY.IMPORT_REFUSED, outcome.message] : [COPY.IMPORT_REFUSED]);
    }
    reset();
    onOpenChange(false);
    onImported(outcome.added);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent title={proposal ? COPY.PROPOSAL_REVIEW_DEALS : COPY.DEALS_IMPORT_TITLE}
        description={proposal ? `${COPY.PROPOSAL_BY(COPY.DESK_AGENT)}. ${COPY.PROPOSAL_TICK_HINT}` : COPY.DEALS_IMPORT_HELP}
        className="max-h-[calc(100dvh-2rem)] max-w-3xl overflow-y-auto">
        {preview === null ? (
          <form className="mt-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); showPreview(text); }}>
            <div className="grid gap-1">
              <label htmlFor={textId} className="text-xs font-medium text-ink-3">{COPY.DEALS_IMPORT_PASTE}</label>
              <textarea id={textId} value={text} rows={10} spellCheck={false} className={cn(controlClass, 'h-auto py-2 font-mono text-xs')}
                aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
                placeholder={COPY.DEALS_IMPORT_PLACEHOLDER} onChange={(e) => { setText(e.target.value); setError(null); }} />
            </div>
            <div className="grid gap-1">
              <label htmlFor={fileId} className="text-xs font-medium text-ink-3">{COPY.UPLOAD_CSV}</label>
              <input id={fileId} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                onChange={(e) => void readFile(e)}
                className="min-w-0 text-sm text-ink-2 file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:text-ink" />
            </div>
            {error && <p id={errorId} role="alert" className="text-sm text-danger">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => changeOpen(false)}>{COPY.CANCEL}</Button>
              <Button type="submit" variant="primary" size="sm" disabled={!text.trim()}>{COPY.SHOW_PREVIEW}</Button>
            </div>
          </form>
        ) : (
          <div className="mt-4 grid gap-3">
            {/* [builder's call] Over the limit the table is hidden: only why, and Back. Costs if wrong: the rows can't be looked at. */}
            {tooMany ? (
              <p role="alert" className="text-sm text-danger">{COPY.DEALS_IMPORT_TOO_MANY_ROWS(MAX_DEAL_ROWS)}</p>
            ) : (
              <>
                <p role="status" className="text-sm text-ink-2">{COPY.TICKED(ticked.size, rows.length)}</p>
                <PreviewTable rows={rows} ticked={ticked} onToggle={toggle} disabled={adding} />
              </>
            )}
            {refusal && (
              <div role="alert" className="grid gap-1 rounded-xl border border-danger/30 bg-danger-soft p-3 text-sm text-danger">
                {refusal.map((line) => <p key={line}>{line}</p>)}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {adding && <span className="mr-auto text-sm text-ink-3">{COPY.ADDING_KEEP_OPEN}</span>}
              {proposal ? (
                <Button variant="ghost" size="sm" disabled={adding} onClick={() => changeOpen(false)}>{COPY.CANCEL}</Button>
              ) : (
                <Button variant="ghost" size="sm" disabled={adding} onClick={() => { setPasted(null); setRefusal(null); }}>{COPY.BACK}</Button>
              )}
              {!tooMany && (
                <Button variant="primary" size="sm" disabled={adding || changes.length === 0}
                  aria-describedby={changes.length === 0 ? nothingTickedId : undefined} onClick={() => void add()}>
                  {COPY.DEALS_IMPORT_ADD(changes.length)}
                </Button>
              )}
            </div>
            {!tooMany && changes.length === 0 && !adding && <div className="text-right"><DisabledReason id={nothingTickedId}>{COPY.IMPORT_NOTHING_TICKED}</DisabledReason></div>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A cell of imported text: always plain text, never HTML, cut to a few lines on screen. */
function TextCell({ value, className }: { value: string; className?: string }) {
  return <td className={cn('px-2 py-2 align-top', className)}><span className="line-clamp-3 break-words">{value}</span></td>;
}

/** The preview: a row for each deal with a tick box, and under the customer what is known of it: new, the same, twice, or the problem. */
function PreviewTable({ rows, ticked, onToggle, disabled }: {
  rows: readonly DealPreviewRow[]; ticked: ReadonlySet<number>; onToggle: (index: number, selected: boolean) => void; disabled: boolean;
}) {
  return (
    <div className="max-h-[50vh] overflow-auto rounded-xl border border-line">
      <table aria-label={COPY.PREVIEW} className="w-full min-w-[32rem] border-collapse text-left text-sm">
        <thead className="sticky top-0 bg-surface-2 text-xs text-ink-3">
          <tr>
            <th scope="col" className="w-10 px-2 py-2"><span className="sr-only">{COPY.IMPORT}</span></th>
            <th scope="col" className="px-2 py-2 font-medium">{COPY.DEAL_FIELD_CUSTOMER}</th>
            <th scope="col" className="px-2 py-2 font-medium">{COPY.DEAL_FIELD_NAME}</th>
            <th scope="col" className="px-2 py-2 font-medium">{COPY.DEAL_FIELD_VALUE}</th>
            <th scope="col" className="px-2 py-2 font-medium">{COPY.DEAL_FIELD_STATUS}</th>
            <th scope="col" className="px-2 py-2 font-medium">{COPY.DEAL_FIELD_CLOSED_ON}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const customer = String(row.values.customer ?? '');
            const on = ticked.has(row.index);
            // [builder's call] A plain number: the dialog doesn't know the Company facts currency. Costs if wrong: no sign.
            const value = typeof row.values.value === 'number' ? formatNumber(row.values.value) : '';
            const status = DEAL_STATUS_LABELS[row.values.status as keyof typeof DEAL_STATUS_LABELS] ?? '';
            return (
              <tr key={row.index} className={cn('border-t border-line', !on && 'text-ink-3')}>
                <td className="px-2 py-2 align-top">
                  <input type="checkbox" aria-label={COPY.IMPORT_ROW(customer)} checked={on}
                    disabled={disabled || row.state !== 'new'} onChange={(e) => onToggle(row.index, e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-brand-strong disabled:opacity-50" />
                </td>
                <td className="px-2 py-2 align-top">
                  <span className="block font-medium break-words text-ink">{customer}</span>
                  {row.state === 'invalid' && <span className="block text-xs text-danger">{row.problem}</span>}
                  {row.state === 'same' && <span className="block text-xs text-warn">{COPY.DEALS_IMPORT_SAME}</span>}
                  {row.state === 'twice' && <span className="block text-xs text-warn">{COPY.DEAL_IMPORT_TWICE}</span>}
                  {/* [builder's call] A row that can be added says New. Costs if wrong: one line less per row. */}
                  {row.state === 'new' && <span className="block text-xs text-ink-3">{COPY.DEALS_IMPORT_NEW}</span>}
                </td>
                <TextCell value={String(row.values.name ?? '')} />
                <TextCell value={value} />
                <TextCell value={status} />
                <TextCell value={typeof row.values.closedOn === 'string' ? row.values.closedOn : ''} className="whitespace-nowrap" />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
