// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DealsCrm } from './crm-info';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const { CrmFreshness, FRESH_FOR_MS } = await import('./crm-freshness');

const NOW = '2026-11-27T09:30:00.000Z';
const crm = (over: Partial<DealsCrm> = {}): Pick<DealsCrm, 'name' | 'status' | 'matched' | 'lastReadAt' | 'timeZone'> => ({
  name: 'Twenty', status: 'active', matched: true, lastReadAt: '2026-11-27T09:29:00.000Z', timeZone: 'Europe/Berlin', ...over,
});
const ok = () => ({ ok: true as const, changed: 1, more: false });

function show(over: Partial<DealsCrm> = {}, props: { canRead?: boolean; read?: () => Promise<unknown>; onRead?: () => void } = {}) {
  const read = vi.fn(props.read ?? (async () => ok()));
  const onRead = vi.fn(props.onRead ?? (() => undefined));
  render(<CrmFreshness crm={crm(over)} canRead={props.canRead ?? true} read={read as never} onRead={onRead} />);
  return { read, onRead };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  toast.error.mockClear();
  toast.success.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('CrmFreshness', () => {
  it('says where the stages and values come from and when it was last read, in the owner’s time zone', () => {
    show({ lastReadAt: '2026-11-27T09:29:00.000Z', timeZone: 'Europe/Berlin' });
    expect(screen.getByText('Stages and values come from Twenty, last read 27 Nov, 10:29.')).toBeInTheDocument();
  });

  it('shows the time in another zone when the owner picked one', () => {
    show({ lastReadAt: '2026-11-27T09:29:00.000Z', timeZone: 'Asia/Tokyo' });
    expect(screen.getByText('Stages and values come from Twenty, last read 27 Nov, 18:29.')).toBeInTheDocument();
  });

  it('says it was not read yet, and reads once in the background', async () => {
    const { read, onRead } = show({ lastReadAt: null });
    expect(screen.getByText(COPY.CRM_NOT_READ('Twenty'))).toBeInTheDocument();
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads once, and then refreshes the page, when the last read is older than 2 minutes', async () => {
    const { read, onRead } = show({ lastReadAt: new Date(Date.parse(NOW) - FRESH_FOR_MS - 1000).toISOString() });
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(read).toHaveBeenCalledTimes(1);
    // The read on opening never asks for the CRM's totals: only the button does (Ruling Q).
    expect(read).toHaveBeenCalledWith();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('does not read when the last read is newer than 2 minutes', () => {
    const { read } = show({ lastReadAt: new Date(Date.parse(NOW) - 60_000).toISOString() });
    expect(read).not.toHaveBeenCalled();
  });

  it('connected but not matched: says to finish on Integrations with a link there, and has no Read now', () => {
    const { read } = show({ matched: false, lastReadAt: null });
    expect(screen.getByText(COPY.CRM_FINISH('Twenty'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(screen.queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
    expect(screen.queryByText(/Stages and values come from/)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('does not read before the stages are matched, or for someone who may not', () => {
    const before = show({ lastReadAt: null, matched: false });
    expect(before.read).not.toHaveBeenCalled();
    cleanup();
    const viewer = show({ lastReadAt: null }, { canRead: false });
    expect(viewer.read).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
  });

  it('reads on Read now, says so, and refreshes the page', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { read, onRead } = show();
    await user.click(screen.getByRole('button', { name: COPY.CRM_READ_NOW }));
    expect(read).toHaveBeenCalledTimes(1);
    // A person pressed it: the CRM's totals are read too (Ruling Q).
    expect(read).toHaveBeenCalledWith({ totals: true });
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith(COPY.CRM_READ_DONE);
  });

  it('says why a read failed, in the CRM’s own words from the command, and leaves the page as it is', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { onRead } = show({}, { read: async () => ({ ok: false, error: 'unavailable', message: COPY.CRM_TOO_SLOW('Twenty') }) });
    await user.click(screen.getByRole('button', { name: COPY.CRM_READ_NOW }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.CRM_TOO_SLOW('Twenty')));
    expect(onRead).not.toHaveBeenCalled();
  });

  it('a refused key shows the key line and a link to Integrations in place of the time, and reads nothing', () => {
    const { read } = show({ status: 'needs_key', lastReadAt: null });
    expect(screen.getByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(screen.queryByText(/Stages and values come from/)).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
