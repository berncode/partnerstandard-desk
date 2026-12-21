import type { ReactNode } from 'react';
import { cn } from './cn';

/**
 * The unified 44px top bar of a signed-in page, aligned pixel-for-pixel with the sidebar header.
 * Stretches edge-to-edge across `<main>` via negative margins matching AppFrame's padding.
 */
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
  /** Quiet inline explanation shown beside the title on wider viewports. */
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
        '-mx-4 -mt-5 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-canvas px-4 py-1.5 sm:-mx-7 sm:px-7 print:mx-0 print:mt-0 print:border-0 print:px-0',
        flush ? 'mb-0' : 'mb-5',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {icon && <span aria-hidden className="inline-flex shrink-0 text-brand-strong [&>svg]:size-4">{icon}</span>}
        {typeof title === 'string' ? (
          <h1
            id={headingId}
            tabIndex={headingId ? -1 : undefined}
            className="truncate text-[15px] font-semibold tracking-[-0.015em] text-ink outline-none"
          >
            {title}
          </h1>
        ) : (
          title
        )}
        {subtitle && (
          <p className="text-[13px] text-ink-3">{subtitle}</p>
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
