// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignInForm } from './sign-in-form';

describe('SignInForm', () => {
  it('has the field "Work email" and the button "Send me a link"', () => {
    render(<SignInForm onRequest={vi.fn()} />);
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send me a link' })).toBeInTheDocument();
  });

  it('shows the server’s answer as it is', async () => {
    const onRequest = vi.fn(async () => ({ ok: true, message: COPY.PARTNER_RELINK_SENT }));
    const user = userEvent.setup();
    render(<SignInForm onRequest={onRequest} />);
    await user.type(screen.getByLabelText('Work email'), 'lena@example.com');
    await user.click(screen.getByRole('button', { name: 'Send me a link' }));
    expect(onRequest).toHaveBeenCalledWith('lena@example.com');
    expect(await screen.findByRole('status')).toHaveTextContent(COPY.PARTNER_RELINK_SENT);
  });

  it('shows a refusal as an alert', async () => {
    const onRequest = vi.fn(async () => ({ ok: false, message: COPY.PARTNER_RELINK_NO_MAIL }));
    const user = userEvent.setup();
    render(<SignInForm onRequest={onRequest} />);
    await user.type(screen.getByLabelText('Work email'), 'lena@example.com');
    await user.click(screen.getByRole('button', { name: 'Send me a link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.PARTNER_RELINK_NO_MAIL);
  });

  it('says something went wrong when the request fails', async () => {
    const onRequest = vi.fn(async () => { throw new Error('down'); });
    const user = userEvent.setup();
    render(<SignInForm onRequest={onRequest} />);
    await user.type(screen.getByLabelText('Work email'), 'lena@example.com');
    await user.click(screen.getByRole('button', { name: 'Send me a link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.SOMETHING_WRONG);
  });
});
