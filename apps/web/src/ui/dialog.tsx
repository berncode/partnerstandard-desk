'use client';

import { COPY } from '@partner-desk/copy';
import { X } from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const Dialog = RadixDialog.Root;
export const DialogTrigger = RadixDialog.Trigger;

/** A centered modal with a title (its accessible name), an optional description and a close button. */
export function DialogContent({ title, description, className, children, ...props }: ComponentProps<typeof RadixDialog.Content> & { title: string; description?: string }) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
      <RadixDialog.Content
        className={cn('fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line-strong bg-surface p-4 text-[13px] text-ink shadow-lg', className)}
        {...props}
      >
        <RadixDialog.Title className="pr-8 text-[14px] font-semibold tracking-[-0.01em]">{title}</RadixDialog.Title>
        <RadixDialog.Description className={description ? 'mt-1 text-[12.5px] text-ink-2' : 'sr-only'}>{description ?? title}</RadixDialog.Description>
        {children}
        <RadixDialog.Close aria-label={COPY.CLOSE} className="absolute right-3 top-3 rounded-md p-1 text-ink-3 outline-none hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-brand">
          <X className="h-3.5 w-3.5" aria-hidden />
        </RadixDialog.Close>
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}
