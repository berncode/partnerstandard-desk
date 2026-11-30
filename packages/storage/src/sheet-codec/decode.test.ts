// The decode cases for the Partners workbook. The market workbook's cases are in decode-market.test.ts.
import { describe, expect, it } from 'vitest';
import type { CrmRow, Deal, DealBook, PartnerBook } from '@partner-desk/core';
import { anAccount, aPartner } from '@partner-desk/core/test-builders';
import { decodeDeals, decodePartnerBook } from './decode';
import { encodeDeals, encodePartnerBook, encodeRow } from './encode';
import type { Cell, Workbook } from './grid';
import { DEALS_LAYOUT, PARTNERS_LAYOUT } from './layouts';
import {
  asDealsVersion1, asDealsVersion2, asDealsVersion3, asPartnersVersion2, asPartnersVersion3, asPartnersVersion4, bookWithProposals, PARTNERS_META, richBook,
} from './test-fixtures';

const T = PARTNERS_LAYOUT.tabs;
const PROPOSALS_HEADER = [
  'ID', 'Proposal ID', 'Kind', 'Partner account', 'Partner', 'Market', 'Partner hypothesis', 'About', 'What', 'Proposed', 'Details',
  'Evidence or reason', 'Proposed by', 'Status', 'Answer note', 'Proposed on', 'Answered on', 'Expires on', 'Target updated', 'Updated',
  'Updated by',
];
/** The cells the version 4 to 5 upgrade writes: the Proposals tab's header row. */
const PROPOSALS_UPGRADE = PROPOSALS_HEADER.map((value, col) => ({ tab: 'Proposals', row: 1, col, value, anchorCol: null }));
const encoded = (book: PartnerBook = richBook()) => encodePartnerBook(book, PARTNERS_META);

