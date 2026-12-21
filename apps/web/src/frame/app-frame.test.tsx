// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => ({ pathname: '/partners' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname, useRouter: () => ({ push: vi.fn() }) }));

import { AppFrame } from './app-frame';
import { Breadcrumbs } from './breadcrumbs';

describe('AppFrame', () => {
  it('puts the page in one main area next to the sidebar, with the footer after it', () => {
    render(<AppFrame company="Acme GmbH" user={<span>Anna</span>}><h1>Partners</h1></AppFrame>);
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('heading', { name: 'Partners' }));
    expect(screen.getByRole('complementary')).toHaveTextContent('Acme GmbH');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('© PartnerStandard Desk');
  });
});

describe('Breadcrumbs', () => {
  it.each([
    ['/partners', 'Operations', 'Partners'],
    ['/programs/pg_private/why', 'Strategy', 'Programs'],
    ['/programs/new', 'Strategy', 'Add a program'],
    ['/guide', 'Guides', 'How it works'],
    ['/integrations', 'Workspace', 'Integrations'],
  ])('uses menu labels for %s, never a record id', (pathname, group, page) => {
    route.pathname = pathname;
    render(<Breadcrumbs />);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail).toHaveTextContent(group);
    expect(trail).toHaveTextContent(page);
    expect(trail).not.toHaveTextContent('pg_private');
  });

  it('links back to the list on a detail page', () => {
    route.pathname = '/partners/acc_private';
    render(<Breadcrumbs />);
    expect(screen.getByRole('link', { name: 'Partners' })).toHaveAttribute('href', '/partners');
    expect(screen.getByRole('navigation')).not.toHaveTextContent('acc_private');
  });
});
