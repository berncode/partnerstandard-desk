// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import Link from 'next/link';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './page-header';

describe('PageHeader', () => {
  it('renders a string title as an h1 with optional subtitle and actions', () => {
    render(
      <PageHeader
        title="Partners"
        subtitle="Every company you work with."
        actions={<button type="button">Add partner</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Partners' })).toBeInTheDocument();
    expect(screen.getByText('Every company you work with.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add partner' })).toBeInTheDocument();
  });

  it('forwards headingId onto the h1 so dialogs can restore focus to it', () => {
    render(<PageHeader title="Deals" headingId="deals-heading" />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Deals' });
    expect(heading).toHaveAttribute('id', 'deals-heading');
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('renders custom left-side nodes without wrapping in an extra h1', () => {
    render(<PageHeader title={<Link href="/partners">Back to partners</Link>} />);
    expect(screen.getByRole('link', { name: 'Back to partners' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});