function decodeOk(wb: Workbook) {
  const result = decodePartnerBook(wb);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function decodeError(wb: Workbook) {
  const result = decodePartnerBook(wb);
  if (result.ok) throw new Error('expected a decode error');
  return result.error;
}

function decodeDealsOk(wb: Workbook) {
  const result = decodeDeals(wb);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Sets a cell by header name. `row` is the array index (0 = header). */
function setCell(wb: Workbook, tab: string, row: number, header: string, value: Cell) {
  const grid = wb[tab]!;
  const col = grid[0]!.indexOf(header);
  if (col === -1) throw new Error(`no column ${header}`);
  grid[row]![col] = value;
}

describe('decodePartnerBook: structure', () => {
  it('round-trips the book without issues', () => {
    const decoded = decodeOk(encoded());
    expect(decoded.value).toEqual(richBook());
    expect(decoded.issues).toEqual([]);
    expect(decoded.missingIds).toEqual([]);
    expect(decoded.unreadable).toEqual(new Map());
  });

  it('round-trips formula-looking text unchanged', () => {
    const book = {
      ...richBook(), accounts: [anAccount({ company: '+43 Acme', website: '=HYPERLINK("x")', comments: '@acme\n-x' })],
      partners: [aPartner({ whyItFits: '=HYPERLINK("x")', sourceDetail: '-x' })], people: [], calls: [], qualifications: [], marketLinks: [],
    };
    expect(decodeOk(encoded(book)).value).toEqual(book);
  });

  it('round-trips companies, their partner types and their people', () => {
    const decoded = decodeOk(encoded());
    expect(decoded.value.accounts.map((a) => a.id)).toEqual(['a_1', 'a_2', 'a_4']);
    expect(decoded.value.accounts[1]).toEqual(richBook().accounts[1]);
    expect(decoded.value.partners.map((p) => [p.id, p.accountId, p.partnerType])).toEqual([
      ['p_1', 'a_1', 'reseller'], ['p_2', 'a_2', 'var'], ['p_3', 'a_1', 'managed'], ['p_4', 'a_4', 'reseller'],
    ]);
    expect(decoded.value.people.map((e) => [e.id, e.accountId])).toEqual([['e_1', 'a_1'], ['e_2', 'a_2']]);
    expect(decoded.value.partners[3]!.source).toBe('existing_partner');
  });

  it('takes the company id from _meta for the book and every partner', () => {
    const wb = encoded();
    wb['_meta']![2]![1] = 'co_other00001';
    const decoded = decodeOk(wb);
    expect(decoded.value.companyId).toBe('co_other00001');
    expect(decoded.value.partners.every((p) => p.companyId === 'co_other00001')).toBe(true);
  });

  it('records where each row sits and where each column is', () => {
    const decoded = decodeOk(encoded());
    expect(decoded.locations.get('a_2')).toEqual({ entity: 'account', tab: 'Accounts', row: 3 });
    expect(decoded.locations.get('p_3')).toEqual({ entity: 'partner', tab: 'Partners', row: 4 });
    expect(decoded.locations.get('l_2')).toEqual({ entity: 'marketLink', tab: 'Market links', row: 3 });
    expect(decoded.columns.account).toMatchObject({ id: 0, company: 1, targetCustomerType: 6, comments: 7, updatedBy: 9 });
    expect(decoded.columns.partner).toMatchObject({
      id: 0, accountId: 1, partnerType: 2, stage: 3, step: 4, 'desk.credibility': 11, programId: 23, level: 24, mapHealth: 25,
      mapNextMilestone: 26, updatedBy: 28,
    });
    expect(decoded.columns.person).toMatchObject({ id: 0, accountId: 1, name: 2 });
    expect(decoded.columns.qualification['caso.culture.answer']).toBe(13);
  });

  it('names a missing tab', () => {
    const wb = encoded();
    delete wb[T.person];
    expect(decodeError(wb)).toEqual({ kind: 'missing_tab', tab: 'People', message: 'The "People" tab is missing' });
    const noAccounts = encoded();
    delete noAccounts[T.account];
    expect(decodeError(noAccounts)).toEqual({ kind: 'missing_tab', tab: 'Accounts', message: 'The "Accounts" tab is missing' });
  });

  it('refuses a file without our _meta tab or a company id', () => {
    const wb = encoded();
    delete wb['_meta'];
    expect(decodeError(wb)).toEqual({ kind: 'not_ours', tab: '_meta', message: 'This file was not created with PartnerStandard Desk' });
    const noId = encoded();
    noId['_meta']![2]![1] = '';
    expect(decodeError(noId)).toEqual({ kind: 'not_ours', tab: '_meta', message: 'This file was not created with PartnerStandard Desk' });
    const noVersion = encoded();
    noVersion['_meta']![1]![1] = 'one';
    expect(decodeError(noVersion)).toMatchObject({ kind: 'not_ours', tab: '_meta' });
  });

  it('refuses a file saved by a newer schema version', () => {
    const wb = encoded();
    wb['_meta']![1]![1] = 6;
    expect(decodeError(wb)).toEqual({ kind: 'newer_version', tab: '_meta', message: 'This file was saved by a newer version of the app. Reload the page.' });
  });

  it('reads a version 1 Partners file as an old file, whatever its tabs, and never upgrades it', () => {
    const message = 'This Partners file was made by an earlier test version of PartnerStandard Desk.';
    const wb = encoded();
    wb['_meta']![1]![1] = 1;
    expect(decodeError(wb)).toEqual({ kind: 'old_version', tab: '_meta', message });
    // A real version 1 file has no Accounts tab, and company columns on Partners.
    delete wb[T.account];
    wb[T.partner]![0]![1] = 'Company';
    expect(decodeError(wb)).toEqual({ kind: 'old_version', tab: '_meta', message });
  });

  it('names a missing column', () => {
    const wb = encoded();
    setCell(wb, T.partner, 0, 'Step', 'Something else');
    expect(decodeError(wb)).toEqual({ kind: 'missing_column', tab: 'Partners', message: 'The "Partners" tab is missing the "Step" column' });
  });

  it('matches headers whatever their case, spaces and punctuation', () => {
    const wb = encoded();
    setCell(wb, T.partner, 0, 'Desk: Credibility', '  desk credibility ');
    setCell(wb, T.account, 0, 'Sub-vertical', 'SUB VERTICAL');
    setCell(wb, T.person, 0, 'Partner account', 'partner-account');
    expect(decodeOk(wb).value).toEqual(richBook());
  });
});

describe('decodePartnerBook: hand edits', () => {
  it('turns an unknown stage into a row issue and leaves that row out', () => {
    const wb = encoded();
    setCell(wb, T.partner, 2, 'Stage', 'Pending');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([
      { tab: 'Partners', row: 3, message: 'Stage must be one of Recruitment, Onboarding, Growth, Expansion, Exit' },
    ]);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_3', 'p_4']);
    expect(decoded.locations.has('p_2')).toBe(false);
  });

  it('leaves a partner out when its Closed cell can’t be read, rather than showing it as open', () => {
    const wb = encoded();
    setCell(wb, T.partner, 3, 'Closed', 'maybe later');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([{ tab: 'Partners', row: 4, message: 'Closed must be one of Not now, No' }]);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_2', 'p_4']);
    expect(decoded.locations.has('p_3')).toBe(false);
    expect(decoded.unreadable.has('p_3')).toBe(false);
  });

  it('leaves a partner out when its Exited date can’t be read, rather than showing it as active', () => {
    const wb = encoded();
    setCell(wb, T.partner, 4, 'Exited date', 'last autumn');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([{ tab: 'Partners', row: 5, message: 'Exited date: use a date like 2026-10-21 (YYYY-MM-DD)' }]);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_2', 'p_3']);
    expect(decoded.locations.has('p_4')).toBe(false);
  });

  it('keeps a row with an unreadable score, holding it empty, and says which value it could not read', () => {
    const wb = encoded();
    setCell(wb, T.partner, 1, 'Desk: Credibility', '3/3');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([{ tab: 'Partners', row: 2, message: 'Desk: Credibility must be 0, 1, 2, 3 or empty' }]);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_2', 'p_3', 'p_4']);
    expect(decoded.value.partners[0]!.desk).toEqual({ customerBase: 3, credibility: null, capability: 3, commitment: null });
    expect(decoded.unreadable).toEqual(new Map([['p_1', new Set(['desk.credibility'])]]));
    expect(decoded.locations.get('p_1')).toEqual({ entity: 'partner', tab: 'Partners', row: 2 });
  });

  it('reads scores typed as text, and blank scores as empty', () => {
    const wb = encoded();
    setCell(wb, T.partner, 1, 'Desk: Credibility', ' 2 ');
    setCell(wb, T.partner, 1, 'Desk: Capability', '');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners[0]!.desk).toEqual({ customerBase: 3, credibility: 2, capability: null, commitment: null });
    expect(decoded.issues).toEqual([]);
  });

  it('accepts loosely typed labels and yes/no cells', () => {
    const wb = encoded();
    setCell(wb, T.partner, 1, 'Step', ' discovery CALL ');
    setCell(wb, T.partner, 1, 'Closed', 'not now');
    setCell(wb, T.partner, 1, 'Partner type', 'SI');
    setCell(wb, T.partner, 1, 'MAP filled in', 'X');
    setCell(wb, T.partner, 3, 'MAP filled in', true);
    setCell(wb, T.partner, 2, 'MAP filled in', 'no');
    setCell(wb, T.person, 1, 'Active seller', '✓');
    setCell(wb, T.qualification, 1, 'CASO: Culture', 'PARTLY');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners.find((p) => p.id === 'p_1')).toMatchObject({
      step: 'discovery_call', closed: 'not_now', partnerType: 'system-integrator', mapFilled: true,
    });
    expect(decoded.value.partners.find((p) => p.id === 'p_3')?.mapFilled).toBe(true);
    expect(decoded.value.partners.find((p) => p.id === 'p_2')?.mapFilled).toBe(false);
    expect(decoded.value.people[0]!.activeSeller).toBe(true);
    expect(decoded.value.qualifications[0]!.caso.culture).toEqual({ answer: 'partly', note: 'Same pace' });
    expect(decoded.issues).toEqual([]);
  });

  it('leaves out a row with a yes/no cell it cannot read', () => {
    const wb = encoded();
    setCell(wb, T.person, 1, 'Active seller', 'maybe');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([{ tab: 'People', row: 2, message: 'Active seller must be "yes" or empty' }]);
    expect(decoded.value.people.map((e) => e.id)).toEqual(['e_2']);
  });

  it('flags rows that break core rules, naming the column', () => {
    const wb = encoded();
    setCell(wb, T.account, 3, 'Target customer type', '');
    setCell(wb, T.partner, 1, 'Partner account', '');
    setCell(wb, T.partner, 2, 'Step', 'Researched');
    setCell(wb, T.person, 1, 'Partner account', '');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([
      { tab: 'Accounts', row: 4, message: 'Target customer type is empty' },
      { tab: 'Partners', row: 2, message: 'Partner account is empty' },
      { tab: 'Partners', row: 3, message: 'Step: A step only applies in recruitment.' },
      { tab: 'Partners', row: 5, message: 'Partner account: no row on the "Accounts" tab has this ID, or that row can’t be read' },
      { tab: 'People', row: 2, message: 'Partner account is empty' },
    ]);
    expect(decoded.value.accounts.map((a) => a.id)).toEqual(['a_1', 'a_2']);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_3']);
    expect(decoded.value.people.map((e) => e.id)).toEqual(['e_2']);
  });

  it('keeps a person with an email it cannot read, holding it empty', () => {
    const wb = encoded();
    setCell(wb, T.person, 1, 'Email', 'eva at acme');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([{ tab: 'People', row: 2, message: 'Email must be an email address or empty' }]);
    expect(decoded.value.people[0]).toMatchObject({ id: 'e_1', email: null });
    expect(decoded.unreadable.get('e_1')).toEqual(new Set(['email']));
  });

  it('converts serial dates and flags other date formats', () => {
    const wb = encoded();
    setCell(wb, T.partner, 2, 'Signed date', 46316); // 2026-10-21
    setCell(wb, T.call, 1, 'Date', '15/10/2026');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners[1]!.signedDate).toBe('2026-10-21');
    expect(decoded.issues).toEqual([{ tab: 'Calls', row: 2, message: 'Date: use a date like 2026-10-21 (YYYY-MM-DD)' }]);
    expect(decoded.value.calls).toEqual([]);
  });

  it('keeps a row with an unreadable Updated cell and says it will be reset', () => {
    const wb = encoded();
    setCell(wb, T.marketLink, 1, 'Updated', 'last Tuesday');
    const decoded = decodeOk(wb);
    expect(decoded.value.marketLinks[0]).toEqual({ ...richBook().marketLinks[0], updatedAt: null });
    expect(decoded.issues).toEqual([
      { tab: 'Market links', row: 2, message: "Updated: couldn't read this timestamp; it will be reset on the next save" },
    ]);
  });

  it('reads an Updated timestamp typed without an offset as UTC, whatever the host time zone', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const wb = encoded();
      setCell(wb, T.marketLink, 1, 'Updated', '2026-10-21T10:00');
      setCell(wb, T.person, 1, 'Updated', '2026-10-21 10:00:30');
      setCell(wb, T.call, 1, 'Updated', '2026-10-21');
      setCell(wb, T.partner, 1, 'Updated', 46316.5);
      const decoded = decodeOk(wb);
      expect(decoded.value.marketLinks[0]!.updatedAt).toBe('2026-10-21T10:00:00.000Z');
      expect(decoded.value.people[0]!.updatedAt).toBe('2026-10-21T10:00:30.000Z');
      expect(decoded.value.calls[0]!.updatedAt).toBe('2026-10-21T00:00:00.000Z');
      expect(decoded.value.partners[0]!.updatedAt).toBe('2026-10-21T12:00:00.000Z');
      expect(decoded.issues).toEqual([]);
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });

  it('keeps the offset of an Updated timestamp that has one', () => {
    const wb = encoded();
    setCell(wb, T.marketLink, 1, 'Updated', '2026-10-21T10:00+02:00');
    setCell(wb, T.person, 1, 'Updated', '2026-10-21 10:00Z');
    const decoded = decodeOk(wb);
    expect(decoded.value.marketLinks[0]!.updatedAt).toBe('2026-10-21T08:00:00.000Z');
    expect(decoded.value.people[0]!.updatedAt).toBe('2026-10-21T10:00:00.000Z');
  });

  it('reads an empty Updated by as someone in the sheet, without an issue', () => {
    const wb = encoded();
    setCell(wb, T.person, 1, 'Updated by', ' ');
    const decoded = decodeOk(wb);
    expect(decoded.value.people[0]!.updatedBy).toBe('Someone in the sheet');
    expect(decoded.issues).toEqual([]);
  });

  it('keeps unknown columns where an encoder can put them back', () => {
    const wb = encoded();
    wb[T.partner] = wb[T.partner]!.map((row, i) => [...row, i === 0 ? 'My notes' : `note ${i}`]);
    const original = wb[T.partner]![2]!.slice();
    const decoded = decodeOk(wb);
    expect(decoded.value.partners).toEqual(richBook().partners);
    const p2 = decoded.value.partners.find((p) => p.id === 'p_2')!;
    const location = decoded.locations.get('p_2')!;
    expect(encodeRow(PARTNERS_LAYOUT.columns.partner, p2, decoded.columns.partner, wb[location.tab]![location.row - 1])).toEqual(original);
    expect(original.at(-1)).toBe('note 2');
  });

  it('reads columns in any order', () => {
    const wb = encoded();
    wb[T.call] = wb[T.call]!.map((row) => row.slice().reverse());
    const decoded = decodeOk(wb);
    expect(decoded.value.calls).toEqual(richBook().calls);
    const location = decoded.locations.get('k_1')!;
    expect(encodeRow(PARTNERS_LAYOUT.columns.call, decoded.value.calls[0]!, decoded.columns.call, [])).toEqual(wb[location.tab]![location.row - 1]);
  });

  it('decodes rows without an ID under a provisional id', () => {
    const wb = encoded();
    setCell(wb, T.partner, 4, 'ID', '');
    setCell(wb, T.partner, 3, 'ID', ' ');
    setCell(wb, T.partner, 3, 'Stage', 'Pending');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_2', 'tmp_partner_5']);
    expect(decoded.missingIds).toEqual([{ entity: 'partner', row: 5, provisionalId: 'tmp_partner_5' }]);
    expect(decoded.locations.get('tmp_partner_5')).toEqual({ entity: 'partner', tab: 'Partners', row: 5 });
    expect(decoded.issues).toEqual([{ tab: 'Partners', row: 4, message: 'Stage must be one of Recruitment, Onboarding, Growth, Expansion, Exit' }]);
  });

  it('keeps both copies of a pasted row and flags the duplicate id', () => {
    const wb = encoded();
    wb[T.person]!.push(wb[T.person]![1]!.slice());
    const decoded = decodeOk(wb);
    expect(decoded.value.people.map((e) => e.id)).toEqual(['e_1', 'e_2', 'tmp_person_4']);
    expect(decoded.missingIds).toEqual([{ entity: 'person', row: 4, provisionalId: 'tmp_person_4' }]);
    expect(decoded.issues).toEqual([{ tab: 'People', row: 4, message: 'Duplicate ID: a new one will be assigned on the next save' }]);
  });

  it('skips blank rows silently', () => {
    const wb = encoded();
    wb[T.partner]!.splice(2, 0, ['', null, '   ']);
    wb[T.partner]!.push([]);
    const decoded = decodeOk(wb);
    expect(decoded.value.partners).toEqual(richBook().partners);
    expect(decoded.issues).toEqual([]);
  });

  it('keeps a row that points to a deleted partner, for the app to flag', () => {
    const wb = encoded();
    wb[T.partner]!.splice(1, 1);
    const decoded = decodeOk(wb);
    expect(decoded.value.calls.find((k) => k.id === 'k_1')?.partnerId).toBe('p_1');
    expect(decoded.issues).toEqual([]);
  });

  it('keeps a person whose company is gone, for the app to flag', () => {
    const wb = encoded();
    wb[T.account]!.splice(1, 1);
    wb[T.partner] = wb[T.partner]!.filter((row) => row[1] !== 'a_1');
    const decoded = decodeOk(wb);
    expect(decoded.value.people.find((e) => e.id === 'e_1')?.accountId).toBe('a_1');
    expect(decoded.issues).toEqual([]);
  });

  it('leaves out a partner type whose company isn’t on the Accounts tab, counts it, and never writes it', () => {
    const wb = encoded();
    setCell(wb, T.partner, 2, 'Partner account', 'a_gone1');
    const decoded = decodeOk(wb);
    expect(decoded.issues).toEqual([
      { tab: 'Partners', row: 3, message: 'Partner account: no row on the "Accounts" tab has this ID, or that row can’t be read' },
    ]);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_3', 'p_4']);
    expect(decoded.locations.has('p_2')).toBe(false);
    expect(decoded.unreadable.has('p_2')).toBe(false);
    // Its market link and its company's people stay, for the app to flag.
    expect(decoded.value.marketLinks.map((l) => l.id)).toEqual(['l_1', 'l_2']);
    expect(decoded.value.people.map((e) => e.id)).toEqual(['e_1', 'e_2']);
  });

  it('leaves out the partner types of a company whose row can’t be read, without an ID of its own', () => {
    const wb = encoded();
    setCell(wb, T.account, 1, 'Company', ' ');
    setCell(wb, T.partner, 3, 'ID', '');
    const decoded = decodeOk(wb);
    expect(decoded.issues.map((i) => [i.tab, i.row])).toEqual([['Accounts', 2], ['Partners', 2], ['Partners', 4]]);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_2', 'p_4']);
    expect(decoded.missingIds).toEqual([]);
  });

  it('never puts what a cell holds into an issue', () => {
    const wb = encoded();
    setCell(wb, T.partner, 1, 'Stage', 'SECRET-1');
    setCell(wb, T.partner, 2, 'Desk: Capability', 'SECRET-2');
    setCell(wb, T.person, 1, 'Email', 'SECRET-3');
    setCell(wb, T.call, 1, 'Date', 'SECRET-4');
    setCell(wb, T.marketLink, 1, 'Updated', 'SECRET-5');
    setCell(wb, T.person, 2, 'Active seller', 'SECRET-6');
    setCell(wb, T.partner, 3, 'Signed date', 'SECRET-7');
    setCell(wb, T.account, 2, 'Target customer type', 'SECRET-8');
    setCell(wb, T.partner, 4, 'Partner account', 'SECRET-9');
    const decoded = decodeOk(wb);
    // The Beta AG row is left out, and with it Beta's partner (p_2), which already had an issue of its own.
    expect(decoded.issues).toHaveLength(10);
    for (const issue of decoded.issues) expect(issue.message).not.toContain('SECRET');
  });
});

