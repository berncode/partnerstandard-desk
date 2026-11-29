import type { ReactNode } from 'react';
import { ScrollToHash } from './scroll-to-hash';

/**
 * One panel of Settings: a region named by its heading. The section carries `id`, so a link such as `/settings#crm`
 * (the Deals page's "Match the partners", the key line's Settings) lands on it (final review, C3), also when the panel
 * streams in after the link has landed (`ScrollToHash`); `scroll-mt` keeps its heading clear of the top of the window.
 */
export function Panel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-4 rounded-xl border border-line bg-surface p-4">
      <h2 id={`${id}-heading`} className="text-[15px] font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
      <ScrollToHash id={id} />
    </section>
  );
}
