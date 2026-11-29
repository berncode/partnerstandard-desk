import { describe, expect, it } from 'vitest';
import type { Deal } from '../deals/types';
import type { Registration } from '../deals/registrations';
import type { Person } from '../partners/types';
import { sellerLines } from './sellers';

const ACCOUNT = 'a_lit001';
const PARTNER = 'p_res001';
const FROM = '2026-08-15';
const UNTIL = '2026-11-12';

const person = (id: string, name: string, over: Partial<Person> = {}): Person => ({
  id, accountId: ACCOUNT, name, title: '', email: null, role: 'seller', activeSeller: false, updatedAt: null, updatedBy: '', ...over,
});
const deal = (id: string, over: Partial<Deal> = {}): Deal => ({
  id, partnerId: PARTNER, customer: `Customer ${id}`, customerWebsite: '', name: '', value: 9999, status: 'open', stage: 'registered',
  stageSince: '2026-10-03', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null, updatedAt: null, updatedBy: '', ...over,
});
const registration = (id: string, registeredById: string, registeredOn: string, over: Partial<Registration> = {}): Registration => ({
  id, partnerId: PARTNER, registeredById, customer: 'Northwind', customerWebsite: 'northwind.example', name: '', value: null, workDone: '',
  registeredAt: `${registeredOn}T09:00:00.000Z`, registeredOn, answerBy: `${registeredOn}T09:00:00.000Z`, state: 'waiting', answeredOn: null,
  reason: null, note: '', protectedUntil: null, extendedOn: null, dealId: null, updatedAt: null, updatedBy: '', ...over,
});

const LENA = person('e_lena01', 'Lena Ortiz', { activeSeller: true });
const BEN = person('e_benk01', 'Ben Kim', { activeSeller: true });
const SAM = person('e_samlee', 'Sam Lee', { role: 'contact' });
const input = (over: Partial<Parameters<typeof sellerLines>[0]> = {}) => ({
  people: [LENA, BEN, SAM], accountId: ACCOUNT, partnerId: PARTNER, deals: [], registrations: [], from: FROM, until: UNTIL, ...over,
});