describe('decodePartnerBook: a partner type’s program and level', () => {
  const PARTNERS = T.partner;

  it('writes the current version, with Program and Level on the Partners tab, and reads them back', () => {
    const wb = encoded();
    expect(wb['_meta']![1]).toEqual(['schemaVersion', 5]);
    const header = wb[PARTNERS]![0]!;
    expect(header).toContain('Program');
    expect(header).toContain('Level');
    expect(wb[PARTNERS]![2]![header.indexOf('Program')]).toBe('pg_dach0001');
    expect(wb[PARTNERS]![2]![header.indexOf('Level')]).toBe('Preferred');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners.map((p) => [p.id, p.programId, p.level])).toEqual([
      ['p_1', null, null], ['p_2', 'pg_dach0001', 'pref'], ['p_3', null, null], ['p_4', null, null],
    ]);
    expect(decoded.upgrade).toEqual([]);
  });

  it('reads a version 2 file with no program links, and says how the next save upgrades it', () => {
    const v2 = asPartnersVersion2(encoded());
    // A column the person added, after the app's own.
    const width = v2[PARTNERS]![0]!.length;
    v2[PARTNERS]![0]![width] = 'My notes';
    v2[PARTNERS]![3]![width] = 'Call in May';
    const decoded = decodeOk(v2);
    expect(decoded.issues).toEqual([]);
    expect(decoded.value).toEqual({
      ...richBook(), partners: richBook().partners.map((p) => ({ ...p, programId: null, level: null, mapHealth: null, mapNextMilestone: null })),
    });
    // The new columns go after every column in use, the person's own included, version 3's first.
    expect(decoded.columns.partner.programId).toBe(width + 1);
    expect(decoded.columns.partner.level).toBe(width + 2);
    expect(decoded.columns.partner.mapHealth).toBe(width + 3);
    expect(decoded.columns.partner.mapNextMilestone).toBe(width + 4);
    expect(decoded.upgrade).toEqual([
      { tab: PARTNERS, row: 1, col: width + 1, value: 'Program', anchorCol: 0 },
      { tab: PARTNERS, row: 1, col: width + 2, value: 'Level', anchorCol: 0 },
      { tab: PARTNERS, row: 1, col: width + 3, value: 'MAP health', anchorCol: 0 },
      { tab: PARTNERS, row: 1, col: width + 4, value: 'Next milestone', anchorCol: 0 },
      ...PROPOSALS_UPGRADE,
      { tab: '_meta', row: 2, col: 1, value: 5, anchorCol: 0 },
    ]);
  });

  it('keeps a Program or Level column a version 2 file already has, and adds only the other', () => {
    const v2 = asPartnersVersion2(encoded());
    const width = v2[PARTNERS]![0]!.length;
    v2[PARTNERS]![0]![width] = 'level';
    const decoded = decodeOk(v2);
    expect(decoded.columns.partner.level).toBe(width);
    expect(decoded.upgrade.filter((c) => c.tab === PARTNERS)).toEqual([
      { tab: PARTNERS, row: 1, col: width + 1, value: 'Program', anchorCol: 0 },
      { tab: PARTNERS, row: 1, col: width + 2, value: 'MAP health', anchorCol: 0 },
      { tab: PARTNERS, row: 1, col: width + 3, value: 'Next milestone', anchorCol: 0 },
    ]);
  });

  it('still reads a version 1 file as old, never upgraded', () => {
    const wb = asPartnersVersion2(encoded());
    wb['_meta']![1]![1] = 1;
    expect(decodeError(wb)).toMatchObject({ kind: 'old_version' });
  });

  it('leaves out a row whose Level can’t be read, like any unreadable list value', () => {
    const wb = encoded();
    setCell(wb, PARTNERS, 2, 'Level', 'Gold');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_3', 'p_4']);
    expect(decoded.issues).toEqual([{ tab: PARTNERS, row: 3, message: 'Level must be one of Registered, Preferred' }]);
    expect(decoded.locations.has('p_2')).toBe(false);
  });

  it('leaves out a row with a level and no program', () => {
    const wb = encoded();
    setCell(wb, PARTNERS, 2, 'Program', '');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners.map((p) => p.id)).toEqual(['p_1', 'p_3', 'p_4']);
    expect(decoded.issues).toEqual([{ tab: PARTNERS, row: 3, message: 'Level: Pick a program before a level.' }]);
  });

  it('reads a level typed by hand in any case, and a program without a level as no level', () => {
    const wb = encoded();
    setCell(wb, PARTNERS, 2, 'Level', 'registered');
    setCell(wb, PARTNERS, 1, 'Program', 'pg_dach0001');
    const partners = decodeOk(wb).value.partners;
    expect(partners.find((p) => p.id === 'p_2')!.level).toBe('reg');
    expect(partners.find((p) => p.id === 'p_1')).toMatchObject({ programId: 'pg_dach0001', level: null });
  });
});

