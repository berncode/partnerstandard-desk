// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';
import { SidePanel, SidePanelContent } from './side-panel';

const panel = (onOpenChange = vi.fn()) => (
  <SidePanel open onOpenChange={onOpenChange}>
    <SidePanelContent title="Twenty" description="Desk reads the deals"><p>Body</p></SidePanelContent>
  </SidePanel>
);

describe('SidePanel', () => {
  it('is a dialog named by its title, with the description, and closes with Close', async () => {
    const spy = vi.fn();
    render(panel(spy));
    expect(screen.getByRole('dialog', { name: 'Twenty' })).toHaveAccessibleDescription('Desk reads the deals');
    await userEvent.setup().click(screen.getByRole('button', { name: COPY.CLOSE }));
    expect(spy).toHaveBeenCalledWith(false);
  });

  it('sits on the right, full width on a phone and at most 560 px wide', () => {
    render(panel());
    const cls = screen.getByRole('dialog').className;
    expect(cls).toMatch(/right-0/);
    expect(cls).toMatch(/w-full/);
    expect(cls).toMatch(/sm:max-w-\[560px\]/);
  });

  it('keeps a nested dialog working: a confirm opened inside does not close the side panel', async () => {
    const outer = vi.fn();
    const onConfirm = vi.fn();
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <SidePanel open onOpenChange={outer}>
          <SidePanelContent title="Twenty">
            <button onClick={() => setOpen(true)}>Remove</button>
            <ConfirmDialog open={open} onOpenChange={setOpen} title="Remove it?" text="Gone." action="Yes, remove" onConfirm={onConfirm} />
          </SidePanelContent>
        </SidePanel>
      );
    }
    render(<Host />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(onConfirm).toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
  });
});
