// One operating model, read only: what it is for, who does what, the starter plan, first milestones, exit triggers, the
// scorecard, what the review asks and who leads each deal stage. The words are PartnerStandard's method (packages/method)
// and the app's labels (packages/copy); nothing here saves or changes. Server markup, dense: small headings, tight cards,
// labels beside their values.
import { COPY, MAP_ACTIVITY_SIDE_LABELS } from '@partner-desk/copy';
import { PARTNER_CATEGORY_INFO, STAGE_LABELS, type OperatingModel } from '@partner-desk/method';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Chip } from '@/ui/chip';

const linkClass = 'rounded font-medium text-brand-strong underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand';
const STARTER_STAGES = ['recruitment', 'onboarding', 'growth'] as const;

function Card({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-surface p-3">
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      {text && <p className="mt-0.5 text-[13px] text-ink-3">{text}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** A label beside its value from 640 px, above it on a phone. */
function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5 py-1.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
      <p className="text-[13px] text-ink-3">{label}</p>
      <div className="min-w-0 text-sm text-ink-2">{children}</div>
    </div>
  );
}

const plain = 'grid divide-y divide-line text-sm';

/**
 * [builder's call] A source's link text is its page's name, made from the last part of its address ("active-seller-rate"
 * becomes "Active seller rate"), since the method keeps addresses only. Costs: a name for each source in the method if wrong.
 */
function sourceName(url: string): string {
  const last = url.split('#')[0]!.split('/').filter(Boolean).at(-1) ?? url;
  const words = last.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function ModelPage({ model }: { model: OperatingModel }) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-3">
      <div>
        <Link href="/operating-models" className={`${linkClass} inline-flex items-center gap-1 text-[13px]`}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {COPY.OM_ALL}
        </Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">{COPY.OPERATING_MODEL_NAME(model.title)}</h1>
        <p className="mt-1 text-sm text-ink-3">{COPY.OPERATING_MODEL_TOP(PARTNER_CATEGORY_INFO[model.category].shortName)}</p>
      </div>

      <Card title={COPY.OM_PURPOSE}><p className="text-sm text-ink-2">{model.purpose}</p></Card>

      <Card title={COPY.OM_WHO}>
        <Pair label={COPY.OM_OUR_SIDE}>{model.ourSide}</Pair>
        <Pair label={COPY.OM_PARTNER_SIDE}>{model.partnerSide}</Pair>
      </Card>

      <Card title={COPY.OM_STARTERS} text={COPY.OM_STARTERS_TEXT}>
        <div className="grid gap-3">
          {STARTER_STAGES.map((stage) => (
            <div key={stage} role="group" aria-label={STAGE_LABELS[stage]}>
              <p className="mb-1 text-[13px] font-medium text-ink-3" aria-hidden>{STAGE_LABELS[stage]}</p>
              <ul className={plain}>
                {model.starters[stage].map((starter) => (
                  <li key={starter.title} className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                    <span className="min-w-0 flex-1 basis-64">{starter.title}</span>
                    <Chip>{MAP_ACTIVITY_SIDE_LABELS[starter.side]}</Chip>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <Card title={COPY.OM_MILESTONES}>
        <ul className={plain}>
          {model.milestones.map((milestone) => (
            <li key={milestone.day}><Pair label={milestone.name}>{milestone.criteria}</Pair></li>
          ))}
        </ul>
      </Card>

      <Card title={COPY.GUIDED_EXIT_TRIGGERS}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
          {model.exitTriggers.map((trigger) => <li key={trigger}>{trigger}</li>)}
        </ul>
      </Card>

      <Card title={COPY.REVIEW_SCORECARD} text={COPY.OM_SCORECARD_TEXT}>
        <ul className={plain}>
          {model.scorecard.map((line) => (
            <li key={line.key} className="py-1.5 first:pt-0 last:pb-0">
              <Pair label={line.name}>
                <p>{line.definition}</p>
                {line.kind === 'share' && <p className="mt-0.5 text-[13px] text-ink-3">{COPY.OM_SHARE}</p>}
              </Pair>
            </li>
          ))}
        </ul>
      </Card>

      <Card title={COPY.OM_REVIEW_ASKS}>
        <ul className={plain}>
          <li><Pair label={COPY.REVIEW_AREA_RESULTS}>{model.questions.results}</Pair></li>
          <li><Pair label={COPY.REVIEW_AREA_BLOCKERS}>{model.questions.blockers}</Pair></li>
          <li><Pair label={COPY.REVIEW_AREA_NEXT}>{model.questions.next}</Pair></li>
        </ul>
      </Card>

      <Card title={COPY.OM_DEAL_FLOW} text={COPY.OM_DEAL_FLOW_TEXT}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
          {model.dealFlow.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </Card>

      <div className="text-sm">
        <p className="text-[13px] text-ink-3">{COPY.GUIDE_HUB}</p>
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {model.sources.map((url) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noreferrer" className={`${linkClass} inline-flex items-center gap-1`}>
                {sourceName(url)}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
