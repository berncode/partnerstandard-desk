// The choices of the dropdown that names a deal's partner, for a CRM whose partners are choices (HubSpot): Desk puts one
// per partner company there, named as in Desk and hidden once every partner type of it has ended, and keeps the CRM
// tab's `partner` rows of its own choices; with the account's own dropdown, a person matches partners to its choices
// on Settings. The account's own choices are never Desk's to change (core's planChoices). Events carry ids only, never
// a name.
import {
  accountOwnChoices, planChoices, proposeChoice, sameChoiceLabel, type CrmAdapter, type CrmChoice, type CrmCompany, type CrmDeadline,
  type CrmRow, type CrmSetup, type DealBook, type DealBookChange, type PartnerAccount,
} from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import type { Actor } from './actor';
import { bookOf, writePlan } from './crm-book';
import { crmFailed, fromCrm, keyRefused, type Connected } from './crm-shared';
import { partnerBookOf, stampOf } from './deals';
import type { Deps } from './deps';
import { record, type Failure } from './result';
import { refused } from './shared';

/**
 * How Settings matches partners: Twenty's companies; the account's own dropdown, by its choices; or no step, with
 * Desk's own field (each partner company has Desk's own choice), and before a field is set up.
 */
export type PartnerStep = 'companies' | 'choices' | 'none';

export function partnerStepOf(crm: CrmAdapter, setup: CrmSetup): PartnerStep {
  if (crm.traits.partners === 'companies') return 'companies';
  return setup.partnerLink === 'present' && setup.partnerField !== undefined && !setup.partnerField.ours ? 'choices' : 'none';
}

type PartnerRow = Omit<CrmRow, 'id' | 'kind' | 'updatedAt' | 'updatedBy'>;

/** planChoices with the Partners file as it is now: a type active when it is not at Exit and not marked exited (as `readContext` has it). */
async function choicePlanOf(deps: Deps, actor: Actor, company: string): Promise<
  { ok: true; plan: (book: DealBook) => ReturnType<typeof planChoices> } | Failure
> {
  const partnerBook = await partnerBookOf(deps, actor, company);
  if (!partnerBook.ok) return partnerBook;
  const accounts = partnerBook.book.accounts.map((a) => ({ id: a.id, company: a.company }));
  const partners = partnerBook.book.partners.map((p) => ({ accountId: p.accountId, active: p.stage !== 'exit' && p.exitedDate === null }));
  return { ok: true, plan: (book) => planChoices({ book, accounts, partners }) };
}

/**
 * What a new field is made with (Ruling 7): Desk's own choice for every partner company, with the Deals file's rows of
 * Desk's own choices (an ended partner's stays hidden). A field Desk makes holds Desk's choices only, so a row naming
 * another field's choice or another CRM's company (an earlier match) gives its partner no choice there [builder's
 * call]: the match with Desk's own field drops those rows. Costs if wrong: none known.
 */
export async function deskChoicesOf(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null,
): Promise<{ ok: true; choices: CrmChoice[] } | Failure> {
  const planned = await choicePlanOf(deps, actor, company);
  if (!planned.ok) return planned;
  const read = await bookOf(deps, company, entry?.fileId ?? null);
  if (!read.ok) return read;
  const book = read.snapshot.value;
  const desks = { ...book, crm: book.crm.filter((row) => row.kind !== 'partner' || row.crmId === row.desk) };
  return { ok: true, choices: planned.plan(desks).choices };
}

/** A failure of the choices; `keyRefused` when the CRM refused the key (401 or 403), which marked the connection (Ruling 5). */
export type ChoicesFailure = Failure & { keyRefused?: true };

/**
 * Puts `choices` into the field Desk uses (the contract's `put`), and answers every choice as the CRM wrote it, and
 * whether it wrote. A put the CRM answers 401 or 403 (`auth`, `forbidden`) marks the connection `needs_key` and answers
 * the refused key (Ruling 5), by a person or the job; another failure, in Desk's words.
 */