describe('sellerLines', () => {
  it('the account’s sellers in People order, then others who own one of this type’s deals', () => {
    const fabrikam = person('e_fabr01', 'Fay Brandt', { accountId: 'a_fab001' });
    const idle = person('e_idle01', 'Ida Lund', { role: 'contact' });
    const lostEarly = person('e_lost01', 'Lou Early', { role: 'sponsor' });
    const lines = sellerLines(input({
      people: [SAM, LENA, fabrikam, idle, lostEarly, BEN],
      deals: [
        deal('d_sam001', { partnerOwnerId: SAM.id, status: 'won', closedOn: '2026-10-10' }),
        deal('d_fab001', { partnerOwnerId: fabrikam.id, status: 'won', closedOn: '2026-10-10' }),
        deal('d_lou001', { partnerOwnerId: lostEarly.id, status: 'lost', closedOn: '2026-07-20' }),
      ],
    }));
    // The sellers first, in People order; then the contact who owns a deal.
    expect(lines.map((l) => l.name)).toEqual(['Lena Ortiz', 'Ben Kim', 'Sam Lee']);
    expect(lines.map((l) => l.activeSeller)).toEqual([true, true, false]);
  });

  it('a contact owning only an old open deal is listed with nothing done; one who only registered, owning none, is not', () => {
    const idle = person('e_idle01', 'Ida Lund', { role: 'contact' });
    const lines = sellerLines(input({
      people: [LENA, SAM, idle],
      deals: [deal('d_old0001', { partnerOwnerId: SAM.id, stage: 'registered', stageSince: '2026-08-01' })],
      registrations: [registration('dr_idle01', idle.id, '2026-09-01')],
    }));
    expect(lines.map((l) => l.name)).toEqual(['Lena Ortiz', 'Sam Lee']);
    expect(lines[1]).toEqual({ personId: SAM.id, name: 'Sam Lee', activeSeller: false, registered: 0, open: [], won: [], lost: [] });
  });

  it('a deal of another partner type does not put its owner on the list', () => {
    const lines = sellerLines(input({ deals: [deal('d_oth001', { partnerId: 'p_ref001', partnerOwnerId: SAM.id, status: 'won', closedOn: '2026-10-10' })] }));
    expect(lines.map((l) => l.name)).toEqual(['Lena Ortiz', 'Ben Kim']);
  });

  it('what each did in the period', () => {
    const lines = sellerLines(input({
      registrations: [
        registration('dr_aaaaaa', LENA.id, '2026-09-01'),
        registration('dr_bbbbbb', LENA.id, '2026-10-02'),
        registration('dr_cccccc', LENA.id, '2026-08-14'),
        { ...registration('dr_dddddd', LENA.id, '2026-09-05'), partnerId: 'p_ref001' },
      ],
      deals: [
        deal('d_open001', { partnerOwnerId: LENA.id, stage: 'demo', stageSince: '2026-10-03' }),
        deal('d_old0001', { partnerOwnerId: LENA.id, stage: 'registered', stageSince: '2026-08-01' }),
        deal('d_won0001', { partnerOwnerId: SAM.id, status: 'won', closedOn: '2026-10-10' }),
        deal('d_won0002', { partnerOwnerId: SAM.id, status: 'won', closedOn: '2026-09-01' }),
        deal('d_lost001', { partnerOwnerId: BEN.id, status: 'lost', closedOn: '2026-09-15' }),
      ],
    }));
    const by = Object.fromEntries(lines.map((l) => [l.name, l]));
    expect(by['Lena Ortiz']).toEqual({
      personId: LENA.id, name: 'Lena Ortiz', activeSeller: true, registered: 2, open: ['demo'], won: [], lost: [],
    });
    expect(by['Sam Lee']).toMatchObject({ registered: 0, open: [], won: ['2026-10-10', '2026-09-01'], lost: [] });
    expect(by['Ben Kim']).toMatchObject({ lost: ['2026-09-15'] });
  });

  it('the period’s edges: the first day counts, the day before does not', () => {
    const lines = sellerLines(input({
      registrations: [registration('dr_first01', LENA.id, FROM), registration('dr_before', LENA.id, '2026-08-14'), registration('dr_last001', LENA.id, UNTIL), registration('dr_after01', LENA.id, '2026-11-13')],
      deals: [
        deal('d_wonfst1', { partnerOwnerId: SAM.id, status: 'won', closedOn: FROM }),
        deal('d_wonbef1', { partnerOwnerId: SAM.id, status: 'won', closedOn: '2026-08-14' }),
        deal('d_lostfs1', { partnerOwnerId: BEN.id, status: 'lost', closedOn: FROM }),
        deal('d_lostbe1', { partnerOwnerId: BEN.id, status: 'lost', closedOn: '2026-08-14' }),
        deal('d_stgfst1', { partnerOwnerId: LENA.id, stage: 'negotiation', stageSince: FROM }),
        deal('d_stgbef1', { partnerOwnerId: LENA.id, stage: 'first_call', stageSince: '2026-08-14' }),
      ],
    }));
    const by = Object.fromEntries(lines.map((l) => [l.name, l]));
    expect(by['Lena Ortiz']).toMatchObject({ registered: 2, open: ['negotiation'] });
    expect(by['Sam Lee']).toMatchObject({ won: [FROM] });
    expect(by['Ben Kim']).toMatchObject({ lost: [FROM] });
  });

  it('the period’s last day counts for a win, a loss and a stage, the day after does not', () => {
    const after = '2026-11-13';
    const lines = sellerLines(input({
      deals: [
        deal('d_wonlst1', { partnerOwnerId: SAM.id, status: 'won', closedOn: UNTIL }),
        deal('d_wonaft1', { partnerOwnerId: SAM.id, status: 'won', closedOn: after }),
        deal('d_lostls1', { partnerOwnerId: BEN.id, status: 'lost', closedOn: UNTIL }),
        deal('d_lostaf1', { partnerOwnerId: BEN.id, status: 'lost', closedOn: after }),
        deal('d_stglst1', { partnerOwnerId: LENA.id, stage: 'demo', stageSince: UNTIL }),
        deal('d_stgaft1', { partnerOwnerId: LENA.id, stage: 'first_call', stageSince: after }),
      ],
    }));
    const by = Object.fromEntries(lines.map((l) => [l.name, l]));
    expect(by['Lena Ortiz']).toMatchObject({ open: ['demo'] });
    expect(by['Sam Lee']).toMatchObject({ won: [UNTIL] });
    expect(by['Ben Kim']).toMatchObject({ lost: [UNTIL] });
  });

  it('an open deal with no known day counts, and shows at its stage (the first one when it has none)', () => {
    const lines = sellerLines(input({ deals: [deal('d_noday01', { partnerOwnerId: LENA.id, stage: null, stageSince: null })] }));
    expect(lines[0]).toMatchObject({ name: 'Lena Ortiz', open: ['registered'] });
  });

  it('open stages come in stage order', () => {
    const lines = sellerLines(input({ deals: [
      deal('d_neg0001', { partnerOwnerId: LENA.id, stage: 'negotiation' }), deal('d_reg0001', { partnerOwnerId: LENA.id, stage: 'registered' }),
    ] }));
    expect(lines[0]!.open).toEqual(['registered', 'negotiation']);
  });

  it('nothing done: empty lists', () => {
    expect(sellerLines(input())).toEqual([
      { personId: LENA.id, name: 'Lena Ortiz', activeSeller: true, registered: 0, open: [], won: [], lost: [] },
      { personId: BEN.id, name: 'Ben Kim', activeSeller: true, registered: 0, open: [], won: [], lost: [] },
    ]);
  });

  it('no value: a line holds exactly these keys', () => {
    const lines = sellerLines(input({ deals: [deal('d_val0001', { partnerOwnerId: LENA.id, value: 123456 })] }));
    expect(Object.keys(lines[0]!)).toEqual(['personId', 'name', 'activeSeller', 'registered', 'open', 'won', 'lost']);
    expect(JSON.stringify(lines)).not.toContain('123456');
  });
});
