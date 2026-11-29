'use client';

// "Register a deal": the design's fields and no more. The form is checked with core's own rules before it is sent, so a
// missing field is said at the field without a round trip; the command checks again and its answer is shown at the same
// fields. What was typed stays on a refusal.
import type { MyRegistration, PartnerPage } from '@partner-desk/commands';
import { applyRegistrationChange, isUnclearNumber } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Field, fieldControl } from '@/programs/field';
import { MoneyInput } from '@/programs/money-input';
import { NumericInput } from '@/programs/number-input';
import { PARTNER_PATH } from '@/server/partner-session';
import { Button } from '@/ui/button';
import type { RegisterDealResult } from './actions';

export type RegisterDeal = (input: unknown) => Promise<RegisterDealResult>;

type Text = { customer: string; customerWebsite: string; name: string; workDone: string };
const EMPTY: Text = { customer: '', customerWebsite: '', name: '', workDone: '' };
/** The fields a person sees, by the name core and the command give their errors. */
const FIELDS = ['partnerId', 'customer', 'customerWebsite', 'name', 'value', 'workDone'] as const;

/** What core says about these values, as a person would see it: a message for each field that can't be saved. */
function check(values: Record<string, unknown>): Record<string, string> {
  // `registeredById` is the session's, not the form's: a stand-in keeps core from asking for it.
  const out = applyRegistrationChange(
    { companyId: '', deals: [], registrations: [], dealFlows: [], crm: [] },
    { kind: 'register', values: { registeredById: 'check', ...values }, registeredOn: '2026-01-01', answerHours: 1 },
    { now: new Date().toISOString(), actor: 'check' },
  );
  return out.ok ? {} : (out.fieldErrors ?? {});
}

