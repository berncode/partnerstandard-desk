import { Building2 } from 'lucide-react';
import type { ReactNode } from 'react';

/** The initial and name arrive together in the sidebar's streamed company slot. */
export function CompanyLabel({ name, children }: { name?: string; children?: ReactNode }) {
  const initial = name && Array.from(name.trim())[0];
  return (
    <>
      <span aria-hidden className="row-span-2 mr-2 flex size-8 items-center justify-center self-center rounded-md bg-ink text-sm font-semibold text-canvas uppercase">
        {initial || <Building2 className="size-4" />}
      </span>
      <span data-testid="company-name" title={name} className="block truncate text-sm leading-5 font-semibold text-ink">
        {name || children}
      </span>
    </>
  );
}
