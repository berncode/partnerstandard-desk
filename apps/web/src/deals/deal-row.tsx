'use client';

// One deal as a row: the customer, then its fields with their labels beside them. Each field saves on its own when it
// changes. With `readOnly` the row shows its values as text, with no control: for a viewer and a page that needs a new
// sign-in. Every field has its own place, the same in every row at every width: in a wide row three columns, Deal,
// Value and Status; Customer website, Brought by and Closed on; Our owner, Partner's owner and Next step; then, where
// the row is given its partner type's agreement (`agreed`), Who leads this stage. In a narrow one (a phone, or a tablet
// with the sidebar shown) they stack in that order.
import {
  dayLabel, DEAL_BROUGHT_BY, DEAL_LEADS, isUnclearNumber, parseNumber, shownLeadFor, stageChoiceOf, stageChoicePatch, STAGE_CHOICES, stageSinceOf,
  type Currency, type Deal, type DealBroughtBy, type DealLead, type IsoDate, type Person, type Protection, type StageChoice,
} from '@partner-desk/core';
import { COPY, DEAL_BROUGHT_BY_LABELS, DEAL_LEAD_LABELS, DEAL_STAGE_CHOICE_LABELS } from '@partner-desk/copy';
import { useId, useRef, useState, type ReactNode } from 'react';
import { DateField, PillSelect } from '@/maps/pieces';
import { formatDate } from '@/partners/partners-model';
import { formatMoney, MoneyInput } from '@/programs/money-input';
import { formatNumber, NumberInput } from '@/programs/number-input';
import { Button } from '@/ui/button';
import { InlineText, type CommitOutcome } from '@/ui/inline-text';
import { crmDealLink } from './crm-info';

/** A change to one deal's fields, as the row asks for it. */
export type DealPatch = Partial<Omit<Deal, 'id' | 'partnerId' | 'updatedAt' | 'updatedBy' | 'stageSince'>>;

/** What a deal that came from a registration says about it: who registered it and when, and its protection. */
export interface DealRegistration {
  /** Who registered it; null when that person is gone from People. */
  by: string | null;
  on: IsoDate;
  /** Null when the registration is not accepted (never for a deal's own registration, kept for a hand edit). */
  protection: Protection | null;
  /** The days Extend adds (Company facts). */
  extendDays: number;
  /** Extends once. Left out for a person who may not (a viewer): the line shows, the button does not. */
  onExtend?: () => void;
  /** Extend is on its way: the button waits. */
  extending?: boolean;
}

export interface DealRowProps {
  deal: Deal;
  /** The Company facts currency the value is in; null when it isn't known, and the value shows as a plain number. */
  currency: Currency | null;
  /** The people of this deal's partner company: who Partner's owner can be. */
  people: readonly Person[];
  /** Values as text, no control. */
  readOnly?: boolean;
  /** Why a field's last save was refused, by field. */
  errors?: Readonly<Record<string, string>>;
  /** Saves a field: what can't be saved says why at once. */
  onChange?: (patch: DealPatch) => CommitOutcome;
  onRemove?: () => void;
  /** Set when the deal came from a registration: the row then says who registered it and until when it is protected. */
  registration?: DealRegistration;
  /**
   * The deal-flow agreement's lead for the deal's stage (null: none set, or the deal is won or lost). Given, the row has
   * Who leads this stage as its last field, an open deal's control and a closed deal's empty place; left out, no field.
   */
  agreed?: DealLead | null;
  /**
   * Given while a CRM is connected: a deal that came from it shows what the CRM holds as text (`CRM_HELD_FIELDS`) with a
   * link to the deal there, a deal that is only here says so. `openUrl` has `{id}` where the deal's CRM id goes.
   */
  crm?: { name: string; openUrl: string };
}

