// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BoardColumn, LayoutSwitch } from './board';

describe('BoardColumn', () => {
  it('shows its title as a heading, its count and its cards', () => {
    render(<BoardColumn title="Demo" count={2}><li>One</li><li>Two</li></BoardColumn>);
    expect(screen.getByRole('heading', { name: 'Demo' })).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
  it('an empty column says None and is hidden on a phone', () => {
    render(<BoardColumn title="Demo" count={0}>{null}</BoardColumn>);
    expect(screen.getByText(COPY.BOARD_EMPTY_COLUMN)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Demo', hidden: true }).className).toContain('hidden md:block');
  });
});

describe('LayoutSwitch', () => {
  it('is a group with List and Board, marks the current one and reports a pick', async () => {
    const onChange = vi.fn();
    render(<LayoutSwitch layout="list" onChange={onChange} />);
    expect(screen.getByRole('group', { name: COPY.LAYOUT_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: COPY.LAYOUT_LIST })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: COPY.LAYOUT_BOARD })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: COPY.LAYOUT_BOARD }));
    expect(onChange).toHaveBeenCalledWith('board');
  });
});
