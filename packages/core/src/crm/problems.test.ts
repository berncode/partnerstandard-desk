import { describe, expect, it } from 'vitest';
import type { CrmRow } from '../deals/crm-rows';
import type { DealBook } from '../deals/types';
import { crmProblemCode, crmProblems } from './problems';

const problem = (id: string, desk: string, over: Partial<CrmRow> = {}): CrmRow => ({
  id, kind: 'problem', crmId: 'deal-1', crmName: 'Rollout', desk, updatedAt: null, updatedBy: '', ...over,
});
const book = (...crm: CrmRow[]): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm });

describe('crmProblems', () => {
  it('reads every kind of problem row, with what follows the colon', () => {
    expect(crmProblems(book(
      problem('cr_aaaaaa', 'stage:DISQUALIFIED'),
      problem('cr_bbbbbb', 'currency:USD'),
      problem('cr_cccccc', 'partner:company-9', { crmId: 'deal-2', crmName: 'Renewal' }),
      problem('cr_dddddd', 'type:a_abc123'),
      problem('cr_eeeeee', 'two_partners'),
      problem('cr_ffffff', 'same:d_abc123'),
    ))).toEqual([
      { crmDealId: 'deal-1', dealName: 'Rollout', kind: 'stage', detail: 'DISQUALIFIED' },
      { crmDealId: 'deal-1', dealName: 'Rollout', kind: 'currency', detail: 'USD' },
      { crmDealId: 'deal-2', dealName: 'Renewal', kind: 'partner', detail: 'company-9' },
      { crmDealId: 'deal-1', dealName: 'Rollout', kind: 'type', detail: 'a_abc123' },
      { crmDealId: 'deal-1', dealName: 'Rollout', kind: 'two_partners', detail: '' },
      { crmDealId: 'deal-1', dealName: 'Rollout', kind: 'same', detail: 'd_abc123' },
    ]);
  });

  it('keeps a colon in the detail, and skips other rows and kinds it doesn’t know', () => {
    expect(crmProblems(book(
      problem('cr_aaaaaa', 'stage:WON:LATE'),
      problem('cr_bbbbbb', 'colour:red'),
      { ...problem('cr_cccccc', 'won'), kind: 'stage', crmId: 'CUSTOMER' },
    ))).toEqual([{ crmDealId: 'deal-1', dealName: 'Rollout', kind: 'stage', detail: 'WON:LATE' }]);
  });

  it('writes the code a problem row holds', () => {
    expect(crmProblemCode('stage', 'DISQUALIFIED')).toBe('stage:DISQUALIFIED');
    expect(crmProblemCode('two_partners')).toBe('two_partners');
    expect(crmProblemCode('protected', 'r_abc123')).toBe('protected:r_abc123');
  });

  it('lists a protected problem', () => {
    expect(crmProblems(book(problem('cr_gggggg', 'protected:r_abc123'))))
      .toContainEqual(expect.objectContaining({ kind: 'protected', detail: 'r_abc123' }));
  });

  it('writes and reads a won deal’s missing close date as the kind alone', () => {
    expect(crmProblemCode('close_date')).toBe('close_date');
    expect(crmProblems(book(problem('cr_hhhhhh', 'close_date')))).toEqual([{ crmDealId: 'deal-1', dealName: 'Rollout', kind: 'close_date', detail: '' }]);
  });
});