describe('decodePartnerBook: a partner type’s MAP health and next milestone (version 4)', () => {
  const PARTNERS = T.partner;

  it('writes them as a label and a date, and reads them back', () => {
    const wb = encoded();
    const header = wb[PARTNERS]![0]!;
    expect(wb[PARTNERS]![2]![header.indexOf('MAP health')]).toBe('At risk');
    expect(wb[PARTNERS]![2]![header.indexOf('Next milestone')]).toBe('2026-11-20');
    expect(decodeOk(wb).value.partners.map((p) => [p.id, p.mapHealth, p.mapNextMilestone])).toEqual([
      ['p_1', null, null], ['p_2', 'at_risk', '2026-11-20'], ['p_3', null, null], ['p_4', null, null],
    ]);
  });

  it('reads a version 3 file with no MAP fields, and says how the next save upgrades it', () => {
    const v3 = asPartnersVersion3(encoded());
    const width = v3[PARTNERS]![0]!.length;
    v3[PARTNERS]![0]![width] = 'My notes';
    v3[PARTNERS]![2]![width] = 'Call in May';
    const decoded = decodeOk(v3);
    expect(decoded.issues).toEqual([]);
    expect(decoded.value).toEqual({ ...richBook(), partners: richBook().partners.map((p) => ({ ...p, mapHealth: null, mapNextMilestone: null })) });
    expect(decoded.columns.partner.mapHealth).toBe(width + 1);
    expect(decoded.columns.partner.mapNextMilestone).toBe(width + 2);
    expect(decoded.upgrade).toEqual([
      { tab: PARTNERS, row: 1, col: width + 1, value: 'MAP health', anchorCol: 0 },
      { tab: PARTNERS, row: 1, col: width + 2, value: 'Next milestone', anchorCol: 0 },
      ...PROPOSALS_UPGRADE,
      { tab: '_meta', row: 2, col: 1, value: 5, anchorCol: 0 },
    ]);
  });

  it('keeps a row whose MAP health or next milestone can’t be read, with that value empty', () => {
    const wb = encoded();
    setCell(wb, PARTNERS, 2, 'MAP health', 'Fine');
    setCell(wb, PARTNERS, 1, 'Next milestone', 'soon');
    const decoded = decodeOk(wb);
    expect(decoded.value.partners.map((p) => [p.id, p.mapHealth, p.mapNextMilestone])).toEqual([
      ['p_1', null, null], ['p_2', null, '2026-11-20'], ['p_3', null, null], ['p_4', null, null],
    ]);
    expect(decoded.issues).toEqual([
      { tab: PARTNERS, row: 2, message: 'Next milestone: use a date like 2026-10-21 (YYYY-MM-DD)' },
      { tab: PARTNERS, row: 3, message: 'MAP health must be one of On track, At risk, Off track' },
    ]);
    expect(decoded.unreadable.get('p_2')).toEqual(new Set(['mapHealth']));
    expect(decoded.unreadable.get('p_1')).toEqual(new Set(['mapNextMilestone']));
  });
});