/** The Stage control's six choices: the four stages, then Won and Lost. */
const STAGE_LABELS: Record<StageChoice, string> = DEAL_STAGE_CHOICE_LABELS;
/** The Stage control's options, also for the business review's deal lines. */
export const STAGE_OPTIONS = STAGE_CHOICES.map((choice) => [choice, DEAL_STAGE_CHOICE_LABELS[choice]] as const);
/** Who brought the deal: a choice of two. "Not set yet" is where a deal from a CRM starts, never a choice. */
const BROUGHT_BY_OPTIONS = DEAL_BROUGHT_BY.filter((by) => by !== 'unset').map((by) => [by, DEAL_BROUGHT_BY_LABELS[by]] as const);
/** Who leads this stage: "As agreed (…)" (the deal follows the agreement, its lead null), then the three leads. */
const leadOptions = (agreed: DealLead | null) =>
  [['', COPY.DEAL_LEAD_AS_AGREED(agreed === null ? null : DEAL_LEAD_LABELS[agreed])] as const, ...DEAL_LEADS.map((lead) => [lead, DEAL_LEAD_LABELS[lead]] as const)];

/** A deal's value as the row shows it: in the currency when known, else a plain number. */
export const dealValue = (value: number, currency: Currency | null): string =>
  (currency ? formatMoney(value, currency) : formatNumber(value));

/**
 * Closed on shows while the deal is won or lost, also without a date (after a hand edit in the sheet), so a date can be
 * set. While the deal is open its place stays empty.
 */
const showsClosedOn = (deal: Deal): boolean => deal.status !== 'open';

/**
 * "Registered by Lena Ortiz on 27 Nov 2026. Protected until 25 Feb 2027." with Extend beside it while the deal is open
 * and not extended yet. The Deals page's rows use it too.
 */
export function RegistrationLine({ registration: { by, on, protection, extendDays, onExtend, extending } }: { registration: DealRegistration }) {
  const day = dayLabel(on);
  const who = by === null ? COPY.REGISTERED_BY_GONE(day) : COPY.REGISTERED_BY(by, day);
  const until = protection === null ? null
    : protection.ended ? COPY.PROTECTION_ENDED(dayLabel(protection.until), protection.extended) : COPY.PROTECTED_UNTIL(dayLabel(protection.until), protection.extended);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="min-w-0 text-xs text-ink-3 break-words">{until === null ? `${who}.` : `${who}. ${until}.`}</p>
      {protection?.canExtend && onExtend && extendDays > 0 && <Button size="sm" className="h-7" disabled={extending} onClick={onExtend}>{COPY.REGISTRATION_EXTEND(extendDays)}</Button>}
    </div>
  );
}

/** Beside a deal's customer while a CRM is connected: a link to the deal there, or that it isn't there yet. */
export function CrmMark({ deal, crm }: { deal: Deal; crm: NonNullable<DealRowProps['crm']> }) {
  return deal.crmId === null
    ? <span className="shrink-0 pt-0.5 text-xs text-ink-3">{COPY.CRM_NOT_IN(crm.name)}</span>
    : (
      <a href={crmDealLink(crm.openUrl, deal.crmId)} target="_blank" rel="noreferrer noopener"
        className="shrink-0 pt-0.5 text-xs font-medium text-ink-2 underline underline-offset-2">
        {COPY.CRM_OPEN(crm.name)}
      </a>
    );
}

/** Who changed the deal last, under the fields as on a MAP activity; nothing when no one is named. */
function LastUpdatedBy({ deal }: { deal: Deal }) {
  // Read tolerantly: a row a test or a stale answer hands over without the name shows no line, and never throws.
  const name = deal.updatedBy?.trim() ?? '';
  return name === '' ? null : <p className="text-xs break-words text-ink-3">{COPY.DEAL_LAST_UPDATED_BY(name)}</p>;
}

/**
 * The row's columns by its own width, not the window's: the sidebar takes its share from a tablet up, and columns by
 * the window cut the controls short there ("Regis…"). One column below 44rem, two from there (as a review's deal line),
 * three from 58rem. [builder's call] Three from 58rem, not about 66: with the sidebar shown a 1280 px window gives the
 * row about 59rem and a 1440 px one about 65rem, and both keep their three columns, every control whole. Costs if wrong:
 * just above 58rem the Value field is a few pixels narrower than its widest; a 1024 px window (a row of about 43rem)
 * stacks the fields in one column, as a review's deal line does.
 */
