// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace }) }));

const { ForwardOldLinks } = await import('./forward-old-links');

afterEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('ForwardOldLinks (design issue 31)', () => {
  it.each(['#crm', '#agents', '#storage'])('sends %s on to Integrations, with no step back to Settings', (hash) => {
    window.history.replaceState(null, '', `/settings${hash}`);
    render(<ForwardOldLinks />);
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(mocks.replace).toHaveBeenCalledWith(`/integrations${hash}`);
  });

  it('leaves plain Settings and other hashes alone', () => {
    for (const address of ['/settings', '/settings#emails', '/settings#members', '/settings#crm-old']) {
      window.history.replaceState(null, '', address);
      const { unmount } = render(<ForwardOldLinks />);
      unmount();
    }
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('draws nothing', () => {
    window.history.replaceState(null, '', '/settings#crm');
    const { container } = render(<ForwardOldLinks />);
    expect(container).toBeEmptyDOMElement();
  });
});
