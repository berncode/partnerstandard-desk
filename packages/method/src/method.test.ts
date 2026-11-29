import { describe, expect, it } from 'vitest';
import * as method from './index';
import {
  FOUR_C_LABELS,
  PARTNER_TYPES,
  PARTNER_TYPE_LABELS,
  RECRUITMENT_PARTNER_TYPES,
  RECRUITMENT_STEPS,
  STAGES,
  STAGE_LABELS,
  STEP_LABELS,
  VIEWS,
  VIEW_LABELS,
  categoryOf,
  PAYMENT_MODELS,
  PRODUCT_ONLY_BENEFITS,
  PRODUCT_PROGRAM_READINESS,
  PRODUCT_PROGRAM_START,
  PROGRAM_BENEFITS,
  PROGRAM_KINDS,
  PROGRAM_NOT_COVERED,
  PROGRAM_TYPE_DESCRIPTIONS,
  PROGRAM_TYPE_PLURALS,
  WHO_INVOICES,
} from './index';

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      strings(v, out);
    }
  }
  return out;
}

describe('method', () => {
  it('labels every stage, step, view and partner type', () => {
    const pairs: [readonly string[], Record<string, string>][] = [
      [STAGES, STAGE_LABELS],
      [RECRUITMENT_STEPS, STEP_LABELS],
      [VIEWS, VIEW_LABELS],
      [PARTNER_TYPES, PARTNER_TYPE_LABELS],
    ];
    for (const [ids, labels] of pairs) {
      for (const id of ids) expect(labels[id]?.length, id).toBeGreaterThan(0);
    }
  });

  it('offers recruitment only channel and service types', () => {
    expect(RECRUITMENT_PARTNER_TYPES.every((t) => ['channel', 'service'].includes(categoryOf(t) as string))).toBe(true);
    expect(RECRUITMENT_PARTNER_TYPES).toHaveLength(12);
  });

  it('has no em dash in any text', () => {
    for (const s of strings(method)) expect(s.includes('—'), s).toBe(false);
  });

  it('names the four Cs as decided', () => {
    expect(Object.values(FOUR_C_LABELS)).toEqual(['Customer base', 'Credibility', 'Capability', 'Commitment']);
  });
});

describe('product program types', () => {
  it('describes the two product program types and leaves data and OEM out', () => {
    expect(PROGRAM_TYPE_DESCRIPTIONS.technology).toBe('Builds a product that connects with yours, so shared customers use both together.');
    expect(PROGRAM_TYPE_DESCRIPTIONS.integration).toBe('Connects your product to the other tools your customers use.');
    expect(PROGRAM_TYPE_PLURALS.technology).toBe('Technology Partners');
    expect(PROGRAM_TYPE_PLURALS.integration).toBe('Integration/IPaaS Partners');
    expect(Object.keys(PROGRAM_NOT_COVERED)).toEqual(['oem', 'data']);
    expect(PROGRAM_NOT_COVERED.data).toBe('Not covered: usually negotiated one by one.');
    expect(PROGRAM_KINDS.technology).toBe('product');
    expect(PROGRAM_KINDS.integration).toBe('product');
    expect(WHO_INVOICES.product).toBe('Each of you invoices the customer for your own product. The integration connects the two; a shared customer pays both of you.');
    expect(PAYMENT_MODELS.product).toEqual([['none', 'No payment, the integration is the value'], ['commission', 'Revenue share'], ['fee', 'Flat fee per new customer']]);
    expect(PRODUCT_PROGRAM_READINESS).toBe('Before you recruit technology partners, your product needs public API documentation, a developer sandbox, published limits, technical support and a policy for API changes.');
  });

  it('adds five benefits that only product programs offer', () => {
    const names = Object.fromEntries(PROGRAM_BENEFITS.flatMap((g) => g.items.map(([k, n]) => [k, [g.g, n]])));
    expect(names.cosell).toEqual(['Selling', 'Joint selling with your sales team on shared customers']);
    expect(names.marketplace).toEqual(['Marketing', 'Listing on your integrations page or marketplace']);
    expect(names.sandbox).toEqual(['Product and training', 'Developer sandbox for building and testing']);
    expect(names.apichanges).toEqual(['Product and training', 'Notice of API changes before they ship']);
    expect(names.devsupport).toEqual(['Support', 'Technical support for the partner’s developers']);
    expect(PRODUCT_ONLY_BENEFITS).toEqual(['cosell', 'marketplace', 'sandbox', 'apichanges', 'devsupport']);
  });

  it('starts a product program from the approved answers', () => {
    expect(PRODUCT_PROGRAM_START).toEqual({
      reg: ['marketplace', 'sandbox', 'docs', 'apichanges', 'devsupport', 'portal'],
      pref: ['cosell', 'comarketing', 'early', 'roadmap', 'manager', 'badge'],
      entry: ['Signed partner agreement', 'Integration live and tested with us', 'A named technical contact'],
      prefReq: { certified: false, contact: true, register: false, pipeline: false, qbr: true, brand: true },
      bars: [{ label: 'Shared customers using the integration', value: 10, unit: '' }, { label: 'Integration uptime', value: 99, unit: '%' }],
    });
  });
});
