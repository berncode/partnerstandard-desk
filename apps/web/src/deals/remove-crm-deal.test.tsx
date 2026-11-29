// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RemoveCrmDeal } from './remove-crm-deal';

type Props = Parameters<typeof RemoveCrmDeal>[0];

function ask(over: Partial<Props> = {}) {
  const onAnswer = vi.fn();
  const onCancel = vi.fn();
  render(<RemoveCrmDeal deal={{ name: 'Northwind rollout', customer: 'Northwind' }} crm="Twenty" made={false} onAnswer={onAnswer} onCancel={onCancel} {...over} />);
  return { onAnswer, onCancel, user: userEvent.setup() };
}
const dialog = (deal = 'Northwind rollout') => screen.getByRole('dialog', { name: COPY.REMOVE_CRM_TITLE(deal) });

describe('RemoveCrmDeal: the question on Remove for a deal in Twenty (the owner, 2026-11-29)', () => {
  it('asks by the deal’s name, says deleting moves it to the trash, and offers both answers and Cancel', () => {
    ask();
    const asked = dialog();
    expect(asked).toHaveTextContent(COPY.REMOVE_CRM_TRASH('Twenty'));
    expect(asked).not.toHaveTextContent(COPY.REMOVE_CRM_MADE('Twenty'));
    expect(within(asked).getByRole('button', { name: COPY.REMOVE_CRM_DELETE('Twenty') })).toBeEnabled();
    expect(within(asked).getByRole('button', { name: COPY.REMOVE_CRM_KEEP('Twenty') })).toBeEnabled();
    expect(within(asked).getByRole('button', { name: COPY.CANCEL })).toBeEnabled();
  });

  it('names the customer when the deal has no name', () => {
    ask({ deal: { name: '', customer: 'Northwind' } });
    expect(dialog('Northwind')).toBeInTheDocument();
  });

  it('says PartnerStandard Desk added the deal to Twenty, for a deal it added', () => {
    ask({ made: true });
    expect(dialog()).toHaveTextContent(COPY.REMOVE_CRM_MADE('Twenty'));
  });

  it('picks neither answer for the person: Cancel has the focus when it opens', () => {
    ask();
    expect(within(dialog()).getByRole('button', { name: COPY.CANCEL })).toHaveFocus();
  });

  it('answers delete or keep with the button pressed', async () => {
    const { onAnswer, user } = ask();
    await user.click(screen.getByRole('button', { name: COPY.REMOVE_CRM_DELETE('Twenty') }));
    expect(onAnswer).toHaveBeenLastCalledWith('delete');
    await user.click(screen.getByRole('button', { name: COPY.REMOVE_CRM_KEEP('Twenty') }));
    expect(onAnswer).toHaveBeenLastCalledWith('keep');
    expect(onAnswer).toHaveBeenCalledTimes(2);
  });

  it('Cancel answers nothing', async () => {
    const { onAnswer, onCancel, user } = ask();
    await user.click(screen.getByRole('button', { name: COPY.CANCEL }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('while the answer is on its way, neither can be pressed again and it doesn’t close', async () => {
    const { onAnswer, onCancel, user } = ask({ busy: true });
    for (const name of [COPY.REMOVE_CRM_DELETE('Twenty'), COPY.REMOVE_CRM_KEEP('Twenty'), COPY.CANCEL]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    await user.keyboard('{Escape}');
    expect(onCancel).not.toHaveBeenCalled();
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('shows nothing without a deal to ask about', () => {
    ask({ deal: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