export async function putDeskChoices(
  deps: Deps, connected: Connected, choices: CrmChoice[], deadline: CrmDeadline,
): Promise<{ ok: true; choices: CrmChoice[]; wrote: boolean } | ChoicesFailure> {
  const { connection, crm, name } = connected;
  if (crm.choices === undefined) return fromCrm({ ok: false, error: 'unavailable', message: '' }, connection.kind);
  const put = await crm.choices.put(choices, deadline);
  if (put.ok) return { ok: true, choices: put.value.choices, wrote: put.value.wrote };
  if (put.error === 'auth' || put.error === 'forbidden') {
    await deps.crmConnections.markNeedsKey(connection.id);
    return { ...keyRefused(name), keyRefused: true };
  }
  return fromCrm(put, connection.kind);
}

/**
 * Puts Desk's choices into the field Desk uses, then writes the CRM tab's rows of those the CRM has (Ruling 8: a choice
 * whose label the field has already is left out, and gets no row): the new rows, and Desk's own rows under the
 * company's new name, as the CRM wrote it. For a CRM whose partners are choices only; for any other, nothing
 * (`snapshot` null). A refused key (`putDeskChoices`) answers it with `keyRefused`; another failure answers it, and
 * nothing is written. Records `crm.sync` with the connection's id, once, when it changed the CRM's choices or wrote
 * rows (Ruling 35: a choice hidden or renamed in the CRM is a change though no row changes).
 */
export async function syncChoices(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null, connected: Connected, deadline: CrmDeadline,
): Promise<{ ok: true; snapshot: Snapshot<DealBook> | null } | ChoicesFailure> {
  const { connection, crm } = connected;
  if (crm.traits.partners !== 'choices' || crm.choices === undefined) return { ok: true, snapshot: null };
  const planned = await choicePlanOf(deps, actor, company);
  if (!planned.ok) return planned;
  const { plan } = planned;
  const read = await bookOf(deps, company, entry?.fileId ?? null);
  if (!read.ok) return read;
  const wanted = plan(read.snapshot.value).choices;
  // No choice of Desk's: nothing to put, and no row to write either (a row comes with its choice).
  if (wanted.length === 0) return { ok: true, snapshot: read.snapshot };
  const put = await putDeskChoices(deps, connected, wanted, deadline);
  if (!put.ok) return put;

  // The rows of the choices as the CRM wrote them, planned again with the file as it is when written.
  const written = new Map(put.choices.map((choice) => [choice.value, choice.label]));
  const rows = (book: DealBook): DealBookChange[] => plan(book).changes.flatMap((change): DealBookChange[] => {
    if (change.kind !== 'crmPut') return [change];
    const label = written.get(change.row.crmId);
    if (label === undefined) return [];
    const old = book.crm.find((row) => row.id === change.row.id);
    return old?.crmName === label ? [] : [{ ...change, row: { ...change.row, crmName: label } }];
  });
  const out = await writePlan(deps, actor, company, entry, rows, stampOf(deps, actor));
  if (!out.ok) return out;
  if (out.wrote || put.wrote) await record(deps, actor, 'crm.sync', out.fileId ?? entry?.fileId ?? '', [connection.id]);
  return { ok: true, snapshot: out.snapshot };
}

/** The choices of the field Desk uses that are the account's own, Desk's left out; a list that fails, the CRM's failure. */
async function theirChoices(
  deps: Deps, connected: Connected, book: DealBook, accounts: readonly PartnerAccount[], deadline: CrmDeadline,
): Promise<{ ok: true; choices: CrmChoice[] } | Failure> {
  const listed = connected.crm.choices === undefined
    ? { ok: false as const, error: 'unavailable' as const, message: '' }
    : await connected.crm.choices.list(deadline);
  if (!listed.ok) return crmFailed(deps, connected.connection, listed);
  return { ok: true, choices: accountOwnChoices(listed.value, book, accounts.map((a) => a.id)) };
}

const asCompany = (choice: CrmChoice): CrmCompany => ({ id: choice.value, name: choice.label, website: '' });