describe('decodePartnerBook: the Proposals tab (version 5)', () => {
  const PROPOSALS = 'Proposals';

  it('writes every Proposals row with its lists as labels, and reads them back', () => {
    const wb = encoded(bookWithProposals());
    expect(wb[PROPOSALS]![0]).toEqual(PROPOSALS_HEADER);
    expect(wb[PROPOSALS]![2]).toEqual([
      'r_2', 'prp_2', 'New partner', '', '', 'm_abcdefghij', 'h_1', 'Zeta GmbH', 'New partner', 'Zeta GmbH', 'Website: zeta.example\nCountry: Austria',
      'Sells to IT firms', 'Claude for Ruth', 'Rejected', 'Too small', '2026-10-01T09:00:00.000Z', '2026-10-02T08:00:00.000Z',
      '2026-10-31T09:00:00.000Z', '', '2026-10-02T08:00:00.000Z', 'Ruth',
    ]);
    const decoded = decodeOk(wb);
    expect(decoded.value).toEqual(bookWithProposals());
    expect(decoded.issues).toEqual([]);
    expect(decoded.locations.get('r_3')).toEqual({ entity: 'proposalItem', tab: PROPOSALS, row: 4 });
  });

  it('writes a deals proposal’s rows, one per deal with its paste columns in Details, and reads them back', () => {
    const deal = (id: string, proposed: string, details: string, status: 'waiting' | 'accepted' | 'rejected' = 'waiting') => ({
      id, proposalId: 'prp_4', kind: 'deals' as const, accountId: 'a_1', partnerId: 'p_1', marketId: null, hypothesisId: null, about: 'Acme',
      what: 'deal' as const, proposed, details, evidence: 'Read from Pipedrive', proposedBy: 'Desk Agent for Ruth', status, answerNote: '',
      proposedOn: '2026-11-30T09:00:00.000Z', answeredOn: status === 'waiting' ? null : '2026-11-30T10:00:00.000Z',
      expiresOn: '2026-12-30T09:00:00.000Z', targetUpdated: null, updatedAt: '2026-11-30T09:00:00.000Z', updatedBy: 'Desk Agent for Ruth',
    });
    const book = {
      ...bookWithProposals(),
      proposalItems: [
        deal('r_4', 'Contoso', 'Deal: Rollout\nValue: 12,000\nStatus: Won\nClosed on: 2026-10-31\nNext step: Kick-off\non Monday', 'accepted'),
        deal('r_5', 'Fabrikam', 'Brought by: Us', 'rejected'),
      ],
    };
    const wb = encoded(book);
    expect(wb[PROPOSALS]![1]).toEqual([
      'r_4', 'prp_4', 'Deals', 'a_1', 'p_1', '', '', 'Acme', 'Deal', 'Contoso',
      'Deal: Rollout\nValue: 12,000\nStatus: Won\nClosed on: 2026-10-31\nNext step: Kick-off\non Monday', 'Read from Pipedrive',
      'Desk Agent for Ruth', 'Accepted', '', '2026-11-30T09:00:00.000Z', '2026-11-30T10:00:00.000Z', '2026-12-30T09:00:00.000Z', '',
      '2026-11-30T09:00:00.000Z', 'Desk Agent for Ruth',
    ]);
    const decoded = decodeOk(wb);
    expect(decoded.value).toEqual(book);
    expect(decoded.issues).toEqual([]);
    // Typed by hand, the lists read in any case.
    setCell(wb, PROPOSALS, 2, 'Kind', 'deals');
    setCell(wb, PROPOSALS, 2, 'What', 'DEAL');
    expect(decodeOk(wb).value.proposalItems[1]).toMatchObject({ kind: 'deals', what: 'deal' });
  });

  it('reads the lists typed by hand, and leaves out a row whose Status or Kind can’t be read', () => {
    const wb = encoded(bookWithProposals());
    setCell(wb, PROPOSALS, 1, 'What', 'credibility (desk check)');
    setCell(wb, PROPOSALS, 2, 'Status', 'Maybe');
    setCell(wb, PROPOSALS, 3, 'Kind', '');
    const decoded = decodeOk(wb);
    expect(decoded.value.proposalItems.map((r) => [r.id, r.what])).toEqual([['r_1', 'desk.credibility']]);
    expect(decoded.issues).toEqual([
      { tab: PROPOSALS, row: 3, message: 'Status must be one of Waiting, Accepted, Rejected, Withdrawn, Replaced, Expired, Not sent' },
      { tab: PROPOSALS, row: 4, message: 'Kind is empty' },
    ]);
  });

  it('keeps a row with an unreadable Answered on or Target updated, holding it empty, and says which value it could not read', () => {
    const wb = encoded(bookWithProposals());
    setCell(wb, PROPOSALS, 1, 'Target updated', 'last Tuesday');
    setCell(wb, PROPOSALS, 2, 'Answered on', 'yesterday');
    const decoded = decodeOk(wb);
    expect(decoded.value.proposalItems.map((r) => r.id)).toEqual(['r_1', 'r_2', 'r_3']);
    expect(decoded.value.proposalItems[0]).toEqual({ ...bookWithProposals().proposalItems[0], targetUpdated: null });
    expect(decoded.value.proposalItems[1]).toEqual({ ...bookWithProposals().proposalItems[1], answeredOn: null });
    expect(decoded.unreadable).toEqual(new Map([['r_1', new Set(['targetUpdated'])], ['r_2', new Set(['answeredOn'])]]));
    expect(decoded.issues.map((i) => [i.tab, i.row])).toEqual([[PROPOSALS, 2], [PROPOSALS, 3]]);
  });

  it('a version 4 file reads with no proposal rows and no issue', () => {
    const v4 = asPartnersVersion4(encoded());
    expect(v4[PROPOSALS]).toBeUndefined();
    const decoded = decodeOk(v4);
    expect(decoded.value).toEqual({ ...richBook(), proposalItems: [] });
    expect(decoded.issues).toEqual([]);
    expect(decoded.columns.proposalItem).toEqual(Object.fromEntries(PARTNERS_LAYOUT.columns.proposalItem.map((c, i) => [c.key, i])));
  });

  it('upgrade 4 to 5 adds the Proposals header row and sets _meta to 5', () => {
    const v4 = asPartnersVersion4(encoded());
    expect(v4['_meta']![1]).toEqual(['schemaVersion', 4]);
    expect(decodeOk(v4).upgrade).toEqual([...PROPOSALS_UPGRADE, { tab: '_meta', row: 2, col: 1, value: 5, anchorCol: 0 }]);
    // A Proposals tab a save made before its header was written is empty: it gets the header too.
    const empty = { ...v4, [PROPOSALS]: [[], ['']] };
    expect(decodeOk(empty).upgrade).toEqual([...PROPOSALS_UPGRADE, { tab: '_meta', row: 2, col: 1, value: 5, anchorCol: 0 }]);
    // A current file has nothing to upgrade.
    expect(decodeOk(encoded()).upgrade).toEqual([]);
  });

  it('a Proposals tab with anything in it is left alone and the decoder names the missing column', () => {
    const v4 = asPartnersVersion4(encoded());
    // A tab of the person's own that happens to have the name.
    v4[PROPOSALS] = [['Idea', 'Who'], ['Ask Acme about training', 'Ruth']];
    expect(decodeError(v4)).toEqual({ kind: 'missing_column', tab: PROPOSALS, message: 'The "Proposals" tab is missing the "ID" column' });
    // Nor does it get the header when the tab only lacks some columns: those are named.
    const partial = asPartnersVersion4(encoded());
    partial[PROPOSALS] = [PROPOSALS_HEADER.filter((h) => h !== 'Evidence or reason')];
    expect(decodeError(partial)).toEqual({
      kind: 'missing_column', tab: PROPOSALS, message: 'The "Proposals" tab is missing the "Evidence or reason" column',
    });
  });

  it('names a missing Proposals tab in a version 5 file', () => {
    const wb = encoded();
    delete wb[PROPOSALS];
    expect(decodeError(wb)).toEqual({ kind: 'missing_tab', tab: PROPOSALS, message: 'The "Proposals" tab is missing' });
  });
});

describe('decodeDeals: the Registrations tab', () => {
  const REGISTRATIONS = 'Registrations';
  const REGISTRATIONS_HEADER = [
    'ID', 'Partner', 'Registered by', 'Customer', 'Customer website', 'Deal', 'Value', 'Work so far', 'Registered at', 'Registered on',
    'Answer by', 'State', 'Answered on', 'Reason', 'Note', 'Protected until', 'Extended on', 'Deal ID', 'Updated', 'Updated by',
  ];
  /** The cells a save writes into a Deals file without the tab: its header row, and no version change. */
  const REGISTRATIONS_UPGRADE = REGISTRATIONS_HEADER.map((value, col) => ({ tab: REGISTRATIONS, row: 1, col, value, anchorCol: null }));
  const at = '2026-11-27T09:30:00.000Z';
  const waiting = {
    id: 'dr_wait01', partnerId: 'p_res001', registeredById: 'e_lena01', customer: 'Northwind GmbH', customerWebsite: 'northwind.example',
    name: '', value: null, workDone: 'Two calls with their IT lead.', registeredAt: at, registeredOn: '2026-11-27',
    answerBy: '2026-11-29T09:30:00.000Z', state: 'waiting', answeredOn: null, reason: null, note: '', protectedUntil: null, extendedOn: null,
    dealId: null, updatedAt: at, updatedBy: 'Lena Ortiz (by link)',
  } as const;
  const book = (): DealBook => ({
    companyId: 'co_test000001',
    deals: [{
      id: 'd_acc001', partnerId: 'p_res001', customer: 'Contoso', customerWebsite: 'contoso.example', name: 'Rollout', value: 24000, status: 'open',
      stage: 'registered', stageSince: '2026-11-28', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: 'e_lena01', nextStep: '',
      lead: null, crmId: null, updatedAt: at, updatedBy: 'Anna',
    }],
    registrations: [
      { ...waiting },
      {
        ...waiting, id: 'dr_acc001', customer: 'Contoso', customerWebsite: 'contoso.example', name: 'Rollout', value: 24000, state: 'accepted',
        answeredOn: '2026-11-28', protectedUntil: '2027-02-25', extendedOn: '2026-12-01', dealId: 'd_acc001', updatedBy: 'Anna',
      },
      { ...waiting, id: 'dr_dec001', customer: 'Litware', customerWebsite: 'litware.example', state: 'declined', answeredOn: '2026-11-28', reason: 'further', note: 'Fabrikam is further along.' },
    ],
    dealFlows: [], crm: [],
  });
  const encodedDeals = (b: DealBook = book()) => encodeDeals(b, { appUrl: 'https://desk.test/deals' });
  /** The file as the version before the tab left it. */
  const withoutTab = () => {
    const wb = encodedDeals();
    delete wb[REGISTRATIONS];
    return wb;
  };

  it('writes the tab after Deals, with every field and its lists as labels, and reads it back', () => {
    const wb = encodedDeals();
    expect(Object.keys(wb)).toEqual(['Start here', 'Deals', REGISTRATIONS, 'Deal flow', 'CRM', '_meta']);
    expect(wb[REGISTRATIONS]![0]).toEqual(REGISTRATIONS_HEADER);
    expect(wb[REGISTRATIONS]![2]).toEqual([
      'dr_acc001', 'p_res001', 'e_lena01', 'Contoso', 'contoso.example', 'Rollout', 24000, 'Two calls with their IT lead.', at, '2026-11-27',
      '2026-11-29T09:30:00.000Z', 'Accepted', '2026-11-28', '', '', '2027-02-25', '2026-12-01', 'd_acc001', at, 'Anna',
    ]);
    expect(wb[REGISTRATIONS]![3]!.slice(11, 15)).toEqual(['Declined', '2026-11-28', 'Another partner further along', 'Fabrikam is further along.']);
    expect(wb['_meta']![1]).toEqual(['schemaVersion', 4]);
    const decoded = decodeDealsOk(wb);
    expect(decoded.value).toEqual(book());
    expect(decoded.issues).toEqual([]);
    expect(decoded.upgrade).toEqual([]);
    expect(decoded.locations.get('dr_dec001')).toEqual({ entity: 'registration', tab: REGISTRATIONS, row: 4 });
  });

  it('reads a file without the tab with all its deals and no registrations, and its upgrade is the header row alone', () => {
    const decoded = decodeDealsOk(withoutTab());
    expect(decoded.value).toEqual({ ...book(), registrations: [] });
    expect(decoded.issues).toEqual([]);
    // No `_meta` cell: the file stays at its version, 4.
    expect(decoded.upgrade).toEqual(REGISTRATIONS_UPGRADE);
    expect(decoded.columns.registration).toEqual(Object.fromEntries(DEALS_LAYOUT.columns.registration.map((c, i) => [c.key, i])));
    // A tab a save made before its header was written is empty: it gets the header too.
    for (const empty of [[], [[]], [[''], []]]) {
      const decodedEmpty = decodeDealsOk({ ...withoutTab(), [REGISTRATIONS]: empty });
      expect(decodedEmpty.value.registrations).toEqual([]);
      expect(decodedEmpty.upgrade).toEqual(REGISTRATIONS_UPGRADE);
    }
  });

  it('names a missing column of a tab with anything in it, and leaves the tab alone', () => {
    const renamed = encodedDeals();
    renamed[REGISTRATIONS]![0] = REGISTRATIONS_HEADER.map((h) => (h === 'Customer website' ? 'Website' : h));
    expect(decodeDeals(renamed)).toEqual({
      ok: false, error: { kind: 'missing_column', tab: REGISTRATIONS, message: 'The "Registrations" tab is missing the "Customer website" column' },
    });
    // A tab of the person's own that happens to have the name, with no ID column: the message asks them to rename it.
    const theirs = { ...withoutTab(), [REGISTRATIONS]: [['Idea', 'Who'], ['Ask Contoso about training', 'Ben Kim']] };
    expect(decodeDeals(theirs)).toEqual({
      ok: false,
      error: { kind: 'missing_column', tab: REGISTRATIONS, message: 'Rename your tab "Registrations". PartnerStandard Desk needs that name for its "Registrations" tab.' },
    });
  });

  it('leaves out a row whose State, Reason, Value or times can’t be read, and says why', () => {
    const wb = encodedDeals();
    setCell(wb, REGISTRATIONS, 1, 'State', 'Maybe');
    setCell(wb, REGISTRATIONS, 2, 'Value', 'abc');
    setCell(wb, REGISTRATIONS, 3, 'Reason', 'Busy');
    const decoded = decodeDealsOk(wb);
    expect(decoded.value.registrations).toEqual([]);
    expect(decoded.value.deals).toEqual(book().deals);
    expect(decoded.issues).toEqual([
      { tab: REGISTRATIONS, row: 2, message: 'State must be one of Waiting, Accepted, Declined' },
      { tab: REGISTRATIONS, row: 3, message: 'Value must be a number, like 12000 or 12.5, or empty' },
      { tab: REGISTRATIONS, row: 4, message: 'Reason must be one of Already known, Details missing, Another partner further along' },
    ]);
    for (const [header, typed] of [['Registered at', 'last Tuesday'], ['Registered on', 'next spring'], ['Answer by', 'soon']] as const) {
      const times = encodedDeals();
      setCell(times, REGISTRATIONS, 1, header, typed);
      const read = decodeDealsOk(times);
      expect(read.value.registrations.map((r) => r.id), header).toEqual(['dr_acc001', 'dr_dec001']);
      expect(read.issues.map((i) => [i.tab, i.row]), header).toEqual([[REGISTRATIONS, 2]]);
    }
  });

  it('keeps a row with an unreadable Answered on, Protected until or Extended on, holding it empty', () => {
    const wb = encodedDeals();
    setCell(wb, REGISTRATIONS, 2, 'Protected until', 'end of February');
    setCell(wb, REGISTRATIONS, 2, 'Extended on', 'last week');
    setCell(wb, REGISTRATIONS, 3, 'Answered on', 'yesterday');
    const decoded = decodeDealsOk(wb);
    const [, accepted, declined] = book().registrations;
    expect(decoded.value.registrations).toEqual([book().registrations[0], { ...accepted, protectedUntil: null, extendedOn: null }, { ...declined, answeredOn: null }]);
    expect(decoded.unreadable).toEqual(new Map([['dr_acc001', new Set(['protectedUntil', 'extendedOn'])], ['dr_dec001', new Set(['answeredOn'])]]));
    expect(decoded.issues.map((i) => [i.tab, i.row])).toEqual([[REGISTRATIONS, 3], [REGISTRATIONS, 3], [REGISTRATIONS, 4]]);
  });

  it('names a missing Deals tab, as before', () => {
    const wb = encodedDeals();
    delete wb['Deals'];
    expect(decodeDeals(wb)).toEqual({ ok: false, error: { kind: 'missing_tab', tab: 'Deals', message: 'The "Deals" tab is missing' } });
  });
});

