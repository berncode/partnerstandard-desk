'use client';

import type { PartnerBook, PartnerChange } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { Plus, Users } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { partnerQuiet } from '@/app/(signed-in)/actions/partners';
import { partnersAdapter } from '@/editor/adapters';
import type { RemoteOutcome } from '@/editor/remote';
import { ReconnectBanner } from '@/editor/reconnect-banner';
import { partnersRemote, type PartnerBatch } from '@/editor/remotes';
import { useEditor } from '@/editor/use-editor';
import { LoadProblem } from '@/markets/load-problem';
import { Button } from '@/ui/button';
import { RowsLoading } from '@/ui/loading';
import { FullBleed, PageHeader } from '@/ui/page-header';
import { AddPartnerDialog } from '@/partners/add-partner-dialog';
import { EmptyFilter, EmptyView, FindPartnersLink, NoPartnersYet } from '@/partners/empty-states';
import { FilterBar, ViewTabs } from '@/partners/filters';
import { PartnersBoard } from '@/partners/partners-board';
import {
  hasBoard, hasFilters, parseQuery, partnersFor, queryString, showsMapHealth, switchView, viewCounts, withoutFilters,
  type MapsListed, type MarketOption, type PartnerQuery,
} from '@/partners/partners-model';
import { PartnersTable } from '@/partners/partners-table';
import type { ProgramOption } from '@/programs/title';
import type { StorageKind } from '@/storage-kind';

/** The server's read of the partners with no activity for 90 days (`partnerQuiet`); tests and previews give their own. */
export type PartnerQuietAction = () => Promise<RemoteOutcome<{ ids: string[] }>>;

type QuietRead = { ok: true; ids: ReadonlySet<string> } | { ok: false; error: string; message: string };

/**
 * The partners with no activity for 90 days while the address asks for them: read once each time the filter turns on,
 * and dropped when it turns off, so turning it on again reads again. `null` is "reading": the page then shows its loading
 * line, never every partner. [builder's call] An action that throws is shown as Google not answering. Costs if wrong: the
 * line says Google Sheets (or the database) isn't responding for a failure that was neither's.
 */
function useQuietPartners(on: boolean, quiet: PartnerQuietAction, storage: StorageKind): QuietRead | null {
  const [read, setRead] = useState<QuietRead | null>(null);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    // The catch comes last, so a throw while mapping the answer also lands in the failure, never a page that loads forever.
    quiet().then(
      (out): QuietRead => (out.ok ? { ok: true, ids: new Set(out.ids) } : { ok: false, error: out.error, message: out.message }),
    ).catch(
      (): QuietRead => ({ ok: false, error: 'unavailable', message: storage === 'database' ? COPY.DB_UNAVAILABLE_MESSAGE : COPY.UNAVAILABLE_MESSAGE }),
    ).then((answer) => { if (live) setRead(answer); });
    return () => { live = false; setRead(null); };
  }, [on, quiet, storage]);
  return on ? read : null;
}

/**
 * The Partners screen. The view, the filters and the layout live in the address, so a link, Back and a reload all keep
 * them. The Partner book goes through the editor, so adding a partner shows at once and saves in the background.
 */
