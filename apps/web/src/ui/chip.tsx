// The chip and its tones; the recommendation chip lives with the screens that show recommendations.
import type { ReactNode } from 'react';
import { cn } from './cn';

export type ChipTone = 'neutral' | 'brand' | 'info' | 'warn' | 'danger';

const TONE: Record<ChipTone, string> = {
  neutral: 'border-line bg-surface-2 text-ink-2',
  brand: 'border-brand-border bg-brand-soft text-brand-strong',
  info: 'border-info-border bg-info-soft text-info',
  warn: 'border-warn-border bg-warn-soft text-warn',
  danger: 'border-danger-border bg-danger-soft text-danger',
};

/** A small label: a status, a state or a recommendation. */
export function Chip({ tone = 'neutral', className, children }: { tone?: ChipTone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 truncate rounded border px-1.5 py-0.5 text-[11.5px] leading-tight font-medium', TONE[tone], className)}>
      {children}
    </span>
  );
}
