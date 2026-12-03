'use client';

import { COPY } from '@partner-desk/copy';
import { X } from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const SidePanel = RadixDialog.Root;

/**
 * A panel from the right edge, full height: a header that stays put (title, description, close) and a body that scrolls.
 * Same overlay, title rule and close button as `DialogContent`.
 * [builder's call] Full width on a phone, 560 px from `sm` up; if wrong, a tool's form is a little narrow or wide.
 */
export function SidePanelContent({ title, description, className, children, ...props }: ComponentProps<typeof RadixDialog.Content> & { title: string; description?: string }) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
      <RadixDialog.Content
        className={cn('fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l border-line-strong bg-surface text-[13px] text-ink shadow-lg sm:max-w-[560px]', className)}
        {...props}
      >
        <div className="relative shrink-0 border-b border-line px-4 py-3 pr-11">
          <RadixDialog.Title className="text-[14px] font-semibold tracking-[-0.01em]">{title}</RadixDialog.Title>
          <RadixDialog.Description className={description ? 'mt-1 text-[12.5px] text-ink-2' : 'sr-only'}>{description ?? title}</RadixDialog.Description>
          <RadixDialog.Close aria-label={COPY.CLOSE} className="absolute right-3 top-3 rounded-md p-1 text-ink-3 outline-none hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-brand">
            <X className="h-3.5 w-3.5" aria-hidden />
          </RadixDialog.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}