describe('decodeDeals: the stage columns (version 2)', () => {
  const DEALS = DEALS_LAYOUT.tabs.deal;
  const at = '2026-12-03T09:30:00.000Z';
  const deal = (over: Partial<Deal> = {}): Deal => ({
    id: 'd_dem001', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Rollout', value: 12000,
    status: 'open', stage: 'demo', stageSince: '2026-12-03', closedOn: null, broughtBy: 'partner', ourOwner: 'Anna', partnerOwnerId: 'e_lena01',
    nextStep: 'Demo on Friday', lead: null, crmId: null, updatedAt: at, updatedBy: 'Anna', ...over,
  });
  /** An open deal at Demo, a won one that kept its stage, and an open one at Registered. */
  const book = (): DealBook => ({
    companyId: 'co_test000001',
    deals: [
      deal(),
      deal({ id: 'd_won001', customer: 'Contoso', status: 'won', closedOn: '2026-11-10', stage: 'negotiation', stageSince: '2026-11-02' }),
      deal({ id: 'd_reg001', customer: 'Tailspin', stage: 'registered', stageSince: '2026-11-20' }),
    ],
    registrations: [],
    dealFlows: [], crm: [],
  });
  const encodedDeals = () => encodeDeals(book(), { appUrl: 'https://desk.test/deals' });
  const REGISTRATIONS_UPGRADE = DEALS_LAYOUT.columns.registration.map((c, col) => ({ tab: 'Registrations', row: 1, col, value: c.header, anchorCol: null }));
  const DEAL_FLOW_UPGRADE = DEALS_LAYOUT.columns.dealFlow.map((c, col) => ({ tab: 'Deal flow', row: 1, col, value: c.header, anchorCol: null }));
  const CRM_UPGRADE = DEALS_LAYOUT.columns.crmRow.map((c, col) => ({ tab: 'CRM', row: 1, col, value: c.header, anchorCol: null }));

  it('writes Stage and In this stage since right after Status, as a label and a day, and reads them back', () => {
    const wb = encodedDeals();
    const header = wb[DEALS]![0]!;
    const status = header.indexOf('Status');
    expect(header.slice(status, status + 3)).toEqual(['Status', 'Stage', 'In this stage since']);
    expect(wb[DEALS]![1]!.slice(status + 1, status + 3)).toEqual(['Demo', '2026-12-03']);
    expect(wb[DEALS]![2]!.slice(status, status + 3)).toEqual(['Won', 'Negotiation', '2026-11-02']);
    expect(wb['_meta']![1]).toEqual(['schemaVersion', 4]);
    const decoded = decodeDealsOk(wb);
    expect(decoded.value).toEqual(book());
    expect(decoded.issues).toEqual([]);
    expect(decoded.upgrade).toEqual([]);
  });

  it('reads a version 1 file with no stage, and says how its next save upgrades it: Stage, In this stage since, Who leads, CRM ID, then the Deal flow and CRM tabs, then _meta', () => {
    const v1 = asDealsVersion1(encodedDeals());
    expect(v1['_meta']![1]).toEqual(['schemaVersion', 1]);
    expect(v1['Deal flow']).toBeUndefined();
    // A column the person added, after the app's own.
    const width = v1[DEALS]![0]!.length;
    v1[DEALS]![0]![width] = 'My notes';
    v1[DEALS]![2]![width] = 'Call in May';
    const decoded = decodeDealsOk(v1);
    expect(decoded.issues).toEqual([]);
    expect(decoded.value).toEqual({ ...book(), deals: book().deals.map((d) => ({ ...d, stage: null, stageSince: null })) });
    // The new columns go after every column in use, the person's own included.
    expect(decoded.columns.deal.stage).toBe(width + 1);
    expect(decoded.columns.deal.stageSince).toBe(width + 2);
    expect(decoded.columns.deal.lead).toBe(width + 3);
    expect(decoded.columns.deal.crmId).toBe(width + 4);
    const columns = [
      { tab: DEALS, row: 1, col: width + 1, value: 'Stage', anchorCol: 0 },
      { tab: DEALS, row: 1, col: width + 2, value: 'In this stage since', anchorCol: 0 },
      { tab: DEALS, row: 1, col: width + 3, value: 'Who leads', anchorCol: 0 },
      { tab: DEALS, row: 1, col: width + 4, value: 'CRM ID', anchorCol: 0 },
    ];
    const meta = { tab: '_meta', row: 2, col: 1, value: 4, anchorCol: 0 };
    expect(decoded.upgrade).toEqual([...columns, ...DEAL_FLOW_UPGRADE, ...CRM_UPGRADE, meta]);
    // The same file without the Registrations tab: the four column cells, then the three tabs' header rows, then `_meta` last.
    delete v1['Registrations'];
    expect(decodeDealsOk(v1).upgrade).toEqual([...columns, ...REGISTRATIONS_UPGRADE, ...DEAL_FLOW_UPGRADE, ...CRM_UPGRADE, meta]);
  });

  it('keeps a row whose Stage or In this stage since can’t be read, with that value empty', () => {
    const wb = encodedDeals();
    setCell(wb, DEALS, 1, 'Stage', 'Maybe later');
    setCell(wb, DEALS, 3, 'In this stage since', 'next spring');
    const decoded = decodeDealsOk(wb);
    const [demo, won, registered] = book().deals;
    expect(decoded.value.deals).toEqual([{ ...demo, stage: null }, won, { ...registered, stageSince: null }]);
    expect(decoded.issues).toEqual([
      { tab: DEALS, row: 2, message: 'Stage must be one of Registered, First call, Demo, Negotiation' },
      { tab: DEALS, row: 4, message: 'In this stage since: use a date like 2026-10-21 (YYYY-MM-DD)' },
    ]);
    expect(decoded.unreadable).toEqual(new Map([['d_dem001', new Set(['stage'])], ['d_reg001', new Set(['stageSince'])]]));
    expect([...decoded.locations.keys()]).toEqual(['d_dem001', 'd_won001', 'd_reg001']);
  });
});

