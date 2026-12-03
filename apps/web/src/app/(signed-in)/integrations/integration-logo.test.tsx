// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FILE_LOGOS, IntegrationLogo } from './integration-logo';

afterEach(cleanup);

describe('IntegrationLogo', () => {
  it('shows a file logo as a decorative image on a white tile, and an icon for the rest', () => {
    const { container, rerender } = render(<IntegrationLogo logo="twenty" />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', '/logos/twenty.svg');
    expect(img).toHaveAttribute('alt', '');
    expect(container.firstElementChild).toHaveClass('bg-white');
    // The tile's border is the app's line color: the theme has no `border` color, which would leave the text's.
    expect(container.firstElementChild).toHaveClass('border-line');
    rerender(<IntegrationLogo logo="database" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('has a file for every file logo', () => {
    const names = Object.keys(FILE_LOGOS);
    expect(names).toContain('orbit');
    expect(names).toContain('granola');
    for (const name of ['gemini', 'grok', 'grokbot']) expect(names).toContain(name);
    for (const file of Object.values(FILE_LOGOS)) {
      expect(fs.existsSync(path.join(__dirname, '../../../../public/logos', file)), file).toBe(true);
    }
  });

  it('draws every logo name', () => {
    for (const logo of ['google', 'googledrive', 'claude', 'openai', 'gemini', 'grok', 'grokbot', 'hubspot', 'twenty', 'granola', 'orbit', 'database', 'test', 'assistant', 'crm', 'web', 'webhook'] as const) {
      const { container } = render(<IntegrationLogo logo={logo} />);
      expect(container.querySelector('img, svg'), logo).not.toBeNull();
      cleanup();
    }
  });
});
