'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6): the block "Programs". No number here is one the
// Partners page filters exactly, so each opens its partners in a row of their own right below the program's row.
import type { OverviewRead } from '@partner-desk/commands';
import { levelNames } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { AppLink } from '@/ui/preview';
import { Block, CELL_NAME, CELL_NUMBER, EMPTY, HEAD, NAME, NOTE, Pair } from './block';
import { programAddress } from './overview-links';
import { CountButton, ListRow, ShortList, useShortList } from './short-list';

type ProgramLine = OverviewRead['overview']['programs'][number];
type LevelNames = ReturnType<typeof levelNames>;

/** A program's row, its partners at each level under the program's own level names, and the short list one opened. */
function ProgramRow({ row, title, usual, read }: { row: ProgramLine; title: string; usual: LevelNames; read: OverviewRead }) {
  const names = row.levels ?? { ...usual, prefOn: true };
  const lists = useShortList({
    reg: { kind: 'partners', ids: row.reg }, pref: { kind: 'partners', ids: row.pref },
    signed90: { kind: 'partners', ids: row.signed90 }, withDeal: { kind: 'partners', ids: row.withDeal },
  });
  // Keyed by the level, not its name: a program may give both levels the same name.
  const levels = [
    { key: 'reg' as const, name: names.reg, ids: row.reg },
    ...(names.prefOn || row.pref.length > 0 ? [{ key: 'pref' as const, name: names.pref, ids: row.pref }] : []),
  ];
  return (
    <>
      {/* The row and its list read as one: no line between them. */}
      <tr className={lists.shown ? 'border-b-0' : undefined}>
        <th scope="row" className={CELL_NAME}>
          {row.programId === null ? title : <AppLink href={programAddress(row.programId)} className={NAME}>{title}</AppLink>}
        </th>
        <td className="py-2 pl-3 text-left">
          {row.programId === null ? (
            // Partners in no program have no level: their count alone.
            <CountButton {...lists.opener('reg')} label={COPY.OVERVIEW_CELL(title, COPY.OVERVIEW_LEVELS, row.reg.length)} />
          ) : (
            <dl className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              {levels.map((level) => (
                <Pair key={level.key} label={level.name}>
                  <CountButton {...lists.opener(level.key)} label={COPY.OVERVIEW_CELL(title, level.name, level.ids.length)} />
                </Pair>
              ))}
            </dl>
          )}
        </td>
        <td className={CELL_NUMBER}>
          <CountButton {...lists.opener('signed90')} label={COPY.OVERVIEW_CELL(title, COPY.OVERVIEW_SIGNED_90, row.signed90.length)} />
        </td>
        <td className={CELL_NUMBER}>
          <CountButton {...lists.opener('withDeal')} label={COPY.OVERVIEW_CELL(title, COPY.OVERVIEW_WITH_DEAL, row.withDeal.length)} />
        </td>
      </tr>
      {lists.shown && <ListRow span={4}><ShortList id={lists.listId} list={lists.shown} read={read} /></ListRow>}
    </>
  );
}

/**
 * One row per program, its partners at each level under the program's own level names, then "No program". Preferred
 * shows when it is on, or when a partner is still at it, as the Programs page shows it. A program whose file could not
 * be read shows the usual names (`levelNames({})`).
 */
export function ProgramsBlock({ read, titles }: { read: OverviewRead; titles: ReadonlyMap<string, string> }) {
  const { programs, unread } = read.overview;
  const usual = levelNames({});
  // "No programs yet." follows the company's programs, not the rows: the "No program" row can show without any.
  const hasPrograms = programs.some((p) => p.programId !== null);
  return (
    <Block title={COPY.OVERVIEW_PROGRAMS} className="lg:col-span-2">
      {/* [builder's call] With no program but signed partners in none, the line shows above their row. Costs if wrong: one row. */}
      {!hasPrograms && <p className={EMPTY}>{COPY.OVERVIEW_NO_PROGRAMS}</p>}
      {programs.length > 0 && (
        // A size container, so a short list below a row keeps to the width the card shows (`ListRow`).
        <div className="@container overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_PROGRAM}</span></th>
                <th scope="col" className="py-1.5 pl-3 text-left font-medium">{COPY.OVERVIEW_LEVELS}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_SIGNED_90}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_WITH_DEAL}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {programs.map((row) => (
                <ProgramRow key={row.programId ?? 'none'} row={row} usual={usual} read={read}
                  title={row.programId === null ? COPY.OVERVIEW_NO_PROGRAM : titles.get(row.programId) ?? row.displayName} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unread.programs > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_PROGRAMS(unread.programs, usual.reg, usual.pref)}</p>}
    </Block>
  );
}
