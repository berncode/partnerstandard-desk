// @vitest-environment jsdom
import { COPY, MAP_ACTIVITY_SIDE_LABELS } from '@partner-desk/copy';
import { OPERATING_MODEL_ORDER, OPERATING_MODELS, PARTNER_CATEGORY_INFO, PARTNER_TYPE_INFO, partnerTypesIn, STAGE_LABELS } from '@partner-desk/method';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ owner: vi.fn(async (next: string) => ({ session: {}, deps: {}, next })) }));
vi.mock('@/server/runtime', () => ({ requireOwner: mocks.owner }));
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  usePathname: () => '/operating-models',
}));

import { generateMetadata, generateStaticParams } from '@/app/(signed-in)/operating-models/[category]/page';
import { ModelLoader } from '@/app/(signed-in)/operating-models/[category]/model-loader';
import { ModelList } from './model-list';
import { ModelPage } from './model-page';

describe('the list of operating models', () => {
  it('has four rows in order with the line and the types, each a link to its page', () => {
    render(<ModelList />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    OPERATING_MODEL_ORDER.forEach((category, i) => {
      const row = rows[i]!;
      const link = within(row).getByRole('link', { name: OPERATING_MODELS[category].title });
      expect(link).toHaveAttribute('href', `/operating-models/${category}`);
      expect(row).toHaveTextContent(PARTNER_CATEGORY_INFO[category].description);
      expect(row).toHaveTextContent(COPY.OM_TYPES);
      expect(row).toHaveTextContent(partnerTypesIn(category).map((t) => PARTNER_TYPE_INFO[t].name).join(', '));
    });
    expect(rows[3]).toHaveTextContent('Technology Partner, Data Partner, Integration/IPaaS Partner');
  });
});

describe('a model’s page', () => {
  const model = OPERATING_MODELS.channel;

  it('names the model, says it is PartnerStandard’s, and lists its parts in order', () => {
    render(<ModelPage model={model} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Channel operating model');
    expect(screen.getByText(COPY.OPERATING_MODEL_TOP('Channel Partner'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.OM_ALL })).toHaveAttribute('href', '/operating-models');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'What it is for', 'Who does what', 'The starter plan', 'First milestones', 'Exit triggers', 'Scorecard', 'What the review asks', 'Who leads each deal stage',
    ]);
    expect(screen.getByText(model.purpose)).toBeInTheDocument();
  });

  it('shows each starter under its stage with its side as a chip, and a share with how it is worked out', () => {
    render(<ModelPage model={model} />);
    const onboarding = screen.getByRole('group', { name: STAGE_LABELS.onboarding });
    const starter = within(onboarding).getByText('Agree how fast we answer a seller’s lead').closest('li')!;
    expect(starter).toHaveTextContent(MAP_ACTIVITY_SIDE_LABELS.us);
    const scorecard = screen.getByRole('heading', { name: COPY.REVIEW_SCORECARD }).closest('section')!;
    const share = within(scorecard).getByText('Active seller rate').closest('li')!;
    expect(share).toHaveTextContent(COPY.OM_SHARE);
    expect(screen.getByText(COPY.OM_STARTERS_TEXT)).toBeInTheDocument();
    expect(screen.getByText(COPY.OM_DEAL_FLOW_TEXT)).toBeInTheDocument();
    expect(screen.getByText(COPY.GUIDE_HUB)).toBeInTheDocument();
  });

  it('shows every model’s milestones, exit triggers, questions and sources', () => {
    for (const category of OPERATING_MODEL_ORDER) {
      const m = OPERATING_MODELS[category];
      const { unmount } = render(<ModelPage model={m} />);
      for (const milestone of m.milestones) expect(screen.getByText(milestone.name)).toBeInTheDocument();
      for (const trigger of m.exitTriggers) expect(screen.getByText(trigger)).toBeInTheDocument();
      for (const question of Object.values(m.questions)) expect(screen.getByText(question)).toBeInTheDocument();
      for (const line of m.dealFlow) expect(screen.getByText(line)).toBeInTheDocument();
      // Changed on purpose (final review A1): each source's link reads its title, not a name made from its address.
      for (const source of m.sources) expect(screen.getByRole('link', { name: source.title })).toHaveAttribute('href', source.url);
      unmount();
    }
  });

  it('has nothing to edit', () => {
    render(<ModelPage model={model} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('the model routes', () => {
  it('builds the four categories and sends any other segment to a 404, after asking who is signed in', async () => {
    expect(await generateStaticParams()).toEqual([{ category: 'channel' }, { category: 'service' }, { category: 'marketing' }, { category: 'product' }]);
    await expect(ModelLoader({ params: Promise.resolve({ category: 'other' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.owner).toHaveBeenCalledWith('/operating-models/other');
    const element = await ModelLoader({ params: Promise.resolve({ category: 'service' }) });
    render(element);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Service operating model');
  });

  it('titles the page by the model', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ category: 'product' }) })).toEqual({ title: COPY.OPERATING_MODEL_NAME('Product') });
    expect(await generateMetadata({ params: Promise.resolve({ category: 'other' }) })).toEqual({ title: COPY.NAV_OPERATING_MODELS });
  });
});
