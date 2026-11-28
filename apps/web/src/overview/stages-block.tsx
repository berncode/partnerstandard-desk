'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6): the block "Stages". Today's counts open Partners
// filtered; what was signed, closed and exited in the period opens its short list below that row.
import type { OverviewRead } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { RECRUITMENT_STEPS, STAGE_LABELS, STEP_LABELS } from '@partner-desk/method';
import { partnersAddress } from '@/partners/partners-model';
import { Block, CountLink, InPeriod, Pair, ROW } from './block';
import { CountButton, ShortList, useShortList } from './short-list';

/** Partners per stage today, Recruitment by its steps; then what was signed, closed and exited in the period. */
export function StagesBlock({ read }: { read: OverviewRead }) {
  const { steps, signedStages, signed, closed, exited } = read.overview.stages;
  const recruitment = RECRUITMENT_STEPS.reduce((n, step) => n + steps[step].length, 0);
  const inPeriod = useShortList({
    signed: { kind: 'partners', ids: signed }, closed: { kind: 'partners', ids: closed }, exited: { kind: 'partners', ids: exited },
  });
  return (
    <Block title={COPY.OVERVIEW_STAGES} className="lg:col-span-2">
      <div className="divide-y divide-line text-sm">
        <dl className={ROW}>
          <Pair label={STAGE_LABELS.recruitment} strong>
            <CountLink href={partnersAddress({ view: 'potential' })} n={recruitment} label={COPY.OVERVIEW_COUNT(STAGE_LABELS.recruitment, recruitment)} />
          </Pair>
          {RECRUITMENT_STEPS.map((step) => (
            <Pair key={step} label={STEP_LABELS[step]}>
              <CountLink href={partnersAddress({ view: 'potential', stage: step })} n={steps[step].length} label={COPY.OVERVIEW_COUNT(STEP_LABELS[step], steps[step].length)} />
            </Pair>
          ))}
        </dl>
        {/* [builder's call] Exit is a fourth count, though the approved sketch showed three: a partner moved to Exit and not
            yet marked exited is counted nowhere else (controller's ruling, final review). Costs if wrong: one count. */}
        <dl className={ROW}>
          {(['onboarding', 'growth', 'expansion', 'exit'] as const).map((stage) => (
            <Pair key={stage} label={STAGE_LABELS[stage]} strong>
              <CountLink href={partnersAddress({ view: 'active', stage })} n={signedStages[stage].length} label={COPY.OVERVIEW_COUNT(STAGE_LABELS[stage], signedStages[stage].length)} />
            </Pair>
          ))}
        </dl>
        <InPeriod period={read.overview.range.period}
          list={inPeriod.shown && <ShortList id={inPeriod.listId} list={inPeriod.shown} read={read} className="basis-full" />}>
          {([['signed', COPY.OVERVIEW_SIGNED, signed], ['closed', COPY.OVERVIEW_CLOSED, closed], ['exited', COPY.OVERVIEW_EXITED, exited]] as const).map(([key, label, ids]) => (
            <Pair key={key} label={label}>
              <CountButton {...inPeriod.opener(key)} label={COPY.OVERVIEW_COUNT(label, ids.length)} />
            </Pair>
          ))}
        </InPeriod>
      </div>
    </Block>
  );
}
