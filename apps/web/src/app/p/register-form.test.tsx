// @vitest-environment jsdom
import type { MyRegistration } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOf, registration } from './fixtures';
import { RegisterForm, type RegisterDeal } from './register-form';

const nav = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));

const two = pageOf({
  partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: null }],
});
let onRegister: ReturnType<typeof vi.fn<RegisterDeal>>;
let onRegistered: ReturnType<typeof vi.fn<(registration: MyRegistration) => void>>;
beforeEach(() => {
  nav.refresh.mockReset();
  nav.replace.mockReset();
  onRegister = vi.fn<RegisterDeal>(async () => ({ ok: true, registration: registration() }));
  onRegistered = vi.fn<(registration: MyRegistration) => void>();
});
const show = (page = pageOf()) => render(<RegisterForm page={page} onRegister={onRegister} onRegistered={onRegistered} />);
const fill = async (user: ReturnType<typeof userEvent.setup>, over: Partial<Record<'Customer' | 'Customer website' | 'Deal' | 'Value' | 'What you have done so far', string>> = {}) => {
  const values = { Customer: 'Northwind', 'Customer website': 'northwind.example', Deal: 'Support plan', Value: '12,000', 'What you have done so far': 'Two calls with their IT lead.', ...over };
  for (const [label, text] of Object.entries(values)) if (text !== '') await user.type(screen.getByRole('textbox', { name: label }), text);
};

