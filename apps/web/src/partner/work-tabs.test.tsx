// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PARTNER_TABS, PARTNER_TAB_LABELS, type PartnerTab } from './partner-model';
import { WorkTabs } from './work-tabs';

const panels = Object.fromEntries(PARTNER_TABS.map((tab) => [tab, <p key={tab}>Panel {tab}</p>])) as Record<PartnerTab, React.ReactNode>;
const show = () => {
  const onValueChange = vi.fn();
  render(<WorkTabs tabs={[...PARTNER_TABS]} value="deals" onValueChange={onValueChange} waiting={0}>{panels}</WorkTabs>);
  return onValueChange;
};

describe('the work tabs', () => {
  it('lists one tab per entry, in order, named for the parts of this partner type', () => {
    render(<WorkTabs tabs={['recruitment', 'cases', 'deals']} value="cases" onValueChange={vi.fn()} waiting={0}>{panels}</WorkTabs>);
    const list = screen.getByRole('tablist', { name: COPY.PARTNER_PARTS });
    expect(list).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(
      ['recruitment', 'cases', 'deals'].map((key) => PARTNER_TAB_LABELS[key as PartnerTab]),
    );
  });

  it('mounts only the open tab’s panel', () => {
    show();
    expect(screen.getByText('Panel deals')).toBeInTheDocument();
    expect(screen.queryByText('Panel plan')).toBeNull();
    expect(screen.queryByText('Panel recruitment')).toBeNull();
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

  it('shows no count when nothing waits', () => {
    show();
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment }).textContent).toBe(PARTNER_TAB_LABELS.recruitment);
  });
});
