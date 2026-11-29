// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Panel } from './panel';

describe('Settings’ Panel', () => {
  it('is a region named by its heading, with the id a link lands on (/settings#crm)', () => {
    render(<Panel id="crm" title="CRM"><p>Inside</p></Panel>);
    const region = screen.getByRole('region', { name: 'CRM' });
    expect(region).toHaveAttribute('id', 'crm');
    expect(screen.getByRole('heading', { level: 2, name: 'CRM' })).toHaveAttribute('id', 'crm-heading');
    expect(document.getElementById('crm')).toBe(region);
    expect(region).toHaveTextContent('Inside');
  });
});