describe('decodeDeals at version 3: a deal’s lead and the Deal flow tab', () => {
  const DEALS = DEALS_LAYOUT.tabs.deal;
  const FLOW = DEALS_LAYOUT.tabs.dealFlow;
  const FLOW_HEADER = ['ID', 'Partner', 'Registered', 'First call', 'Demo', 'Negotiation', 'Updated', 'Updated by'];
  const at = '2026-12-03T09:30:00.000Z';
  const deal = (over: Partial<Deal> = {}): Deal => ({
    id: 'd_dem001', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Rollout', value: 12000,
    status: 'open', stage: 'demo', stageSince: '2026-12-03', closedOn: null, broughtBy: 'partner', ourOwner: 'Anna', partnerOwnerId: 'e_lena01',
    nextStep: 'Demo on Friday', lead: null, crmId: null, updatedAt: at, updatedBy: 'Anna', ...over,
  });
  /** A deal that follows the agreement, one we lead at its stage, and the agreements of two partner types. */
  const book = (): DealBook => ({
    companyId: 'co_test000001',
    deals: [deal(), deal({ id: 'd_ours01', customer: 'Contoso', stage: 'negotiation', lead: 'us' })],
    registrations: [],
    dealFlows: [
      { id: 'df_res001', partnerId: 'p_res001', registered: 'partner', first_call: 'partner', demo: 'together', negotiation: 'us', updatedAt: at, updatedBy: 'Anna' },
      { id: 'df_ref001', partnerId: 'p_ref001', registered: null, first_call: 'us', demo: null, negotiation: null, updatedAt: at, updatedBy: 'Desk Agent for Anna' },
    ],
    crm: [],
  });
  const encodedDeals = () => encodeDeals(book(), { appUrl: 'https://desk.test/deals' });
  const DEAL_FLOW_UPGRADE = FLOW_HEADER.map((value, col) => ({ tab: FLOW, row: 1, col, value, anchorCol: null }));
  const CRM_UPGRADE = DEALS_LAYOUT.columns.crmRow.map((c, col) => ({ tab: 'CRM', row: 1, col, value: c.header, anchorCol: null }));

  it('a new file: Who leads after Next step, and Deal flow before _meta', () => {
    const wb = encodedDeals();
    expect(Object.keys(wb)).toEqual(['Start here', 'Deals', 'Registrations', 'Deal flow', 'CRM', '_meta']);
    const header = wb[DEALS]![0]!;
    const next = header.indexOf('Next step');
    expect(header.slice(next, next + 5)).toEqual(['Next step', 'Who leads', 'CRM ID', 'Updated', 'Updated by']);
    expect(wb[DEALS]![1]![next + 1]).toBe('');
    expect(wb[DEALS]![2]![next + 1]).toBe('We lead');
    expect(wb[FLOW]).toEqual([
      FLOW_HEADER,
      ['df_res001', 'p_res001', 'Partner leads', 'Partner leads', 'Together', 'We lead', at, 'Anna'],
      ['df_ref001', 'p_ref001', '', 'We lead', '', '', at, 'Desk Agent for Anna'],
    ]);
    expect(wb['_meta']![1]).toEqual(['schemaVersion', 4]);
    // The Start here tab says what the tab and the column are.
    expect(wb['Start here']!.flat()).toContain(
      '• Deal flow: who leads each stage of a partner’s deals. Who leads on Deals is a change for one deal, for the stage it is at.');
    expect(wb['Start here']!.flat()).toContain('• Use the dropdowns for Status, Stage, Brought by and Who leads.');
    const decoded = decodeDealsOk(wb);
    expect(decoded.value).toEqual(book());
    expect(decoded.issues).toEqual([]);
    expect(decoded.upgrade).toEqual([]);
    expect(decoded.locations.get('df_ref001')).toEqual({ entity: 'dealFlow', tab: FLOW, row: 3 });

    // Typed by hand: a lead reads by its label, its value, or in other letters.
    const typed = encodedDeals();
    setCell(typed, FLOW, 2, 'Registered', 'Partner leads');
    setCell(typed, FLOW, 2, 'Demo', 'together');
    setCell(typed, FLOW, 2, 'Negotiation', 'partner');
    setCell(typed, DEALS, 1, 'Who leads', 'we lead');
    const read = decodeDealsOk(typed);
    expect(read.value.dealFlows[1]).toMatchObject({ registered: 'partner', first_call: 'us', demo: 'together', negotiation: 'partner' });
    expect(read.value.deals[0]!.lead).toBe('us');
    expect(read.issues).toEqual([]);
  });

  it('version 2: every deal as agreed, no agreement; the upgrade is Who leads after the last column in use, CRM ID, the two tabs’ headers, _meta 4 last', () => {
    const v2 = asDealsVersion2(encodedDeals());
    expect(v2['_meta']![1]).toEqual(['schemaVersion', 2]);
    expect(v2[DEALS]![0]).not.toContain('Who leads');
    expect(v2[FLOW]).toBeUndefined();
    // A column the person added, after the app's own.
    const width = v2[DEALS]![0]!.length;
    v2[DEALS]![0]![width] = 'My notes';
    v2[DEALS]![1]![width] = 'Call in May';
    const decoded = decodeDealsOk(v2);
    expect(decoded.issues).toEqual([]);
    expect(decoded.value).toEqual({ ...book(), deals: book().deals.map((d) => ({ ...d, lead: null })), dealFlows: [], crm: [] });
    expect(decoded.columns.deal.lead).toBe(width + 1);
    expect(decoded.upgrade).toEqual([
      { tab: DEALS, row: 1, col: width + 1, value: 'Who leads', anchorCol: 0 },
      { tab: DEALS, row: 1, col: width + 2, value: 'CRM ID', anchorCol: 0 },
      ...DEAL_FLOW_UPGRADE,
      ...CRM_UPGRADE,
      { tab: '_meta', row: 2, col: 1, value: 4, anchorCol: 0 },
    ]);
    // An empty Deal flow tab (a save that made it and stopped before its header) gets the header too.
    for (const empty of [[], [[]], [[''], []]]) {
      expect(decodeDealsOk({ ...asDealsVersion2(encodedDeals()), [FLOW]: empty }).value.dealFlows).toEqual([]);
      // At the current version the upgrade is the tab's header alone.
      expect(decodeDealsOk({ ...encodedDeals(), [FLOW]: empty }).upgrade, JSON.stringify(empty)).toEqual(DEAL_FLOW_UPGRADE);
    }
    // A version 3 file without the tab: only the tab's header, at the same version.
    const withoutTab = encodedDeals();
    delete withoutTab[FLOW];
    expect(decodeDealsOk(withoutTab).upgrade).toEqual(DEAL_FLOW_UPGRADE);
    expect(decodeDealsOk(withoutTab).value).toEqual({ ...book(), dealFlows: [], crm: [] });
  });

  it('an unreadable Who leads or Deal flow lead is held empty with an issue on its tab, the row kept', () => {
    const wb = encodedDeals();
    setCell(wb, DEALS, 2, 'Who leads', 'Ben');
    setCell(wb, FLOW, 1, 'Demo', 'Maybe');
    const decoded = decodeDealsOk(wb);
    const [follows, ours] = book().deals;
    const [res, ref] = book().dealFlows;
    expect(decoded.value.deals).toEqual([follows, { ...ours, lead: null }]);
    expect(decoded.value.dealFlows).toEqual([{ ...res, demo: null }, ref]);
    expect(decoded.issues).toHaveLength(2);
    expect(decoded.issues[0]).toMatchObject({ tab: 'Deals', row: 3 });
    expect(decoded.issues[1]).toMatchObject({ tab: 'Deal flow', row: 2 });
    expect(decoded.issues.map((i) => i.message)).toEqual([
      'Who leads must be one of We lead, Partner leads, Together', 'Demo must be one of We lead, Partner leads, Together',
    ]);
    expect(decoded.unreadable).toEqual(new Map([['d_ours01', new Set(['lead'])], ['df_res001', new Set(['demo'])]]));
    // A Deal flow row without a partner is left out, with an issue.
    const noPartner = encodedDeals();
    setCell(noPartner, FLOW, 2, 'Partner', '');
    const left = decodeDealsOk(noPartner);
    expect(left.value.dealFlows.map((f) => f.id)).toEqual(['df_res001']);
    expect(left.issues).toEqual([{ tab: 'Deal flow', row: 3, message: 'Partner is empty' }]);
  });

  it('names a missing column of the tab, and asks the person to rename a tab of their own with its name', () => {
    const renamed = encodedDeals();
    renamed[FLOW]![0] = FLOW_HEADER.map((h) => (h === 'Demo' ? 'Demo call' : h));
    expect(decodeDeals(renamed)).toEqual({
      ok: false, error: { kind: 'missing_column', tab: FLOW, message: 'The "Deal flow" tab is missing the "Demo" column' },
    });
    const theirs = { ...encodedDeals(), [FLOW]: [['Idea', 'Who'], ['Ask Contoso who runs the demo', 'Ben Kim']] };
    expect(decodeDeals(theirs)).toEqual({
      ok: false, error: { kind: 'missing_column', tab: FLOW, message: 'Rename your tab "Deal flow". PartnerStandard Desk needs that name for its "Deal flow" tab.' },
    });
  });
});

