import type { ReactNode } from 'react';
import { ScrollToHash } from './scroll-to-hash';

/**
 * One panel of Settings: a region named by its heading. The section carries `id`, so a link such as `/settings#members`
 * lands on it (final review, C3), also when the panel streams in after the link has landed (`ScrollToHash`); `scroll-mt`
 * keeps its heading clear of the top of the window. The CRM's, the storage's and the agents' links go to Integrations.
 * [builder's call] The ids and `ScrollToHash` stay, though nothing in the app links to a Settings panel now: a bookmark
 * or a later link can still name one. Costs if wrong: a few lines no link uses.
 */
export function Panel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-4 rounded-lg border border-line bg-surface p-3.5">
      <h2 id={`${id}-heading`} className="border-b border-line pb-2 text-[13px] font-semibold tracking-[-0.005em] text-ink">{title}</h2>
      <div className="mt-3">{children}</div>
      <ScrollToHash id={id} />
    </section>
  );
}