export function PartnersView({ initial, markets, programs, programsListed, mapPartnerIds = [], actor, today, storage, quiet = partnerQuiet }: {
  initial: Snapshot<PartnerBook>; markets: MarketOption[]; programs: ProgramOption[];
  /** The partner types with a MAP, by row id, from the directory (an empty MAP keeps no health on its row). */
  mapPartnerIds?: string[];
  /** False when the list of programs couldn't be read. */
  programsListed: boolean;
  actor: string; storage: StorageKind;
  /** The owner's today, in their Settings time zone: the date Add partner's "Signed on" starts on. */
  today: string;
  quiet?: PartnerQuietAction;
}) {
  const editor = useEditor<PartnerBook, PartnerChange, PartnerBatch>(initial, { adapter: partnersAdapter, remote: partnersRemote, actor });
  const book = editor.value;
  const params = useSearchParams();
  // With no view in the address it opens on Active, or on Potential when nobody is active: decided on the book as it
  // was loaded, so a new partner doesn't move the person to another tab.
  const query = useMemo(() => parseQuery(params, initial.value.partners), [params, initial]);
  const [adding, setAdding] = useState(false);

  // A change starts from the address as it is now, not from the last render: the address is updated by the browser at
  // once, and a second change made before React has caught up must not undo the first.
  const go = (change: (current: PartnerQuery) => PartnerQuery, how: 'push' | 'replace' = 'replace') => {
    const current = parseQuery(new URLSearchParams(window.location.search), initial.value.partners);
    const next = queryString(change(current));
    // A tab can activate on both pointer down and focus before the new view renders.
    if (how === 'push' && next === window.location.search) return;
    window.history[how === 'push' ? 'pushState' : 'replaceState'](null, '', next);
  };
  const canAdd = !editor.readOnly;
  const maps: MapsListed = useMemo(() => new Set(mapPartnerIds), [mapPartnerIds]);
  const filtered = query.activity === 'none';
  const quietRead = useQuietPartners(filtered, quiet, storage);
  // While the read is on its way, or failed, no partner shows: never all of them under a filter that hides most.
  const list = partnersFor(book, query, maps).filter((p) => !filtered || (quietRead?.ok === true && quietRead.ids.has(p.id)));
  const showHealth = showsMapHealth(book, query, maps);
  const open = () => setAdding(true);

  const hasPartners = book.partners.length > 0;
  return (
    <div>
      <PageHeader
        icon={<Users className="h-3.5 w-3.5" />}
        title={COPY.PARTNERS_TITLE}
        subtitle={COPY.PARTNERS_SUBTITLE}
        flush={hasPartners && !editor.readOnly}
        actions={(
          <>
            <FindPartnersLink size="sm" />
            {canAdd && (
              <Button variant="primary" size="sm" onClick={open}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {COPY.ADD_PARTNER}
              </Button>
            )}
          </>
        )}
      />
      {editor.readOnly && <div className="mb-4"><ReconnectBanner next="/partners" storage={storage} /></div>}

      {!hasPartners ? (
        <NoPartnersYet onAdd={open} canAdd={canAdd} />
      ) : (
        <ViewTabs
          view={query.view}
          counts={viewCounts(book, query, maps)}
          onChange={(view) => go((q) => switchView(q, view), 'push')}
          toolbar={(
            <FilterBar query={query} markets={markets} programs={programs} programsListed={programsListed} mapHealth={showHealth}
              onChange={(patch) => go((q) => ({ ...q, ...patch }))} />
          )}
        >
          {filtered && quietRead === null ? (
            <FullBleed><RowsLoading /></FullBleed>
          ) : quietRead?.ok === false ? (
            <div className="pt-4"><LoadProblem failure={quietRead} next={`/partners${queryString(query)}`} storage={storage} /></div>
          ) : list.length === 0 ? (
            <div className="pt-4">
              {hasFilters(query)
                ? <EmptyFilter onClear={() => go(withoutFilters)} />
                : <EmptyView view={query.view} onAdd={open} canAdd={canAdd} />}
            </div>
          ) : query.layout === 'board' && hasBoard(query.view) ? (
            <div className="pt-4">
              <PartnersBoard view={query.view as 'potential' | 'active'} partners={list} book={book} markets={markets} savedIdFor={editor.savedIdFor} />
            </div>
          ) : (
            <FullBleed>
              <PartnersTable partners={list} book={book} markets={markets} programs={programs} programsListed={programsListed} mapHealth={showHealth}
                maps={maps} savedIdFor={editor.savedIdFor} />
            </FullBleed>
          )}
        </ViewTabs>
      )}

      <AddPartnerDialog open={adding} onOpenChange={setAdding} book={book} markets={markets} editor={editor} today={today}
        onAdded={(view) => go((q) => ({ ...withoutFilters(q), view }), 'push')} />
    </div>
  );
}
