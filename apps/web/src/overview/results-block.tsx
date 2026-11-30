'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6): the block "Plan against result". Every sum opens the
// held reviews behind it right below its row; the reviews held in the period open below the block's heading.
import type { OverviewRead } from '@partner-desk/commands';
import type { ResultLine } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { formatScore } from '@/reviews/review-model';
import { Block, CELL_NUMBER, EMPTY, HEAD, NOTE } from './block';
import { CountButton, ListRow, ShortList, useShortList } from './short-list';

/**
 * A line of Plan against result: what the reviews behind it targeted and recorded. Target and Actual open the same
 * reviews, so they share one list, and each says in its name how many reviews it opens: a sum of 0 still has them.
 */
function ResultRow({ line, read }: { line: ResultLine; read: OverviewRead }) {
  const label = COPY.OVERVIEW_RESULT_LABELS[line.key];
  const show = (value: number) => formatScore(line.key, value, line.currency);
  const lists = useShortList({ reviews: { kind: 'reviews', refs: line.reviews } });
  return (
    <>
      <tr className={lists.shown ? 'border-b-0' : undefined}>
        <th scope="row" className="py-2 pr-3 text-left font-medium">{label}</th>
        {([[COPY.OVERVIEW_TARGET, line.target], [COPY.OVERVIEW_ACTUAL, line.actual]] as const).map(([column, value]) => (
          <td key={column} className={CELL_NUMBER}>
            <CountButton {...lists.opener('reviews')} label={COPY.OVERVIEW_SUM(label, column, show(value), line.reviews.length)}>{show(value)}</CountButton>
          </td>
        ))}
      </tr>
      {lists.shown && <ListRow span={3}><ShortList id={lists.listId} list={lists.shown} read={read} /></ListRow>}
    </>
  );
}

/**
 * The reviews held in the period, added up: deals won, then the money per currency (the no-case money in a line of its
 * own, with no sign), then how many reached their deals won target; one group per program when two or more have lines.
 * [builder's call] The line "Reached the target for deals won" is itself the number that opens the reviews that reached
 * it, as "reviews held" is, rather than a second number with no words of its own. Costs if wrong: one button.
 */
export function ResultsBlock({ read, titles, className }: { read: OverviewRead; titles: ReadonlyMap<string, string>; className?: string }) {
  const { results, unread } = read.overview;
  const held = COPY.OVERVIEW_REVIEWS_HELD(read.overview.range.period, results.reviews.length);
  const reachedLine = COPY.OVERVIEW_REACHED(results.reached.reached.length, results.reached.of.length);
  const heldList = useShortList({ held: { kind: 'reviews', refs: results.reviews } });
  const reachedList = useShortList({ reached: { kind: 'reviews', refs: results.reached.reached } });
  // One group per program only when two or more have lines: a single group left would repeat the total.
  const withLines = results.byProgram.filter((g) => g.lines.length > 0);
  const groups = withLines.length >= 2 ? withLines : [];
  return (
    <Block title={COPY.OVERVIEW_RESULTS} className={className}
      aside={results.reviews.length > 0 && <CountButton {...heldList.opener('held')} label={held} className="text-sm">{held}</CountButton>}>
      {heldList.shown && <ShortList id={heldList.listId} list={heldList.shown} read={read} className="mb-2" />}
      {results.reviews.length === 0 ? <p className={EMPTY}>{COPY.OVERVIEW_NO_REVIEWS}</p> : results.lines.length > 0 && (
        // A size container, so a short list below a row keeps to the width the card shows (`ListRow`).
        <div className="@container overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_NUMBER}</span></th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_TARGET}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_ACTUAL}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {results.lines.map((line) => <ResultRow key={`${line.key}:${line.currency}`} line={line} read={read} />)}
            </tbody>
            {groups.map((group) => (
              <tbody key={group.programId ?? 'none'} className="divide-y divide-line border-t border-line">
                <tr>
                  <th scope="rowgroup" colSpan={3} className="pt-3 pb-1 text-left text-xs font-medium text-ink-3">
                    {group.programId === null ? COPY.OVERVIEW_NO_PROGRAM : titles.get(group.programId) ?? ''}
                  </th>
                </tr>
                {group.lines.map((line) => <ResultRow key={`${line.key}:${line.currency}`} line={line} read={read} />)}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {results.reached.of.length > 0 && (
        <div className="mt-2 text-sm">
          <CountButton {...reachedList.opener('reached')} label={reachedLine} className="text-left">{reachedLine}</CountButton>
          {reachedList.shown && <ShortList id={reachedList.listId} list={reachedList.shown} read={read} className="mt-2" />}
        </div>
      )}
      {unread.maps > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_MAPS(unread.maps)}</p>}
      {unread.cases > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_CASES(unread.cases)}</p>}
    </Block>
  );
}
