// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentsUnavailable, ConnectorAddress, waitingFact } from './agents-panel';

afterEach(cleanup);

describe('ConnectorAddress', () => {
  it('shows the address to copy, with no line of its own: the assistant’s panel says what to do with it (R7)', () => {
    render(<ConnectorAddress connectorUrl="https://desk.example.com/mcp" />);
    expect(screen.getByText('https://desk.example.com/mcp')).toBeTruthy();
    expect(screen.getByText(COPY.AGENTS_ADDRESS)).toBeTruthy();
    expect(screen.getByRole('button', { name: COPY.AGENTS_COPY_ADDRESS })).toBeTruthy();
    expect(screen.queryByText('Add this address to Claude, ChatGPT or another AI assistant as a connector.')).toBeNull();
  });

  it('without an https address, says connectors need one instead of showing an address', () => {
    render(<ConnectorAddress connectorUrl={null} />);
    expect(screen.getByText(COPY.AGENTS_CONNECT_NEEDS_HTTPS)).toBeTruthy();
    expect(screen.queryByRole('button', { name: COPY.AGENTS_COPY_ADDRESS })).toBeNull();
  });
});

describe('AgentsUnavailable', () => {
  it('says in one line that the lists couldn’t be read', () => {
    render(<AgentsUnavailable />);
    expect(screen.getByRole('status').textContent).toBe(COPY.AGENTS_LOAD_FAILED);
  });
});

describe('waitingFact', () => {
  it('counts an agent’s proposals that wait, and says nothing for none or an unknown agent', () => {
    const waiting = { 'app:Claude': 2, 'key:ak_2': 1 };
    expect(waitingFact(waiting, 'app:Claude')).toEqual(['2 proposals waiting']);
    expect(waitingFact(waiting, 'key:ak_2')).toEqual(['1 proposal waiting']);
    expect(waitingFact(waiting, 'key:ak_1')).toEqual([]);
    expect(waitingFact(waiting, undefined)).toEqual([]);
  });
});
