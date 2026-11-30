// The parts the Partners board and the Deals board share: the List and Board switch, the columns and one column.
import { COPY } from '@partner-desk/copy';
import { useId, type ReactNode } from 'react';
import { cn } from '@/ui/cn';

export type Layout = 'list' | 'board';

export function LayoutSwitch({ layout, onChange }: { layout: Layout; onChange: (layout: Layout) => void }) {
  return (
    <div role="group" aria-label={COPY.LAYOUT_LABEL} className="ml-auto inline-flex gap-0.5 rounded-md border border-line bg-surface-2 p-0.5">
      {([['list', COPY.LAYOUT_LIST], ['board', COPY.LAYOUT_BOARD]] as const).map(([value, label]) => (
        <button key={value} type="button" aria-pressed={layout === value} onClick={() => onChange(value)}
          className="h-5.5 rounded-[4px] px-2 text-xs font-medium text-ink-3 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-xs">
          {label}
        </button>
      ))}
    </div>
  );
}

/** Columns side by side from a tablet up (four), stacked on a phone. */
export function BoardColumns({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 md:grid-cols-[repeat(4,minmax(10.5rem,1fr))] md:overflow-x-auto md:pb-1">{children}</div>;
}

/** A column: its title (an h2) and count, its cards, or None; an empty one is hidden on a phone. */
export function BoardColumn({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('min-w-0 rounded-lg border border-line bg-sidebar p-2', count === 0 && 'hidden md:block')}>
      <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
        <h2 id={id} className="text-xs font-semibold text-ink-2">{title}</h2>
        <span className="text-xs tabular-nums text-ink-3">{count}</span>
      </div>
      {count > 0 ? <ul className="grid gap-1.5">{children}</ul> : <p className="px-1 pb-1 text-xs text-ink-3">{COPY.BOARD_EMPTY_COLUMN}</p>}
    </section>
  );
}
