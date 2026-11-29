import { describe, expect, it } from 'vitest';
import type { CrmRow } from '../deals/crm-rows';
import type { DealBook } from '../deals/types';
import { pipelineOf, pipelineStageValue, type CrmStage } from './contract';
import { createFakeCrm } from './fake';
import { partnerMatchOf, pipelineMatchOf, proposePartner, proposeStageMatch, stageMatchOf } from './matches';

const row = (over: Partial<CrmRow>): CrmRow => ({
  id: 'cr_aaaaaa', kind: 'stage', crmId: 'NEW', crmName: 'New', desk: 'registered', updatedAt: null, updatedBy: '', ...over,
});
const book = (...crm: CrmRow[]): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm });
const stage = (value: string, position = 0) => ({ value, label: value.toLowerCase(), position });

describe('proposeStageMatch', () => {
  it('proposes HubSpot stages by their outcome and order, per pipeline', async () => {
    const out = await createFakeCrm({ kind: 'hubspot' }).inspect();
    if (!out.ok) throw new Error(out.message);
    expect(proposeStageMatch(out.value.stages)).toEqual({
      'default:appointmentscheduled': 'registered', 'default:qualifiedtobuy': 'first_call', 'default:presentationscheduled': 'demo',
      'default:decisionmakerboughtin': 'negotiation', 'default:contractsent': 'negotiation', 'default:closedwon': 'won', 'default:closedlost': 'lost',
      'p2:p2open': 'registered', 'p2:p2won': 'won', 'p2:p2lost': 'lost',
    });
  });

  it('orders the open stages of a pipeline by their position, whatever order they come in', () => {
    const stages: CrmStage[] = [
      { value: 'p:c', label: 'C', position: 7, pipelineId: 'p', outcome: 'open' },
      { value: 'q:a', label: 'A', position: 1, pipelineId: 'q', outcome: 'open' },
      { value: 'p:won', label: 'Won', position: 9, pipelineId: 'p', outcome: 'won' },
      { value: 'p:a', label: 'A', position: 3, pipelineId: 'p', outcome: 'open' },
      { value: 'p:b', label: 'B', position: 5, pipelineId: 'p', outcome: 'open' },
    ];
    expect(proposeStageMatch(stages)).toEqual({ 'p:a': 'registered', 'p:b': 'first_call', 'p:c': 'demo', 'q:a': 'registered', 'p:won': 'won' });
  });

  it('keeps Twenty’s proposals, and none for a Twenty stage it doesn’t know', () => {
    const values = ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER', 'LOST', 'CUSTOM', 'DISQUALIFIED', 'constructor'];
    expect(proposeStageMatch(values.map((value, at) => stage(value, at)))).toEqual({
      NEW: 'registered', SCREENING: 'first_call', MEETING: 'demo', PROPOSAL: 'negotiation', CUSTOMER: 'won', LOST: 'lost',
      CUSTOM: null, DISQUALIFIED: null, constructor: null,
    });
  });
});

describe('pipelineMatchOf', () => {
  it('reads the ticked pipelines and the one for new deals from the CRM tab', () => {
    const match = pipelineMatchOf(book(
      row({ kind: 'pipeline', crmId: 'p1', crmName: 'Sales Pipeline', desk: 'new' }),
      row({ id: 'cr_bbbbbb', kind: 'pipeline', crmId: 'p2', crmName: 'Renewals', desk: 'partners' }),
      row({ id: 'cr_cccccc', kind: 'pipeline', crmId: 'p3', crmName: 'Odd', desk: 'later' }),
      row({ id: 'cr_dddddd', kind: 'stage', crmId: 'p4:x', desk: 'registered' }),
    ));
    expect(match).toEqual({ ticked: new Set(['p1', 'p2']), forNew: 'p1' });
    expect(pipelineMatchOf(book())).toEqual({ ticked: new Set(), forNew: null });
    expect(pipelineMatchOf(book(row({ kind: 'pipeline', crmId: 'p2', desk: 'partners' })))).toEqual({ ticked: new Set(['p2']), forNew: null });
  });
});

describe('pipeline stage values', () => {
  it('splits a pipeline stage value at its first colon', () => {
    expect(pipelineOf('default:closedwon')).toBe('default');
    expect(pipelineOf('NEW')).toBeNull();
    expect(pipelineStageValue('p2', 'a:b')).toBe('p2:a:b');
    expect(pipelineOf(pipelineStageValue('p2', 'a:b'))).toBe('p2');
    expect(pipelineStageValue('default', 'closedwon')).toBe('default:closedwon');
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