const FIELDS = 'grid gap-x-4 gap-y-1 @min-[44rem]:grid-cols-2 @min-[58rem]:grid-cols-3';

/** A field's place kept empty, so every other field stays where it is in every row; a one-column stack needs none. */
const EmptyPlace = () => <div aria-hidden className="hidden @min-[44rem]:block" />;

/** One field: its label beside its value, and why its last save was refused under the value. */
export function Pair({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-2">
      <dt className="pt-1 text-xs text-ink-3">{label}</dt>
      <dd className="min-w-0 text-sm">
        {children}
        {error && <p className="mt-0.5 text-xs text-danger">{error}</p>}
      </dd>
    </div>
  );
}

export function DealRow({ deal, currency, people, readOnly = false, errors = {}, onChange, onRemove, registration, agreed, crm }: DealRowProps) {
  const save = (patch: DealPatch): CommitOutcome => onChange?.(patch) ?? { ok: true };
  const owner = people.find((p) => p.id === deal.partnerOwnerId) ?? null;
  // Shown while the deal is open only; the stored day stays, unshown, once it is won or lost.
  const since = stageSinceOf(deal);
  // Who leads its stage: none once won or lost, or with nothing set.
  const shown = agreed === undefined ? null : shownLeadFor(deal, agreed);
  // A deal from the connected CRM: the fields it holds are text here, changed there.
  const held = crm !== undefined && deal.crmId !== null;

  if (readOnly) {
    // Text only. [builder's call] A field with nothing to say leaves its place empty, as Closed on does on an open deal,
    // so the fields sit where they sit in an editable row. Costs if wrong: the empty places are left out again (one filter).
    const facts: Array<[string, string]> = [
      [COPY.DEAL_FIELD_NAME, deal.name],
      [COPY.DEAL_FIELD_VALUE, deal.value === null ? '' : dealValue(deal.value, currency)],
      [COPY.DEAL_FIELD_STAGE, STAGE_LABELS[stageChoiceOf(deal)]],
      [COPY.DEAL_FIELD_WEBSITE, deal.customerWebsite],
      [COPY.DEAL_FIELD_BROUGHT_BY, DEAL_BROUGHT_BY_LABELS[deal.broughtBy]],
      [COPY.DEAL_FIELD_CLOSED_ON, showsClosedOn(deal) && deal.closedOn !== null ? formatDate(deal.closedOn) : ''],
      [COPY.DEAL_FIELD_OUR_OWNER, deal.ourOwner],
      [COPY.DEAL_FIELD_PARTNER_OWNER, owner?.name ?? ''],
      [COPY.DEAL_FIELD_NEXT_STEP, deal.nextStep],
      ...(agreed === undefined ? [] : [[COPY.DEAL_FIELD_LEAD, shown ? COPY.DEAL_LEAD_SHOWN(DEAL_LEAD_LABELS[shown.lead], shown.changed) : '']] as Array<[string, string]>),
    ];
    return (
      <li className="@container grid gap-2 px-3 py-2">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-sm font-medium break-words">{deal.customer}</p>
          {crm && <CrmMark deal={deal} crm={crm} />}
        </div>
        {registration && <RegistrationLine registration={registration} />}
        <dl className={FIELDS}>
          {facts.map(([label, value]) => (value === ''
            ? <EmptyPlace key={label} />
            : (
              <Pair key={label} label={label}>
                <span className="block pt-0.5 break-words">{value}</span>
                {label === COPY.DEAL_FIELD_STAGE && since !== null && <span className="block text-xs text-ink-3">{COPY.DEAL_STAGE_SINCE(dayLabel(since))}</span>}
              </Pair>
            )))}
        </dl>
        <LastUpdatedBy deal={deal} />
      </li>
    );
  }

  /** A field the CRM holds, as text; its place stays empty when it has nothing to say, as in a row read only. */
  const fact = (label: string, value: string, extra?: ReactNode) => (value === ''
    ? <EmptyPlace key={label} />
    : <Pair key={label} label={label}><span className="block pt-0.5 break-words">{value}</span>{extra}</Pair>);

  // [builder's call] An empty text field shows the shared "click to write" placeholder. Costs if wrong: one copy key.
  const text = (field: 'customerWebsite' | 'name' | 'ourOwner' | 'nextStep', label: string) => (held && field !== 'nextStep' ? fact(label, deal[field]) : (
    <Pair label={label} error={errors[field]}>
      <InlineText value={deal[field]} label={label} field={field} placeholder={COPY.CLICK_TO_WRITE} className="text-sm text-ink-2"
        onCommit={(value) => save({ [field]: value.trim() } as DealPatch)} />
    </Pair>
  ));

  return (
    <li className="@container grid gap-2 px-3 py-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {held
            ? <p className="text-sm font-medium break-words">{deal.customer}</p>
            : <InlineText value={deal.customer} label={COPY.DEAL_FIELD_CUSTOMER} field="customer" className="text-sm font-medium"
              onCommit={(customer) => save({ customer: customer.trim() })} />}
          {errors.customer && <p className="mt-0.5 text-xs text-danger">{errors.customer}</p>}
        </div>
        {crm && <CrmMark deal={deal} crm={crm} />}
        {/* While a CRM is connected, a deal from it is removed there, or by clearing its partner there. */}
        {(deal.crmId === null || crm === undefined) && <Button variant="ghost" size="sm" className="h-7 text-ink-3" onClick={onRemove}>{COPY.REMOVE}</Button>}
      </div>
      {held && <p className="text-xs text-ink-3">{COPY.CRM_HELD(crm.name)}</p>}
      {registration && <RegistrationLine registration={registration} />}
      <dl className={FIELDS}>
        {text('name', COPY.DEAL_FIELD_NAME)}
        {held
          ? fact(COPY.DEAL_FIELD_VALUE, deal.value === null ? '' : dealValue(deal.value, currency))
          : <ValueField deal={deal} currency={currency} error={errors.value} onSave={(value) => save({ value })} />}
        <Pair label={COPY.DEAL_FIELD_STAGE} error={errors.status ?? errors.stage}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {held
              ? <span className="block pt-0.5 break-words">{STAGE_LABELS[stageChoiceOf(deal)]}</span>
              : <PillSelect label={COPY.DEAL_FIELD_STAGE} value={stageChoiceOf(deal)} options={STAGE_OPTIONS} className="h-7"
                onChange={(choice) => save(stageChoicePatch(choice as StageChoice))} />}
            {since !== null && <span className="text-xs text-ink-3">{COPY.DEAL_STAGE_SINCE(dayLabel(since))}</span>}
          </div>
        </Pair>
        {text('customerWebsite', COPY.DEAL_FIELD_WEBSITE)}
        <Pair label={COPY.DEAL_FIELD_BROUGHT_BY} error={errors.broughtBy}>
          <PillSelect label={COPY.DEAL_FIELD_BROUGHT_BY} value={deal.broughtBy} options={BROUGHT_BY_OPTIONS} unlisted={DEAL_BROUGHT_BY_LABELS.unset} className="h-7"
            onChange={(broughtBy) => save({ broughtBy: broughtBy as DealBroughtBy })} />
        </Pair>
        {showsClosedOn(deal) && held ? fact(COPY.DEAL_FIELD_CLOSED_ON, deal.closedOn === null ? '' : formatDate(deal.closedOn)) : showsClosedOn(deal) ? (
          <Pair label={COPY.DEAL_FIELD_CLOSED_ON} error={errors.closedOn}>
            {/* [builder's call] A won or lost deal without a date reads "No date", as a MAP date does. Costs if wrong: one copy key. */}
            <DateField value={deal.closedOn} label={COPY.DEAL_FIELD_CLOSED_ON} display={deal.closedOn ? formatDate(deal.closedOn) : COPY.MAP_NO_DATE}
              tone={deal.closedOn ? 'later' : 'none'} onChange={(closedOn) => save({ closedOn })} />
          </Pair>
        ) : <EmptyPlace />}
        {text('ourOwner', COPY.DEAL_FIELD_OUR_OWNER)}
        <Pair label={COPY.DEAL_FIELD_PARTNER_OWNER} error={errors.partnerOwnerId}>
          {/* Someone no longer among the partner's people reads as Nobody. */}
          <PillSelect label={COPY.DEAL_FIELD_PARTNER_OWNER} value={owner?.id ?? ''} className="h-7"
            options={[['', COPY.DEAL_NOBODY], ...people.map((p) => [p.id, p.name] as const)]}
            onChange={(id) => save({ partnerOwnerId: id === '' ? null : id })} />
        </Pair>
        {text('nextStep', COPY.DEAL_FIELD_NEXT_STEP)}
        {/* [builder's call] (operating models, decision 16) The last field, after Next step, so no field moves; open deals
            only, a won or lost one keeps its place empty. "changed for this deal" sits beside the control as since does
            beside the stage. Costs if wrong: a grid place. */}
        {agreed !== undefined && (deal.status === 'open' ? (
          <Pair label={COPY.DEAL_FIELD_LEAD} error={errors.lead}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <PillSelect label={COPY.DEAL_FIELD_LEAD} value={deal.lead ?? ''} options={leadOptions(agreed)} className="h-7"
                onChange={(lead) => save({ lead: lead === '' ? null : lead as DealLead })} />
              {shown?.changed && <span className="text-xs text-ink-3">{COPY.DEAL_LEAD_CHANGED}</span>}
            </div>
          </Pair>
        ) : <EmptyPlace />)}
      </dl>
      <LastUpdatedBy deal={deal} />
    </li>
  );
}