/**
 * The match screen's partners for the account's own dropdown: every partner company at once (`ordered`), no search.
 * Each proposes its saved choice if the field still has it, else the choice with the company's name (`proposeChoice`),
 * else null: a new choice. A partner whose saved row is Desk's own choice proposes null too (it is its new choice).
 */
export async function choiceCandidates(
  deps: Deps, connected: Connected, book: DealBook, accounts: readonly PartnerAccount[], ordered: readonly PartnerAccount[],
  saved: ReadonlyMap<string, CrmCompany>, deadline: CrmDeadline,
): Promise<{ ok: true; choices: CrmChoice[]; partners: { accountId: string; company: string; website: string; proposal: CrmCompany | null; candidates: CrmCompany[] }[] } | Failure> {
  const theirs = await theirChoices(deps, connected, book, accounts, deadline);
  if (!theirs.ok) return theirs;
  const { choices } = theirs;
  const partners = ordered.map((account) => {
    const row = saved.get(account.id);
    const kept = row === undefined ? undefined : choices.find((choice) => choice.value === row.id);
    const proposal = row?.id === account.id ? null : kept ?? proposeChoice(account.company, choices);
    return { accountId: account.id, company: account.company, website: account.website, proposal: proposal && asCompany(proposal), candidates: [] };
  });
  return { ok: true, choices, partners };
}

/**
 * Checks a match of partners to the account's own choices and plans its rows. Each partner named takes a choice of the
 * account's (`crmCompanyId` its value) or a new one (its own account id: `syncChoices` puts it and writes its row after
 * the match); anything else is a choice the field doesn't have, refused as gone. A new choice for a partner whose
 * company name a choice of the account's has, trimmed and in any case, is refused: labels stay unique (Rulings 8, 32).
 * The rows: those of the accounts not named stay while they still name something (Desk's own choice, or a choice the
 * field has; a row of another field or CRM goes [builder's call]), each picked choice for its partner, and a partner's
 * own choice, kept for a new one.
 */
export async function choiceMatch(
  deps: Deps, connected: Connected, company: string, entry: { fileId: string } | null, accounts: readonly PartnerAccount[],
  partners: readonly { crmCompanyId: string; accountId: string }[], deadline: CrmDeadline,
): Promise<{ ok: true; rows: (book: DealBook) => PartnerRow[] } | Failure> {
  const read = await bookOf(deps, company, entry?.fileId ?? null);
  if (!read.ok) return read;
  const theirs = await theirChoices(deps, connected, read.snapshot.value, accounts, deadline);
  if (!theirs.ok) return theirs;
  const byValue = new Map(theirs.choices.map((choice) => [choice.value, choice]));
  const nameOf = new Map(accounts.map((a) => [a.id, a.company]));
  for (const p of partners) {
    if (p.crmCompanyId === p.accountId) {
      const name = nameOf.get(p.accountId) ?? '';
      if (theirs.choices.some((choice) => sameChoiceLabel(choice.label, name))) return refused('partners', COPY.HUBSPOT_CHOICE_TAKEN(name));
    } else if (!byValue.has(p.crmCompanyId)) {
      return refused('partners', COPY.PARTNER_GONE);
    }
  }
  const touched = new Set(partners.map((p) => p.accountId));
  const fresh = new Set(partners.filter((p) => p.crmCompanyId === p.accountId).map((p) => p.accountId));
  const picked = partners.filter((p) => p.crmCompanyId !== p.accountId);
  const taken = new Set(picked.map((p) => p.crmCompanyId));
  const rows = (book: DealBook): PartnerRow[] => {
    const own = (row: CrmRow) => row.crmId === row.desk;
    const kept = book.crm.filter((row) => row.kind === 'partner' && row.desk !== ''
      && (touched.has(row.desk) ? fresh.has(row.desk) && own(row) : !taken.has(row.crmId) && (own(row) || byValue.has(row.crmId))));
    return [
      ...kept.map((row) => ({ crmId: row.crmId, crmName: row.crmName, desk: row.desk })),
      ...picked.map((p) => ({ crmId: p.crmCompanyId, crmName: byValue.get(p.crmCompanyId)!.label, desk: p.accountId })),
    ];
  };
  return { ok: true, rows };
}