describe('the form', () => {
  it('has exactly the design’s fields, the hints and Register', () => {
    show();
    for (const label of ['Customer', 'Customer website', 'Deal', 'Value', 'What you have done so far']) expect(screen.getByRole('textbox', { name: label })).toBeInTheDocument();
    expect(screen.getByText('A short name, like the product or the project.')).toBeInTheDocument();
    expect(screen.getByText('One or two lines: who you spoke to and what happens next.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Partnership')).toBeNull();
    expect(screen.getAllByRole('textbox')).toHaveLength(5);
  });

  it('with two signed types asks which partnership, and sends the one picked', async () => {
    const user = userEvent.setup();
    show(two);
    const select = screen.getByLabelText('Partnership');
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Reseller', 'Referral Partner']);
    await user.selectOptions(select, 'p_ref001');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).toHaveBeenCalledWith(expect.objectContaining({ partnerId: 'p_ref001' }));
  });

  it('only a type that can register is offered', () => {
    show(pageOf({ partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: 'ended' }] }));
    expect(screen.queryByLabelText('Partnership')).toBeNull();
  });

  it('sends the typed values, Value 12,000 as 12000, and nothing else', async () => {
    const user = userEvent.setup();
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    await waitFor(() => expect(onRegistered).toHaveBeenCalledTimes(1));
    expect(onRegister).toHaveBeenCalledWith({
      partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Support plan', value: 12000,
      workDone: 'Two calls with their IT lead.',
    });
    expect(onRegistered).toHaveBeenCalledWith(registration());
  });

  it('an empty Value is sent as no value, an empty Deal as an empty name', async () => {
    const user = userEvent.setup();
    show();
    await fill(user, { Deal: '', Value: '' });
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).toHaveBeenCalledWith(expect.objectContaining({ name: '', value: null }));
  });

  it('after a registration the form is empty and says when to expect the answer', async () => {
    const user = userEvent.setup();
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByText('Registered. You get an answer within 48 hours.')).toBeInTheDocument();
    expect(screen.getByLabelText('Customer')).toHaveValue('');
    expect(screen.getByLabelText('What you have done so far')).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Value' })).toHaveValue('');
  });

  it('the answer time comes from the page’s rules', async () => {
    const user = userEvent.setup();
    show(pageOf({ rules: { protect: 60, extend: 15, answer: 24 } }));
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByText(COPY.REGISTER_DONE(24))).toBeInTheDocument();
  });

  it('checks the form with core before sending: each message at its field, nothing sent', async () => {
    const user = userEvent.setup();
    show();
    await user.type(screen.getByLabelText('Customer website'), 'not a site');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Customer')).toHaveAccessibleDescription('Customer is required');
    expect(screen.getByLabelText('Customer website')).toHaveAccessibleDescription(COPY.REGISTRATION_WEBSITE);
    expect(screen.getByLabelText('What you have done so far')).toHaveAccessibleDescription('What you have done so far is required');
    expect(screen.getByLabelText('Customer website')).toHaveValue('not a site');
  });

  it('a value that is not a number is said at the Value field', async () => {
    const user = userEvent.setup();
    show();
    await fill(user, { Value: 'abc' });
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Value' })).toHaveAccessibleDescription(COPY.REVIEW_NOT_A_NUMBER);
  });

  it('the command’s field errors show at their fields and what was typed stays', async () => {
    const user = userEvent.setup();
    const twice = COPY.REGISTER_TWICE('20 Nov 2026');
    onRegister.mockResolvedValueOnce({ ok: false, error: 'invalid', message: twice, fieldErrors: { customer: twice } });
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByText(twice)).toBeInTheDocument();
    expect(screen.getByLabelText('Customer')).toHaveAccessibleDescription(twice);
    expect(screen.getByLabelText('Customer')).toHaveValue('Northwind');
    expect(screen.getByLabelText('What you have done so far')).toHaveValue('Two calls with their IT lead.');
    expect(onRegistered).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a refusal with no field shows its message, and keeps what was typed', async () => {
    const user = userEvent.setup();
    onRegister.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.REGISTER_UNAVAILABLE);
    expect(screen.getByLabelText('Customer')).toHaveValue('Northwind');
  });

  it('a throwing server function says something went wrong', async () => {
    const user = userEvent.setup();
    onRegister.mockRejectedValueOnce(new Error('network'));
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.SOMETHING_WRONG);
    expect(screen.getByRole('button', { name: 'Register' })).toBeEnabled();
  });

  it('access that was turned off sends the person to the page that says so', async () => {
    const user = userEvent.setup();
    onRegister.mockResolvedValueOnce({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/p?access=off'));
  });

  it.each([['12.000'], ['1.000'], ['€12.000'], ['12.000 €']])('an unclear Value %s is refused at its field with the import’s words, and nothing is sent', async (typed) => {
    const user = userEvent.setup();
    show();
    await fill(user, { Value: typed });
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Value' })).toHaveAccessibleDescription(COPY.DEAL_IMPORT_UNCLEAR_VALUE(typed));
  });

  it('an unclear Value stays in the box as typed, so the message and the box agree, and a corrected one is sent', async () => {
    const user = userEvent.setup();
    show();
    await fill(user, { Value: '12.000' });
    await user.click(screen.getByRole('button', { name: 'Register' }));
    const box = screen.getByRole('textbox', { name: 'Value' });
    expect(box).toHaveValue('12.000');
    expect(box).toHaveAccessibleDescription(COPY.DEAL_IMPORT_UNCLEAR_VALUE('12.000'));
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(box).toHaveValue('12.000');
    expect(onRegister).not.toHaveBeenCalled();
    await user.clear(box);
    await user.type(box, '12000');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).toHaveBeenCalledWith(expect.objectContaining({ value: 12000 }));
  });

  it('12.5 is sent as 12.5', async () => {
    const user = userEvent.setup();
    show();
    await fill(user, { Value: '12.5' });
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).toHaveBeenCalledWith(expect.objectContaining({ value: 12.5 }));
  });

  it('an error of the form’s own check on a field it does not show still says something', async () => {
    const user = userEvent.setup();
    show(pageOf({ partnerTypes: [] }));
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.FIX_FIELDS);
  });

  it('an ended session reads the page again', async () => {
    const user = userEvent.setup();
    onRegister.mockResolvedValueOnce({ ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED });
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('a person whose tick was taken off while the page was open sees the message, and is not sent anywhere', async () => {
    const user = userEvent.setup();
    onRegister.mockResolvedValueOnce({ ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED });
    show();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.PARTNER_NOTHING_SHARED);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('a double click registers once: the button is off while sending', async () => {
    const user = userEvent.setup();
    let done: (v: Awaited<ReturnType<RegisterDeal>>) => void = () => {};
    onRegister.mockImplementationOnce(() => new Promise((resolve) => { done = resolve; }));
    show();
    await fill(user);
    const button = screen.getByRole('button', { name: 'Register' });
    await user.dblClick(button);
    expect(onRegister).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    done({ ok: true, registration: registration() });
    await waitFor(() => expect(button).toBeEnabled());
  });
});
