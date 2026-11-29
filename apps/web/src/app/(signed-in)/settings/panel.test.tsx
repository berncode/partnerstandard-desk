// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('scrolls itself into view when the address names it: Settings streams its panels in after the link has landed', () => {
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { scrolled.push(this); });
    window.history.replaceState(null, '', '/settings#crm');
    render(<><Panel id="storage" title="Storage"><p>A</p></Panel><Panel id="crm" title="CRM"><p>B</p></Panel></>);
    expect(scrolled).toEqual([screen.getByRole('region', { name: 'CRM' })]);
  });

  it('scrolls nothing when the address names no panel', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    window.history.replaceState(null, '', '/settings');
    render(<Panel id="crm" title="CRM"><p>B</p></Panel>);
    expect(scroll).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});
