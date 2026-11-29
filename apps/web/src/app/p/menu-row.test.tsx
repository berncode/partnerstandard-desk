// @vitest-environment jsdom
// The menu row of the one view on a phone (task 7's look in a browser): the row scrolls sideways, so the entry the person
// is on, and the entry keyboard focus moves to, are brought into the row, and the focus ring is drawn inside the entry,
// where the row's scrolling can't cut it.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewNav } from './menu-row';

/** A row 343px wide at x 16, and its entries side by side, as a 375px screen lays out four of them (seen in Chromium). */
const LEFTS: Record<string, [number, number]> = {
  Deals: [16, 82], 'Mutual Action Plan': [82, 200], 'Business case': [200, 337], Reviews: [337, 412],
};
const NAV: [number, number] = [16, 359];

function layOut() {
  const scrolled: number[] = [];
  let scrollLeft = 0;
  vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(() => scrollLeft);
  vi.spyOn(Element.prototype, 'scrollLeft', 'set').mockImplementation((value: number) => {
    scrollLeft = value;
    scrolled.push(value);
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, right] = this.tagName === 'NAV' ? NAV : LEFTS[this.textContent ?? '']!;
    // Entries move left as the row scrolls; the row itself stays.
    const shift = this.tagName === 'NAV' ? 0 : scrollLeft;
    return { left: left - shift, right: right - shift, top: 0, bottom: 38, width: right - left, height: 38, x: left - shift, y: 0, toJSON: () => ({}) } as DOMRect;
  });
  return { scrolled, scrollLeft: () => scrollLeft };
}

afterEach(() => vi.restoreAllMocks());

describe('ViewNav on a narrow screen', () => {
  it('brings the current entry into the row when it is cut off at the right', () => {
    const row = layOut();
    render(<ViewNav kinds={['deals', 'plan', 'cases', 'reviews']} current="reviews" />);
    // Reviews ends at 412, the row at 359: the row scrolls by the 53px that were cut off.
    expect(row.scrollLeft()).toBe(53);
  });

  it('leaves the row where it is when the current entry is in view', () => {
    const row = layOut();
    render(<ViewNav kinds={['deals', 'plan', 'cases', 'reviews']} current="deals" />);
    expect(row.scrolled).toEqual([]);
  });

  it('brings an entry into the row when keyboard focus moves to it, and back again for one cut off at the left', () => {
    const row = layOut();
    render(<ViewNav kinds={['deals', 'plan', 'cases', 'reviews']} current="deals" />);
    const nav = screen.getByRole('navigation', { name: 'Your page' });
    fireEvent.focus(within(nav).getByRole('link', { name: 'Reviews' }));
    expect(row.scrollLeft()).toBe(53);
    // Deals now starts at 16 - 53: focus back on it scrolls the row back to the start.
    fireEvent.focus(within(nav).getByRole('link', { name: 'Deals' }));
    expect(row.scrollLeft()).toBe(0);
  });

  it('draws the focus ring inside each entry, so the row’s sideways scrolling never cuts its top and bottom', () => {
    render(<ViewNav kinds={['deals', 'plan']} current="deals" />);
    for (const link of within(screen.getByRole('navigation', { name: 'Your page' })).getAllByRole('link')) {
      expect(link.className).toContain('focus-visible:ring-inset');
    }
  });
});
