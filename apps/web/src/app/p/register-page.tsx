'use client';

// What a person at a partner sees on Deals with Register deals: the company's rules, the form and their own
// registrations; with See all shared deals too, the company's deals and registrations in place of their own. Everything
// shown is what `readMyRegistrations` and `readSharedDeals` answered and what the form's own registration answered. Who
// is signed in and Sign out are the view's frame's. A client component only for the list that grows when a registration
// goes through.
import type { MyRegistration, PartnerPage, SharedDeals, SharedRegistration } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { useState } from 'react';
import { registerDeal } from './actions';
import { MyRegistrations } from './my-registrations';
import { RegisterForm } from './register-form';
import { SharedDealsList } from './shared-deals';

/** Which of the two texts replaces the form when no partner type can take a registration. */
function noForm(page: PartnerPage): string | null {
  if (page.partnerTypes.some((type) => type.block === null)) return null;
  // [builder's call] A person with no type at all reads the "not signed yet" text, as a closed type always does.
  return page.partnerTypes.length > 0 && page.partnerTypes.every((type) => type.block === 'ended') ? COPY.REGISTER_ENDED : COPY.REGISTER_NOT_SIGNED;
}

/**
 * `shared` (with See all shared deals): the company's list goes below the form, under "Deals we work on together", in place
 * of "Your registrations", and a registration made here goes on top of it under the person's own name. This page is the
 * one owner of that list when both ticks are set: the Deals page never renders it beside this page.
 */
export function RegisterPage({ page, companyName, today, shared }: { page: PartnerPage; companyName: string; today: string; shared?: SharedDeals }) {
  const [registrations, setRegistrations] = useState(page.registrations);
  const [sharedRegistrations, setSharedRegistrations] = useState(shared?.registrations ?? []);
  const replaced = noForm(page);
  const registered = (row: MyRegistration) => {
    setRegistrations((rows) => [row, ...rows]);
    const mine: SharedRegistration = { ...row, registeredByName: page.personName };
    setSharedRegistrations((rows) => [mine, ...rows]);
  };
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.REGISTER_TITLE(companyName)}</h1>
      <div className="mt-4 space-y-0.5 text-sm text-ink-2">
        <p>{COPY.REGISTER_RULE_PROTECT(page.rules.protect)}</p>
        {page.rules.extend > 0 && <p>{COPY.REGISTER_RULE_EXTEND(page.rules.extend)}</p>}
        <p>{COPY.REGISTER_RULE_ANSWER(page.rules.answer)}</p>
        <p>{COPY.REGISTER_RULE_REASONS}</p>
      </div>
      {replaced ? (
        <p className="mt-6 rounded-lg border border-line bg-surface px-3 py-2 text-sm">{replaced}</p>
      ) : (
        <RegisterForm page={page} onRegister={registerDeal} onRegistered={registered} />
      )}
      {shared ? (
        <section aria-labelledby="shared-deals-title" className="mt-8">
          <h2 id="shared-deals-title" className="text-base font-semibold">{COPY.DEALS_AREA_TITLE}</h2>
          <SharedDealsList shared={{ ...shared, registrations: sharedRegistrations }} companyName={companyName} />
        </section>
      ) : (
        <MyRegistrations page={page} registrations={registrations} today={today} />
      )}
    </div>
  );
}
