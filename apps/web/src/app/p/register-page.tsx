'use client';

// What a person at a partner sees once signed in: the company's rules, the form and their own registrations. Everything
// shown is what `readMyRegistrations` answered (the rules, the types, the rows) and what the form's own registration
// answered. A client component only for the list that grows when a registration goes through.
import type { MyRegistration, PartnerPage } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { useState } from 'react';
import { leavePartnerPage, registerDeal } from './actions';
import { MyRegistrations } from './my-registrations';
import { RegisterForm } from './register-form';

/** Which of the two texts replaces the form when no partner type can take a registration. */
function noForm(page: PartnerPage): string | null {
  if (page.partnerTypes.some((type) => type.block === null)) return null;
  // [builder's call] A person with no type at all reads the "not signed yet" text, as a closed type always does.
  return page.partnerTypes.length > 0 && page.partnerTypes.every((type) => type.block === 'ended') ? COPY.REGISTER_ENDED : COPY.REGISTER_NOT_SIGNED;
}

export function RegisterPage({ page, companyName, today }: { page: PartnerPage; companyName: string; today: string }) {
  const [registrations, setRegistrations] = useState(page.registrations);
  const replaced = noForm(page);
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{COPY.REGISTER_TITLE(companyName)}</h1>
          <p className="mt-1 text-sm text-ink-2">{COPY.REGISTER_SIGNED_IN_AS(page.personName, page.partnerName)}</p>
        </div>
        <form action={leavePartnerPage}>
          <button type="submit" className="rounded text-sm text-ink-2 underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">{COPY.SIGN_OUT}</button>
        </form>
      </div>
      <div className="mt-4 space-y-0.5 text-sm text-ink-2">
        <p>{COPY.REGISTER_RULE_PROTECT(page.rules.protect)}</p>
        {page.rules.extend > 0 && <p>{COPY.REGISTER_RULE_EXTEND(page.rules.extend)}</p>}
        <p>{COPY.REGISTER_RULE_ANSWER(page.rules.answer)}</p>
        <p>{COPY.REGISTER_RULE_REASONS}</p>
      </div>
      {replaced ? (
        <p className="mt-6 rounded-lg border border-line bg-surface px-3 py-2 text-sm">{replaced}</p>
      ) : (
        <RegisterForm page={page} onRegister={registerDeal} onRegistered={(row: MyRegistration) => setRegistrations((rows) => [row, ...rows])} />
      )}
      <MyRegistrations page={page} registrations={registrations} today={today} />
    </div>
  );
}
