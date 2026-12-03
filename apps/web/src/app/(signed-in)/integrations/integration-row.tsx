import { COPY } from '@partner-desk/copy';
import { buttonVariants } from '@/ui/button';
import { Chip } from '@/ui/chip';
import { cn } from '@/ui/cn';
import { IntegrationLogo, type LogoName } from './integration-logo';
import type { RowId, RowStatus } from './integrations-model';

/**
 * One tool on the Integrations page: its logo, its name over one full sentence (it wraps, never cut), its status and
 * its action. The action is the row's one button, stretched over the whole row, so a click anywhere on it opens the
 * tool's side panel; its name says which tool ("Connect Twenty"). On a phone the status and the action wrap under the
 * text. `id` is the row's own: a link to `/integrations#<id>` opens it.
 */
export function IntegrationRow({ id, logo, name, text, status, action, onOpen }: {
  id: RowId; logo: LogoName; name: string; text: string; status: RowStatus | null; action: string; onOpen: () => void;
}) {
  return (
    <li id={id} className="relative flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5 hover:bg-surface-2">
      <IntegrationLogo logo={logo} />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-[13.5px] font-semibold text-ink">{name}</p>
        <p className="text-[12.5px] leading-snug text-ink-2">{text}</p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-3">
        {status && <Chip tone={status.tone}>{status.text}</Chip>}
        <button type="button" aria-label={COPY.INTEGRATION_ACTION_NAMED(action, name)} onClick={onOpen}
          className={cn(buttonVariants({ variant: 'secondary', size: 'xs' }), 'min-w-16 after:absolute after:inset-0')}>
          {action}
        </button>
      </div>
    </li>
  );
}
