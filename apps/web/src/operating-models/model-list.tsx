// The Operating models page's list: the four models in order, each a row in one bordered box (as Programs' rows are),
// with its line and its partner types. Server markup, no state: PartnerStandard's method, read only.
import { COPY } from '@partner-desk/copy';
import { OPERATING_MODEL_ORDER, OPERATING_MODELS, PARTNER_CATEGORY_INFO, PARTNER_TYPE_INFO, partnerTypesIn } from '@partner-desk/method';
import Link from 'next/link';

const linkClass = 'rounded font-medium text-brand-strong underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand';

export function ModelList() {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {OPERATING_MODEL_ORDER.map((category) => (
        <li key={category} className="grid min-w-0 gap-1 px-4 py-3">
          <Link href={`/operating-models/${category}`} className={`${linkClass} w-fit text-[15px]`}>{OPERATING_MODELS[category].title}</Link>
          <p className="text-sm text-ink-2">{PARTNER_CATEGORY_INFO[category].description}</p>
          <p className="text-[13px] text-ink-3">
            <span>{COPY.OM_TYPES}</span>{' '}
            <span className="text-ink-2">{partnerTypesIn(category).map((type) => PARTNER_TYPE_INFO[type].name).join(', ')}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}