/**
 * The value, as the programs' money input draws it (a plain number input when the currency isn't known). It saves once
 * the person leaves it; empty is no value. Text that isn't a number says so at once and isn't saved.
 */
function ValueField({ deal, currency, error, onSave }: {
  deal: Deal; currency: Currency | null; error?: string; onSave: (value: number | null) => CommitOutcome;
}) {
  const id = useId();
  const typed = useRef<string | null>(null);
  const [local, setLocal] = useState<string | null>(null);
  // Whether what is typed is unclear ("12.000"). Known as it is typed: the blur that leaves the box comes before the
  // message about it, so the box keeps the text and the two agree.
  const [unclear, setUnclear] = useState(false);
  const commit = () => {
    const text = typed.current;
    typed.current = null;
    if (text === null) return;
    // "12.000" may be 12 or 12000: ask instead of guessing, as a pasted deal does. Nothing is saved.
    if (isUnclearNumber(text)) return setLocal(COPY.DEAL_IMPORT_UNCLEAR_VALUE(text.trim()));
    const value = text.trim() === '' ? null : parseNumber(text);
    // [builder's call] Text that isn't a number says what the paste import says. Costs if wrong: one copy key.
    if (value !== null && !Number.isFinite(value)) return setLocal(COPY.DEAL_IMPORT_BAD_VALUE(text.trim()));
    if (value === deal.value) return;
    const outcome = onSave(value);
    if (!outcome.ok) setLocal(outcome.fieldErrors?.value ?? outcome.message);
  };
  const shown = local ?? error;
  const props = {
    id, label: COPY.DEAL_FIELD_VALUE, labelHidden: true, value: deal.value ?? NaN, placeholder: COPY.NOT_KNOWN, invalid: Boolean(shown), keepTyped: unclear,
    className: 'h-7 max-w-44', onChange: (_n: number, text: string) => { typed.current = text; setUnclear(isUnclearNumber(text)); setLocal(null); },
  };
  return (
    <Pair label={COPY.DEAL_FIELD_VALUE} error={shown}>
      <div onBlur={commit}>{currency ? <MoneyInput currency={currency} {...props} /> : <NumberInput {...props} />}</div>
    </Pair>
  );
}
