import type { ReactNode } from 'react';
import { cn } from './cn';

/** Page title and actions below the workspace breadcrumb. */
export function PageHeader({
  title,
  subtitle,
  icon,
  actions,
  headingId,
  flush = false,
  className,
}: {
  /** Page heading (rendered as h1) or custom left-side heading/breadcrumb node. */
  title: ReactNode;
  /** Quiet explanation below the title. */
  subtitle?: ReactNode;
  /** Leading icon beside the title. */
  icon?: ReactNode;
  /** Right-aligned primary CTA, period picker, or summary strip. */
  actions?: ReactNode;
  /** Optional id for the h1 (e.g. focus target after closing a dialog). */
  headingId?: string;
  /** Omit bottom margin when a full-bleed toolbar or detail header sits directly underneath. */
  flush?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
        flush ? '-mx-4 border-b border-line px-4 pb-4 sm:-mx-7 sm:px-7 print:mx-0 print:border-0 print:px-0' : 'mb-4',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {icon && <span aria-hidden className="inline-flex shrink-0 text-brand-strong [&>svg]:size-4">{icon}</span>}
        {typeof title === 'string' ? (
          <h1
            id={headingId}
            tabIndex={headingId ? -1 : undefined}
            className="text-lg font-semibold tracking-tight text-ink outline-none"
          >
            {title}
          </h1>
        ) : (
          title
        )}
        {subtitle && (
          <p className="w-full text-[13px] text-ink-2">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * Full-bleed wrapper inside AppFrame's `<main>` for edge-to-edge toolbars and data tables.
 */
export function FullBleed({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('-mx-4 sm:-mx-7 print:mx-0', className)}>{children}</div>;
}
