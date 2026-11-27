import type { Actor, Deps } from '@partner-desk/commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const commands = vi.hoisted(() => ({ countProposals: vi.fn(), countWaitingRegistrations: vi.fn() }));
vi.mock('@partner-desk/commands', () => commands);

const { countWaiting } = await import('./waiting-count');
const deps = {} as Deps;
const actor = {} as Actor;
const ok = (total: number) => ({ ok: true as const, value: { total } });

beforeEach(() => {
  commands.countProposals.mockReset();
  commands.countWaitingRegistrations.mockReset();
});

describe('countWaiting: what the sidebar shows beside This week', () => {
  it('adds the waiting registrations to the waiting proposals', async () => {
    commands.countProposals.mockResolvedValue(ok(2));
    commands.countWaitingRegistrations.mockResolvedValue(ok(1));
    expect(await countWaiting(deps, actor)).toBe(3);
  });

  it('still shows the proposals when the registrations cannot be read (a refusal or a throw)', async () => {
    commands.countProposals.mockResolvedValue(ok(2));
    commands.countWaitingRegistrations.mockResolvedValue({ ok: false, error: 'unavailable', message: 'No.' });
    expect(await countWaiting(deps, actor)).toBe(2);
    commands.countWaitingRegistrations.mockRejectedValue(new Error('down'));
    expect(await countWaiting(deps, actor)).toBe(2);
  });

  it('still shows the registrations when the proposals cannot be read, and nothing when neither can', async () => {
    commands.countProposals.mockRejectedValue(new Error('down'));
    commands.countWaitingRegistrations.mockResolvedValue(ok(1));
    expect(await countWaiting(deps, actor)).toBe(1);
    commands.countWaitingRegistrations.mockRejectedValue(new Error('down'));
    expect(await countWaiting(deps, actor)).toBeNull();
  });

  it('reads the two counts together, not one after the other', async () => {
    const order: string[] = [];
    commands.countProposals.mockImplementation(async () => { order.push('proposals'); await Promise.resolve(); order.push('proposals done'); return ok(1); });
    commands.countWaitingRegistrations.mockImplementation(async () => { order.push('registrations'); return ok(1); });
    await countWaiting(deps, actor);
    expect(order.slice(0, 2)).toEqual(['proposals', 'registrations']);
  });
});