export function RegisterForm({ page, onRegister, onRegistered }: {
  page: PartnerPage; onRegister: RegisterDeal; onRegistered: (registration: MyRegistration) => void;
}) {
  const router = useRouter();
  const open = page.partnerTypes.filter((type) => type.block === null);
  const [partnerId, setPartnerId] = useState(open[0]?.partnerId ?? '');
  const [text, setText] = useState<Text>(EMPTY);
  const [value, setValue] = useState<{ n: number; typed: string }>({ n: NaN, typed: '' });
  // Bumped after a registration, so the value field starts empty again.
  const [round, setRound] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);
  // A second click before the first answer: the state above only changes on the next render, this does not.
  const busy = useRef(false);
  const set = (key: keyof Text) => (event: { target: { value: string } }) => setText((before) => ({ ...before, [key]: event.target.value }));
  /** The errors of fields this form shows: the Partnership field only with more than one type to pick from. */
  const visible = (found: Record<string, string>) =>
    Object.fromEntries(Object.entries(found).filter(([key]) => FIELDS.includes(key as never) && (key !== 'partnerId' || open.length > 1)));
  // An unclear value stays as typed when the field is left, so the box and the message about it agree.
  const keepTyped = isUnclearNumber(value.typed.trim()) || Boolean(errors.value);
  const shown = (key: string) => errors[key];

  async function submit() {
    if (busy.current) return;
    setDone(false);
    setFailure(null);
    const typedValue = value.typed.trim();
    // "12.000" may be 12 or 12000: ask instead of guessing, as a pasted deal does.
    if (isUnclearNumber(typedValue)) {
      setErrors({ value: COPY.DEAL_IMPORT_UNCLEAR_VALUE(typedValue) });
      return;
    }
    const input = {
      partnerId, customer: text.customer, customerWebsite: text.customerWebsite, name: text.name,
      value: typedValue === '' ? null : value.n, workDone: text.workDone,
    };
    const found = Number.isFinite(input.value ?? 0) ? check(input) : { ...check({ ...input, value: null }), value: COPY.REVIEW_NOT_A_NUMBER };
    if (Object.keys(found).length > 0) {
      // Only what the form shows is shown at a field; any other error still says something.
      const own = visible(found);
      setErrors(own);
      if (Object.keys(own).length === 0) setFailure(COPY.FIX_FIELDS);
      return;
    }
    busy.current = true;
    setSending(true);
    setErrors({});
    try {
      const answer = await onRegister(input);
      if (answer.ok) {
        onRegistered(answer.registration);
        setText(EMPTY);
        setValue({ n: NaN, typed: '' });
        setRound((n) => n + 1);
        setDone(true);
      } else {
        const own = visible(answer.fieldErrors ?? {});
        setErrors(own);
        // A message that no field shows is said on its own.
        if (Object.keys(own).length === 0) setFailure(answer.message);
        // Their access is gone and the cookie with it: /p says so, as it does for `?link=expired` and `?signed=out`.
        if (answer.error === 'session_ended') router.refresh();
        if (answer.error === 'forbidden') router.replace(`${PARTNER_PATH}?access=off`);
      }
    } catch {
      setFailure(COPY.SOMETHING_WRONG);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <form
      noValidate
      className="mt-6 grid gap-3 rounded-lg border border-line bg-surface p-3"
      onSubmit={(event) => { event.preventDefault(); void submit(); }}
    >
      {open.length > 1 && (
        <Field label={COPY.REGISTER_FIELD_PARTNERSHIP} error={shown('partnerId')}>
          {(described) => (
            <select className={fieldControl} value={partnerId} aria-describedby={described} onChange={(event) => setPartnerId(event.target.value)}>
              {open.map((type) => <option key={type.partnerId} value={type.partnerId}>{PARTNER_TYPE_LABELS[type.partnerType]}</option>)}
            </select>
          )}
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={COPY.DEAL_FIELD_CUSTOMER} error={shown('customer')}>
          {(described) => <input className={fieldControl} autoComplete="off" value={text.customer} aria-invalid={shown('customer') ? true : undefined} aria-describedby={described} onChange={set('customer')} />}
        </Field>
        <Field label={COPY.DEAL_FIELD_WEBSITE} error={shown('customerWebsite')}>
          {(described) => <input className={fieldControl} autoComplete="off" value={text.customerWebsite} aria-invalid={shown('customerWebsite') ? true : undefined} aria-describedby={described} onChange={set('customerWebsite')} />}
        </Field>
        <Field label={COPY.DEAL_FIELD_NAME} hint={COPY.REGISTER_DEAL_HINT} error={shown('name')}>
          {(described) => <input className={fieldControl} autoComplete="off" value={text.name} aria-invalid={shown('name') ? true : undefined} aria-describedby={described} onChange={set('name')} />}
        </Field>
        {page.currency ? (
          <MoneyInput key={round} id="register-value" label={COPY.DEAL_FIELD_VALUE} currency={page.currency} value={value.n} error={shown('value')} keepTyped={keepTyped}
            onChange={(n, typed) => { setValue({ n, typed }); setErrors((before) => Object.fromEntries(Object.entries(before).filter(([key]) => key !== 'value'))); }} />
        ) : (
          <NumericInput key={round} id="register-value" label={COPY.DEAL_FIELD_VALUE} inputMode="decimal" value={value.n} error={shown('value')} keepTyped={keepTyped}
            onChange={(n, typed) => { setValue({ n, typed }); setErrors((before) => Object.fromEntries(Object.entries(before).filter(([key]) => key !== 'value'))); }} />
        )}
      </div>
      <Field label={COPY.REGISTER_FIELD_WORK} hint={COPY.REGISTER_WORK_HINT} error={shown('workDone')}>
        {(described) => <textarea className={fieldControl} rows={3} value={text.workDone} aria-invalid={shown('workDone') ? true : undefined} aria-describedby={described} onChange={set('workDone')} />}
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={sending} aria-busy={sending}>{COPY.REGISTER_SUBMIT}</Button>
        {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
        {done && <p role="status" className="text-sm text-ink-2">{COPY.REGISTER_DONE(page.rules.answer)}</p>}
      </div>
    </form>
  );
}
