'use client';

import { COPY } from '@partner-desk/copy';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Dialog, DialogContent } from '@/ui/dialog';
import { PAGE_GROUPS } from './nav-parts';

const noSubscribe = () => () => {};
const appleKeyboard = () => /Mac|iPhone|iPad|iPod/i.test(navigator.platform);

/** The landing sample shows the same control, without a shortcut listener or a dialog. */
export function FindButton({ onOpen }: { onOpen?: (trigger: HTMLButtonElement) => void }) {
  const apple = useSyncExternalStore(noSubscribe, appleKeyboard, () => false);
  return (
    <button
      type="button" disabled={!onOpen} onClick={(event) => onOpen?.(event.currentTarget)} title={COPY.NAV_FIND_PAGE}
      aria-label={COPY.NAV_FIND_PAGE} aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k"
      className="flex min-h-11 w-full shrink-0 items-center gap-2 rounded-md border border-navigation-line bg-surface px-2 text-sm text-ink-2 shadow-xs outline-none enabled:hover:border-line-strong enabled:hover:text-ink focus-visible:desk-focus md:min-h-8 group-data-[collapsed=true]:justify-center group-data-[collapsed=true]:px-0"
    >
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="truncate group-data-[collapsed=true]:hidden">{COPY.NAV_FIND_PAGE}</span>
      <kbd aria-hidden className="ml-auto font-sans text-xs text-ink-3 max-md:hidden group-data-[collapsed=true]:hidden">
        {apple ? COPY.NAV_SHORTCUT_MAC : COPY.NAV_SHORTCUT}
      </kbd>
    </button>
  );
}

/** A single dialog and shortcut for both the desktop rail and the phone panel. */
export function usePageFinder(pathname: string) {
  const [opened, setOpened] = useState<{ path: string; from: Element | null } | null>(null);
  if (opened && opened.path !== pathname) setOpened(null);
  const open = (from: HTMLButtonElement) => setOpened({ path: pathname, from });
  const close = useCallback(() => setOpened(null), []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey
        || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // Opening search blurs an inline editor, which can commit or discard its draft.
      const target = event.target;
      if (target instanceof HTMLElement && !target.closest('[data-page-finder]')
        && (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))) return;
      if (document.querySelector('[role="alertdialog"], [role="menu"], [role="dialog"]:not([data-desk-menu],[data-page-finder])')) return;
      event.preventDefault();
      if (!event.repeat) {
        const from = document.activeElement;
        setOpened((current) => current?.path === pathname ? null : { path: pathname, from });
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [pathname]);
  return { open, close, active: opened };
}

export function PageFinder({ from, close, onNavigate }: {
  from: Element | null;
  close: () => void;
  onNavigate: () => void;
}) {
  const router = useRouter();
  // Mounted only when opened. Refocusing a tab after Back can activate it and erase Forward.
  const [openedAt] = useState(() => window.location.href);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent data-page-finder="" title={COPY.NAV_FIND_PAGE} description={COPY.NAV_SEARCH_HELP}
        className="max-h-[85dvh] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (window.location.href === openedAt && from instanceof HTMLElement && from.isConnected) {
            from.focus({ preventScroll: true });
          }
        }}
      >
        <Command label={COPY.NAV_FIND_PAGE} loop vimBindings={false} className="mt-3">
          <div className="flex items-center gap-2 rounded-md border border-line-strong bg-surface px-2.5 focus-within:desk-focus">
            <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
            <Command.Input placeholder={COPY.NAV_FIND_PAGE} className="h-10 w-full min-w-0 bg-transparent text-base outline-none md:text-sm" />
          </div>
          <Command.List className="mt-2 max-h-[min(50dvh,24rem)] overflow-y-auto overscroll-contain p-1">
            <Command.Empty className="py-6 text-center text-sm text-ink-2">{COPY.NAV_NO_PAGES}</Command.Empty>
            {PAGE_GROUPS.map(({ label, items }) => (
              <Command.Group key={label} heading={label} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-2">
                {items.map(({ label, href, Icon }) => (
                  <Command.Item
                    key={href} value={label} keywords={href === '/plans' ? ['MAP'] : undefined}
                    onSelect={() => { close(); onNavigate(); router.push(href); }}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm aria-selected:bg-brand-soft aria-selected:text-brand-strong md:min-h-9"
                  >
                    <Icon aria-hidden className="size-4" />
                    {label}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
