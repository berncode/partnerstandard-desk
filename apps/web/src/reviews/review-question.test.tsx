// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ReviewQuestion } from './review-question';

afterEach(cleanup);

describe('the category’s question', () => {
  it('a service review’s blockers question', () => {
    render(<ReviewQuestion category="service" area="blockers" />);
    expect(screen.getByRole('note', { name: COPY.REVIEW_QUESTION_LABEL })).toHaveTextContent(
      'Who needs certifying or recertifying? Which escalations came to us?',
    );
  });

  it('a large one for the present view', () => {
    render(<ReviewQuestion category="service" area="results" large />);
    expect(screen.getByRole('note', { name: COPY.REVIEW_QUESTION_LABEL })).toHaveClass('text-base');
  });

  it('nothing for Other', () => {
    const { container } = render(<ReviewQuestion category={null} area="blockers" />);
    expect(container).toBeEmptyDOMElement();
  });
});
