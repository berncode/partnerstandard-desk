// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtherCrm } from './other-crm';

afterEach(cleanup);

describe('OtherCrm', () => {
  it('names the connected CRM and opens it', async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(<OtherCrm connected="hubspot" onOpen={onOpen} />);
    expect(screen.getByText('PartnerStandard Desk connects one CRM at a time. HubSpot is connected now.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Open HubSpot' }));
    expect(onOpen).toHaveBeenCalled();
  });
});
