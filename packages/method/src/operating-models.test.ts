import { describe, expect, it } from 'vitest';
import { PARTNER_CATEGORIES, PARTNER_CATEGORY_INFO, PARTNER_TYPES, partnerTypesIn } from './partner-types';
import { OPERATING_MODELS, OPERATING_MODEL_ORDER, operatingModelOf, type OperatingModel } from './operating-models';

const models: OperatingModel[] = OPERATING_MODEL_ORDER.map((c) => OPERATING_MODELS[c]);

/** Every text a user reads, from one model. */
function textsOf(m: OperatingModel): string[] {
  const starters = [...m.starters.recruitment, ...m.starters.onboarding, ...m.starters.growth].map((s) => s.title);
  const scorecard = m.scorecard.flatMap((n) => [n.name, n.definition]);
  return [
    m.title, m.purpose, m.ourSide, m.partnerSide, ...starters,
    ...m.milestones.flatMap((x) => [x.name, x.criteria]), ...m.exitTriggers, ...scorecard, ...Object.values(m.questions), ...m.dealFlow,
  ];
}

describe('the operating models', () => {
  it('has a model per category, in the list’s order', () => {
    expect([...OPERATING_MODEL_ORDER].sort()).toEqual([...PARTNER_CATEGORIES].sort());
    for (const category of OPERATING_MODEL_ORDER) expect(OPERATING_MODELS[category].category).toBe(category);
    expect(operatingModelOf('technology')!.title).toBe('Product');
    expect(operatingModelOf('reseller')!.title).toBe('Channel');
    expect(operatingModelOf('other')).toBeNull();
    for (const type of PARTNER_TYPES) {
      if (type !== 'other') expect(partnerTypesIn(operatingModelOf(type)!.category), type).toContain(type);
    }
  });

  it('starts the scorecard with the category number; each share is of two numbers of its model', () => {
    const keys = (category: (typeof PARTNER_CATEGORIES)[number]) => OPERATING_MODELS[category].scorecard.map((n) => n.key);
    expect(keys('channel')).toEqual(['categoryNumber', 'sellersAtPartner', 'activeSellerRate']);
    expect(keys('service')).toEqual(['categoryNumber', 'projectsDelivered', 'deliverySatisfaction']);
    expect(keys('marketing')).toEqual(['categoryNumber', 'leadsReferred', 'leadsToCustomers']);
    expect(keys('product')).toEqual(['categoryNumber', 'sharedCustomers', 'sharedCustomersUsing', 'integrationUptime']);
    const percent = models.flatMap((m) => m.scorecard).filter((n) => n.kind === 'number' && n.percent).map((n) => n.key);
    expect(percent.sort()).toEqual(['deliverySatisfaction', 'integrationUptime']);
    for (const m of models) {
      const numbers = m.scorecard.filter((n) => n.kind === 'number').map((n) => n.key);
      for (const line of m.scorecard) {
        if (line.kind !== 'share') continue;
        expect(numbers, `${m.title} ${line.key} part`).toContain(line.part);
        expect(numbers, `${m.title} ${line.key} whole`).toContain(line.whole);
        expect(line.part).not.toBe(line.whole);
      }
    }
    const share = (c: (typeof PARTNER_CATEGORIES)[number]) => OPERATING_MODELS[c].scorecard.find((n) => n.kind === 'share');
    expect(share('channel')).toMatchObject({ key: 'activeSellerRate', part: 'categoryNumber', whole: 'sellersAtPartner' });
    expect(share('marketing')).toMatchObject({ key: 'leadsToCustomers', part: 'categoryNumber', whole: 'leadsReferred' });
    expect(share('product')).toMatchObject({ key: 'sharedCustomersUsing', part: 'categoryNumber', whole: 'sharedCustomers' });
    expect(share('service')).toBeUndefined();
  });

  it('keeps today’s names for the category numbers', () => {
    const name = (c: (typeof PARTNER_CATEGORIES)[number]) => OPERATING_MODELS[c].scorecard[0]!.name;
    expect([name('channel'), name('service'), name('marketing'), name('product')]).toEqual([
      'Active sellers', 'Certified people', 'Customers referred', 'Customers using the integration',
    ]);
  });

  it('has three milestones on days 30, 60 and 90, the last the first business review', () => {
    for (const m of models) {
      expect(m.milestones.map((x) => x.day), m.title).toEqual([30, 60, 90]);
      expect(m.milestones[2]).toEqual({ day: 90, name: 'Day 90: First business review', criteria: 'Results reviewed against both sides’ objectives' });
    }
    // Channel's are the three the MAP has always suggested.
    expect(OPERATING_MODELS.channel.milestones.slice(0, 2)).toEqual([
      { day: 30, name: 'Day 30: Partner enabled', criteria: 'Sellers trained and tools access live' },
      { day: 60, name: 'Day 60: First joint opportunity', criteria: 'At least one opportunity worked together' },
    ]);
  });

  it('keeps Channel’s exit triggers as the MAP has always suggested them', () => {
    expect(OPERATING_MODELS.channel.exitTriggers).toEqual([
      'No qualified opportunity registered within 90 days',
      'The named sales lead leaves and is not replaced within 30 days',
      'Committed activities stay overdue for more than 30 days',
      'The partner starts promoting a directly competing product',
    ]);
    for (const m of models) expect(m.exitTriggers.length, m.title).toBe(4);
  });

  it('asks one question per area, each ending with a question mark', () => {
    for (const m of models) {
      expect(Object.keys(m.questions).sort(), m.title).toEqual(['blockers', 'next', 'results']);
      for (const q of Object.values(m.questions)) expect(q.endsWith('?'), q).toBe(true);
    }
  });

  it('reads as the app writes: plain, US English, no em dash, no straight apostrophe, no jargon', () => {
    for (const m of models) {
      for (const text of textsOf(m)) {
        expect(text, text).toBe(text.trim());
        expect(text.length, m.title).toBeGreaterThan(0);
        expect(text, text).not.toContain('—');
        expect(text, text).not.toContain("'");
        expect(text, text).not.toMatch(/candidate/i);
        expect(text, text).not.toMatch(/\b(CAC|ARR|MDF)\b/);
      }
      for (const starter of [...m.starters.recruitment, ...m.starters.onboarding, ...m.starters.growth]) {
        expect(['us', 'partner', 'joint']).toContain(starter.side);
        expect(['sales', 'marketing', 'product', 'other']).toContain(starter.category);
      }
    }
  });

  it('describes each category by the app’s own words, for the types the app has', () => {
    for (const m of models) {
      expect(PARTNER_CATEGORY_INFO[m.category].shortName).toContain(m.title);
      expect(partnerTypesIn(m.category).length).toBeGreaterThan(0);
    }
  });

  // Changed on purpose (final review A1): a source is its address and a plain title, no longer an address alone.
  it('links only to the Hub', () => {
    for (const m of models) {
      const links = [...m.sources.map((source) => source.url), ...m.scorecard.map((n) => n.hub)];
      expect(m.sources.length, m.title).toBeGreaterThan(0);
      for (const link of links) expect(link, link).toMatch(/^https:\/\/pro\.partnerstandard\.com\//);
    }
  });

  it('names each source with a plain title of its own, none twice in one model and none made from an address', () => {
    for (const m of models) {
      const titles = m.sources.map((source) => source.title);
      expect(new Set(titles).size, m.title).toBe(titles.length);
      for (const source of m.sources) {
        expect(source.title.length, source.url).toBeGreaterThan(0);
        // No slug ("active-seller-rate"), no address, no em dash.
        expect(source.title, source.url).not.toMatch(/\w-\w|\/|https?:|—/);
        const slug = source.url.split('#')[0]!.split('/').filter(Boolean).at(-1)!.replace(/-/g, ' ');
        expect(source.title.toLowerCase(), source.url).not.toBe(slug.toLowerCase());
      }
    }
  });

  it('has no starter that asks to write the deal-flow agreement: the deal-flow agreement lives on the partner’s Deals', () => {
    for (const m of models) {
      for (const s of [...m.starters.recruitment, ...m.starters.onboarding, ...m.starters.growth]) expect(s.title, s.title).not.toMatch(/deal-flow agreement/i);
    }
    for (const m of models) expect(m.dealFlow.length, m.title).toBeGreaterThan(0);
    expect(OPERATING_MODELS.channel.dealFlow).toHaveLength(3);
  });
});
