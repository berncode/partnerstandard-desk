// @vitest-environment jsdom
import { COPY, INTEGRATION_TOOLS } from '@partner-desk/copy';
import type { AgentGrant } from '@partner-desk/platform';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ThroughSheet } from './through-sheet';

afterEach(cleanup);

const tool = (id: (typeof INTEGRATION_TOOLS)[number]['id']) => INTEGRATION_TOOLS.find((t) => t.id === id)!;
const agent = (appName: string, level: AgentGrant['level']): AgentGrant => ({
  clientId: `c_${level}`, appName, level, allowedAt: '2026-11-01T09:00:00.000Z', lastUsedAt: null,
});

describe('ThroughSheet', () => {
  it('Granola: flow, two steps, step 1 done at Read and change, the prompt to copy and what leaves Desk', () => {
    render(<ThroughSheet tool={tool('granola')} agents={[agent('Claude', 'change')]} />);
    expect(screen.getByText(tool('granola').intro)).toBeTruthy();
    // The flow: the tool, your assistant, Desk.
    expect(screen.getByText('Granola')).toBeTruthy();
    expect(screen.getByText(COPY.INTEGRATION_YOUR_ASSISTANT_PILL)).toBeTruthy();
    expect(screen.getByText(COPY.APP_BADGE)).toBeTruthy();
    const steps = screen.getAllByRole('listitem');
    expect(steps).toHaveLength(2);
    expect(steps[0]).toHaveTextContent(COPY.INTEGRATION_STEP_DESK);
    expect(screen.getByText('Done: Desk is in Claude.')).toBeTruthy();
    expect(steps[1]).toHaveTextContent('Add Granola to the same assistant.');
    expect(steps[1]).toHaveTextContent(COPY.INTEGRATION_STEP_TOOL_HINT);
    expect(screen.getByText(COPY.INTEGRATION_THEN_ASK)).toBeTruthy();
    expect(screen.getByText('Update the MAP with Tallis Cloud from my Granola notes of today’s call.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeTruthy();
    expect(screen.getByText('Desk skill: Update the MAP after a meeting')).toBeTruthy();
    expect(screen.getByText(tool('granola').leaves)).toBeTruthy();
  });

  it('Orbit with a Read only assistant: says the level it needs', () => {
    render(<ThroughSheet tool={tool('orbit')} agents={[agent('Claude', 'read')]} />);
    expect(screen.getByText('This needs the level Read, change and propose: remove Desk in your assistant, add it again and pick that level.')).toBeTruthy();
    expect(screen.queryByText(/^Done:/)).toBeNull();
    expect(screen.getByText('Desk skill: Find partners with Orbit')).toBeTruthy();
  });

  it('Web search with no assistant yet: points to the assistants, and its own step has no hint', () => {
    render(<ThroughSheet tool={tool('web-search')} agents={[]} />);
    expect(screen.getByText(COPY.INTEGRATION_STEP_DESK_HOW)).toBeTruthy();
    expect(screen.getByText('Turn on web search in your assistant.')).toBeTruthy();
    expect(screen.queryByText(COPY.INTEGRATION_STEP_TOOL_HINT)).toBeNull();
    expect(screen.getByText('Desk skill: Desk check of a new partner')).toBeTruthy();
  });

  it('when the agents can’t be read, step 1 says where to add Desk', () => {
    render(<ThroughSheet tool={tool('another-crm')} agents={null} />);
    expect(screen.getByText(COPY.INTEGRATION_STEP_DESK_HOW)).toBeTruthy();
  });
});
