import { describe, expect, it } from 'vitest';
import type { CrmRow } from '../deals/crm-rows';
import type { DealBook } from '../deals/types';
import { partnerMatchOf, proposePartner, proposeStageMatch, stageMatchOf } from './matches';

const row = (over: Partial<CrmRow>): CrmRow => ({
  id: 'cr_aaaaaa', kind: 'stage', crmId: 'NEW', crmName: 'New', desk: 'registered', updatedAt: null, updatedBy: '', ...over,
});
const book = (...crm: CrmRow[]): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm });
const stage = (value: string, position = 0) => ({ value, label: value.toLowerCase(), position });

describe('proposeStageMatch', () => {
  it('proposes Desk’s stages for Twenty’s, and leaves any other stage to the person', () => {
    const values = ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER', 'LOST', 'DISQUALIFIED', 'constructor'];
    expect(proposeStageMatch(values.map((value, at) => stage(value, at)))).toEqual({
      NEW: 'registered', SCREENING: 'first_call', MEETING: 'demo', PROPOSAL: 'negotiation', CUSTOMER: 'won', LOST: 'lost',
      DISQUALIFIED: null, constructor: null,
    });
  });
});

describe('stageMatchOf', () => {
  it('reads the stage rows by the stage’s value, never another kind or a stage Desk doesn’t have', () => {
    const match = stageMatchOf(book(
      row({ crmId: 'NEW', desk: 'registered' }),
      row({ id: 'cr_bbbbbb', crmId: 'CUSTOMER', crmName: 'Customer', desk: 'won' }),
      row({ id: 'cr_cccccc', crmId: 'MEETING', desk: 'later' }),
      row({ id: 'cr_dddddd', kind: 'partner', crmId: 'company-1', desk: 'a_abc123' }),
    ));
    expect([...match]).toEqual([['NEW', 'registered'], ['CUSTOMER', 'won']]);
  });
});

describe('partnerMatchOf', () => {
  it('reads the partner rows: a CRM company to a Desk account', () => {
    const match = partnerMatchOf(book(
      row({ kind: 'partner', crmId: 'company-1', crmName: 'Fabrikam', desk: 'a_abc123' }),
      row({ id: 'cr_bbbbbb', kind: 'partner', crmId: 'company-2', crmName: 'Empty', desk: '' }),
      row({ id: 'cr_cccccc', kind: 'pick', crmId: 'deal-1', desk: 'p_abc123' }),
    ));
    expect([...match]).toEqual([['company-1', 'a_abc123']]);
  });
});

describe('proposePartner', () => {
  const fabrikamByName = { id: 'company-1', name: 'Fabrikam GmbH', website: '' };
  const fabrikamBySite = { id: 'company-2', name: 'Fabrikam Holding', website: 'fabrikam.example' };
  const other = { id: 'company-3', name: 'Fabrikam', website: 'other.example' };

  it('proposes the company with the same domain first', () => {
    expect(proposePartner({ company: 'Fabrikam', website: 'https://www.fabrikam.example' }, [fabrikamByName, fabrikamBySite])).toBe(fabrikamBySite);
  });

  it('else the same company by name, never one with another domain', () => {
    expect(proposePartner({ company: 'Fabrikam', website: 'https://fabrikam.example' }, [other, fabrikamByName])).toBe(fabrikamByName);
    expect(proposePartner({ company: 'Fabrikam', website: '' }, [fabrikamByName])).toBe(fabrikamByName);
  });

  it('proposes none when nothing fits', () => {
    expect(proposePartner({ company: 'Contoso', website: 'contoso.example' }, [fabrikamByName, fabrikamBySite, other])).toBeNull();
    expect(proposePartner({ company: 'Fabrikam', website: '' }, [])).toBeNull();
  });
});
