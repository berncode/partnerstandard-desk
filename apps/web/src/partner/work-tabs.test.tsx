// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PARTNER_TABS, PARTNER_TAB_LABELS, type PartnerTab } from './partner-model';
import { WorkTabs } from './work-tabs';

const panels = Object.fromEntries(PARTNER_TABS.map((tab) => [tab, <p key={tab}>Panel {tab}</p>])) as Record<PartnerTab, React.ReactNode>;
const show = () => {
  const onValueChange = vi.fn();
  render(<WorkTabs tabs={[...PARTNER_TABS]} value="deals" onValueChange={onValueChange} waiting={0}>{panels}</WorkTabs>);
  return onValueChange;
};

/** A panel with a text box whose text lives only in its own state, as a call being written does. */
function Notes({ tab }: { tab: PartnerTab }) {
  const [text, setText] = useState('');
  return (
    <div>
      <p>Panel {tab}</p>
      <label>Notes {tab}<textarea value={text} onChange={(e) => setText(e.target.value)} /></label>
    </div>
  );
}
const notes = Object.fromEntries(PARTNER_TABS.map((tab) => [tab, <Notes key={tab} tab={tab} />])) as Record<PartnerTab, React.ReactNode>;
/** The tabs with the open one in state, as the page keeps it in the address. */
function Switching() {
  const [value, setValue] = useState<PartnerTab>('deals');
  return <WorkTabs tabs={[...PARTNER_TABS]} value={value} onValueChange={setValue} waiting={0}>{notes}</WorkTabs>;
}

describe('the work tabs', () => {
  it('lists one tab per entry, in order, named for the parts of this partner type', () => {
    render(<WorkTabs tabs={['recruitment', 'cases', 'deals']} value="cases" onValueChange={vi.fn()} waiting={0}>{panels}</WorkTabs>);
    const list = screen.getByRole('tablist', { name: COPY.PARTNER_PARTS });
    expect(list).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(
      ['recruitment', 'cases', 'deals'].map((key) => PARTNER_TAB_LABELS[key as PartnerTab]),
    );
  });

  it('a tab never opened is not in the page', () => {
    show();
    expect(screen.getByText('Panel deals')).toBeInTheDocument();
    expect(screen.queryByText('Panel plan')).toBeNull();
    expect(screen.queryByText('Panel recruitment')).toBeNull();
  });

  it('a tab opened once keeps its typed text after another tab opens and it is opened again', async () => {
    const user = userEvent.setup();
    render(<Switching />);
    await user.type(screen.getByRole('textbox', { name: 'Notes deals' }), 'Met at the summit');
    await user.click(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.cases }));
    expect(screen.getByRole('textbox', { name: 'Notes cases' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.deals }));
    expect(screen.getByRole('textbox', { name: 'Notes deals' })).toHaveValue('Met at the summit');
  });

  it('the hidden panel is not visible and not in the accessibility tree', async () => {
    const user = userEvent.setup();
    render(<Switching />);
    await user.type(screen.getByRole('textbox', { name: 'Notes deals' }), 'Met at the summit');
    await user.click(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.cases }));
    // Kept in the page, with what was typed, but hidden.
    const kept = screen.getByText('Panel deals');
    expect(kept).not.toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Notes deals' })).toBeNull();
    expect(screen.getAllByRole('tabpanel')).toEqual([screen.getByRole('tabpanel', { name: PARTNER_TAB_LABELS.cases })]);
    expect(screen.getByRole('textbox', { name: 'Notes cases' })).toBeVisible();
  });

  it('tells which tab was clicked', async () => {
    const onValueChange = show();
    await userEvent.setup().click(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.cases }));
    expect(onValueChange).toHaveBeenCalledWith('cases');
  });

  it('puts the count of waiting proposals on Recruitment, read with its name', () => {
    render(<WorkTabs tabs={[...PARTNER_TABS]} value="deals" onValueChange={vi.fn()} waiting={1}>{panels}</WorkTabs>);
    const tab = screen.getByRole('tab', { name: new RegExp(COPY.PARTNER_TAB_WAITING(1)) });
    expect(tab).toHaveTextContent(PARTNER_TAB_LABELS.recruitment);
    expect(tab).toHaveTextContent('1');
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.deals })).toBeInTheDocument();
  });

  it('shows the count as the sidebar does: the number hidden from screen readers, the words from copy read instead, nothing added', () => {
    render(<WorkTabs tabs={[...PARTNER_TABS]} value="deals" onValueChange={vi.fn()} waiting={2}>{panels}</WorkTabs>);
    const tab = screen.getByRole('tab', { name: new RegExp(COPY.PARTNER_TAB_WAITING(2)) });
    const number = within(tab).getByText('2');
    expect(number).toHaveAttribute('aria-hidden');
    expect(number.parentElement).toHaveTextContent(`2${COPY.PARTNER_TAB_WAITING(2)}`);
    expect(tab.textContent).toBe(`${PARTNER_TAB_LABELS.recruitment}2${COPY.PARTNER_TAB_WAITING(2)}`);
  });

  it('shows no count when nothing waits', () => {
    show();
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment }).textContent).toBe(PARTNER_TAB_LABELS.recruitment);
  });
});