describe('decodeDeals at version 4: a deal’s CRM ID and the CRM tab', () => {
  const DEALS = DEALS_LAYOUT.tabs.deal;
  const CRM = DEALS_LAYOUT.tabs.crmRow;
  const CRM_HEADER = ['ID', 'Kind', 'CRM ID', 'CRM name', 'Desk', 'Updated', 'Updated by'];
  const at = '2026-12-03T09:30:00.000Z';
  const deal = (over: Partial<Deal> = {}): Deal => ({
    id: 'd_dem001', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Rollout', value: 12000,
    status: 'open', stage: 'demo', stageSince: '2026-12-03', closedOn: null, broughtBy: 'unset', ourOwner: 'Anna', partnerOwnerId: null,
    nextStep: '', lead: null, crmId: null, updatedAt: at, updatedBy: 'Anna', ...over,
  });
  const row = (over: Partial<CrmRow>): CrmRow => ({ id: 'cr_stg001', kind: 'stage', crmId: 'stage-a', crmName: 'Qualified', desk: 'first_call', updatedAt: at, updatedBy: 'Desk Sync', ...over });
  const book = (): DealBook => ({
    companyId: 'co_test000001',
    deals: [deal(), deal({ id: 'd_crm001', customer: 'Contoso', crmId: 'crm-opp-1' })],
    registrations: [],
    dealFlows: [],
    crm: [
      row({}),
      row({ id: 'cr_prt001', kind: 'partner', crmId: 'company-a', crmName: 'Contoso', desk: 'a_contoso1' }),
      row({ id: 'cr_pck001', kind: 'pick', crmId: 'Reseller', crmName: 'Reseller', desk: 'p_res001' }),
      row({ id: 'cr_prb001', kind: 'problem', crmId: 'crm-opp-9', crmName: 'Acme renewal', desk: 'no_partner' }),
    ],
  });
  const encodedDeals = () => encodeDeals(book(), { appUrl: 'https://desk.test/deals' });
  const CRM_UPGRADE = CRM_HEADER.map((value, col) => ({ tab: CRM, row: 1, col, value, anchorCol: null }));

  it('a new file: CRM ID after Who leads, the CRM tab before _meta, and both read back', () => {
    const wb = encodedDeals();
    expect(Object.keys(wb)).toEqual(['Start here', 'Deals', 'Registrations', 'Deal flow', 'CRM', '_meta']);
    const header = wb[DEALS]![0]!;
    const lead = header.indexOf('Who leads');
    expect(header.slice(lead, lead + 4)).toEqual(['Who leads', 'CRM ID', 'Updated', 'Updated by']);
    expect(wb[DEALS]![1]![lead + 1]).toBe('');
    expect(wb[DEALS]![2]![lead + 1]).toBe('crm-opp-1');
    expect(wb[CRM]![0]).toEqual(CRM_HEADER);
    expect(wb[CRM]![1]).toEqual(['cr_stg001', 'stage', 'stage-a', 'Qualified', 'first_call', at, 'Desk Sync']);
    expect(wb['_meta']![1]).toEqual(['schemaVersion', 4]);
    expect(wb['Start here']!.flat()).toContain(
      '• CRM: how the stages and companies of a connected CRM match yours. PartnerStandard Desk writes it. CRM ID on Deals is the deal’s ID in the CRM.');
    const decoded = decodeDealsOk(wb);
    expect(decoded.value).toEqual(book());
    expect(decoded.issues).toEqual([]);
    expect(decoded.upgrade).toEqual([]);
    expect(decoded.locations.get('cr_pck001')).toEqual({ entity: 'crmRow', tab: CRM, row: 4 });
  });

  it('version 3: every deal reads as not from a CRM; the upgrade is CRM ID after the last column in use, the CRM header, _meta 4 last', () => {
    const v3 = asDealsVersion3(encodedDeals());
    expect(v3['_meta']![1]).toEqual(['schemaVersion', 3]);
    expect(v3[DEALS]![0]).not.toContain('CRM ID');
    expect(v3[CRM]).toBeUndefined();
    const width = v3[DEALS]![0]!.length;
    v3[DEALS]![0]![width] = 'My notes';
    v3[DEALS]![1]![width] = 'Call in May';
    const decoded = decodeDealsOk(v3);
    expect(decoded.issues).toEqual([]);
    expect(decoded.value).toEqual({ ...book(), deals: book().deals.map((d) => ({ ...d, crmId: null })), crm: [] });
    expect(decoded.columns.deal.crmId).toBe(width + 1);
    expect(decoded.upgrade).toEqual([
      { tab: DEALS, row: 1, col: width + 1, value: 'CRM ID', anchorCol: 0 },
      ...CRM_UPGRADE,
      { tab: '_meta', row: 2, col: 1, value: 4, anchorCol: 0 },
    ]);
  });

  it('a version 4 file without the CRM tab, or with it empty, reads with none; the upgrade is the header alone, at the same version', () => {
    const withoutTab = encodedDeals();
    delete withoutTab[CRM];
    expect(decodeDealsOk(withoutTab).upgrade).toEqual(CRM_UPGRADE);
    expect(decodeDealsOk(withoutTab).value).toEqual({ ...book(), crm: [] });
    for (const empty of [[], [[]], [[''], []]]) {
      const decoded = decodeDealsOk({ ...encodedDeals(), [CRM]: empty });
      expect(decoded.value.crm).toEqual([]);
      expect(decoded.upgrade, JSON.stringify(empty)).toEqual(CRM_UPGRADE);
    }
  });

  it('leaves out a CRM row of a kind it does not know, or without a CRM ID, with an issue on the CRM tab, and keeps the rest', () => {
    const wb = encodedDeals();
    setCell(wb, CRM, 1, 'Kind', 'colour');
    setCell(wb, CRM, 3, 'CRM ID', '');
    const decoded = decodeDealsOk(wb);
    expect(decoded.value.crm.map((r) => r.id)).toEqual(['cr_prt001', 'cr_prb001']);
    expect(decoded.issues).toHaveLength(2);
    expect(decoded.issues[0]).toMatchObject({ tab: 'CRM', row: 2 });
    expect(decoded.issues[1]).toMatchObject({ tab: 'CRM', row: 4 });
    expect([...decoded.locations.keys()]).toContain('cr_prb001');
    expect(decoded.locations.has('cr_stg001')).toBe(false);
  });
});
