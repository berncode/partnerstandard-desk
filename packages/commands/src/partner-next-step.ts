// The deal's owner at the partner changes its next step from their own page (`/p`, joint pipeline decision 12, the
// owner's point 5): the one write from outside the company in the joint pipeline. As registering does (`partner-page.ts`)
// and the plan in the view (`partner-plan.ts`), in the order `changeNextStepInView` gives: the input, the person's
// standing checked on every call, the limits counted, then the person's own company's deal only, found by id and shown to
// be theirs before anything is written, the link read again right before the write, a change made since refused, one
// event with ids only, the row signed "<name> (by link)". Nothing of the deal (its customer, its next step) is kept in
// our database, an event or a log.
import { DEAL_NEXT_STEP_MAX, partnerNextStepBlock, registerBlock, type Deal, type DealChange, type Partner, type PartnerNextStepBlock } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { z } from 'zod';
import { NEXT_STEP_NEED } from './access';
import { actorLabel, type Actor } from './actor';
import type { Deps } from './deps';
import { withinLimits } from './link-times';
import { liveLink, viewStanding, viewUnavailable } from './partner-standing';
import { FORBIDDEN, fromStore, invalid, ok, record, type CommandResult, type Failure } from './result';
import { hashToken } from './share-tokens';

/** [builder's call] (plan decision 12) Thirty changes per link and sixty per address an hour. Costs if wrong: two constants. */
export const NEXT_STEP_LIMITS = { perLink: 30, perIp: 60, windowMs: 3_600_000 } as const;

/** The deal, its next step, and the text it replaces. The length is core's to judge (300, trimmed); this keeps a hostile body small. */
const changeInput = z.object({ dealId: z.string().min(1).max(64), nextStep: z.string().max(1000), expectedNextStep: z.string().max(1000) }).strict();

/**
 * A body refused only because the next step is longer than the body allows: too long by core's limit as well, so it is
 * said at the field in core's words (`DEAL_TOO_LONG`), as a next step of 301 characters is, and the person keeps what they
 * typed. Anything else wrong with the body is refused with no field named.
 */
const onlyTooLong = (issues: z.ZodError['issues']): boolean =>
  issues.length > 0 && issues.every((issue) => issue.code === 'too_big' && issue.path.length === 1 && issue.path[0] === 'nextStep');

/** Why the person may not change a deal's next step: their partnership doesn't run, or core's reasons. */
export type NextStepBlock = 'notRunning' | PartnerNextStepBlock;

/**
 * The one rule for the Change button and the write (pre-flight 13): the deal's partner type `type` (one of the person's
 * company's) runs (`registerBlock`: signed, not closed or exited), and then core's rule (`partnerNextStepBlock`): the
 * person is the deal's owner at the partner and the deal is open. The type comes first, so a deal of a partnership that
 * ended reads as such, whoever owns it.
 */
export function nextStepBlock(
  deal: Pick<Deal, 'partnerOwnerId' | 'status'>, personId: string, type: Pick<Partner, 'signedDate' | 'stage' | 'closed'>,
): NextStepBlock | null {
  if (registerBlock(type) !== null) return 'notRunning';
  return partnerNextStepBlock(deal, personId);
}

/** Whether the person `personId` may change the deal's next step: what both reads answer, by `nextStepBlock`. */
export const mayChangeNextStep = (
  deal: Pick<Deal, 'partnerOwnerId' | 'status'>, personId: string, type: Pick<Partner, 'signedDate' | 'stage' | 'closed'>,
): boolean => nextStepBlock(deal, personId, type) === null;

const BLOCKED: Readonly<Record<NextStepBlock, Failure>> = {
  notRunning: { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_RUNNING },
  notYours: { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS },
  closed: { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_CLOSED },
};
/** Not the person's company's deal (any more): removed, of another company, or of a partner type taken out of Partners. */
const DEAL_GONE: Failure = { ok: false, error: 'not_found', message: COPY.PARTNER_DEAL_GONE };
const CHANGED: Failure = { ok: false, error: 'conflict', message: COPY.PARTNER_NEXT_STEP_CHANGED };

/**
 * A file the save needs that can't be used now (the Partners file, the Deals file, or the store's refusal of the write):
 * `viewUnavailable`'s code, in the save's own words (`PARTNER_NEXT_STEP_UNAVAILABLE`), as registering has its own.
 * [builder's call] The Partners file the standing can't read says it too, since it is the save that fails. Costs if
 * wrong: one condition.
 */
const saveUnavailable = (error?: Failure['error']): Failure => ({ ...viewUnavailable(error), message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE });

/**
 * The store's answer to the write, in the view's words (pre-flight 11): a deal it no longer finds is no longer shared, a
 * next step changed since is a conflict, core's refusal is as core says it (its partner-facing words, or the field's),
 * and anything else, a `forbidden` included, is a file that can't be used now: `forbidden` only ever means the person's
 * access is gone.
 */
function fromApply(out: Failure): Failure {
  if (out.error === 'not_found') return DEAL_GONE;
  if (out.error === 'conflict') return CHANGED;
  if (out.error === 'invalid') return out;
  return saveUnavailable(out.error);
}

/**
 * Changes the next step of one deal of the person's company, of which they are the owner at the partner. In this order:
 * the input; the person's standing (`viewStanding`: the link row first, then Partners, People, the address hash, `can`
 * with either deal tick); the limits, per link and per hashed address; the company's Deals file, of the person's owner
 * (else unavailable); the deal by id among the deals of the person's company's partner types (else no longer shared);
 * `nextStepBlock` (the partnership running, then theirs and open); the link read again; then one write, in which core
 * finds the deal by id among the same partner types again, checks it is theirs and open on the file as it saves, and
 * refuses a next step changed since. One event `partnerView.nextStep` with the deal's id. Answers the stored text.
 */
export async function changeNextStepInView(
  deps: Deps, actor: Actor, input: unknown, meta: { ip: string | null },
): Promise<CommandResult<{ nextStep: string }>> {
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) return invalid(onlyTooLong(parsed.error.issues) ? { nextStep: COPY.DEAL_TOO_LONG(DEAL_NEXT_STEP_MAX) } : undefined);
  const who = await viewStanding(deps, actor, 'partnerView.nextStep');
  if (!who.ok) return who.error === 'forbidden' ? who : saveUnavailable(who.error);
  const { entry, person, named, types } = who.standing;
  const { dealId, nextStep, expectedNextStep } = parsed.data;

  const { perLink, perIp, windowMs } = NEXT_STEP_LIMITS;
  const within = await withinLimits(deps.rateLimits, [
    { key: `nextStep:link:${named.linkId}`, limit: perLink },
    { key: `nextStep:ip:${hashToken(meta.ip ?? 'unknown')}`, limit: perIp },
  ], windowMs, Date.parse(deps.clock()));
  if (!within) return { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_LIMITED };

  // The person's own company's Deals file, from the directory: nothing of the input names it.
  const deals = await deps.directory.dealBook(named.companyId);
  if (!deals || deals.ownerUserId !== entry.ownerUserId) return saveUnavailable('file_not_found');
  const read = await deps.dealBooks.read({ fileId: deals.fileId });
  if (!read.ok) return saveUnavailable(read.error);
  const deal = read.snapshot.value.deals.find((d) => d.id === dealId);
  const type = deal && types.find((t) => t.id === deal.partnerId);
  if (!deal || !type) return DEAL_GONE;
  const block = nextStepBlock(deal, person.id, type);
  if (block !== null) return BLOCKED[block];

  // Right before the write: a request already past the checks must not write after a Turn off or an untick.
  if (!(await liveLink(deps, named, NEXT_STEP_NEED))) return FORBIDDEN;
  const change: DealChange = { kind: 'setNextStep', id: deal.id, nextStep, expectedNextStep, partnerOwnerId: person.id, partnerIds: [type.id] };
  const out = await deps.dealBooks.apply({ fileId: deals.fileId }, change, { now: deps.clock(), actor: actorLabel(named) });
  if (!out.ok) return fromApply(fromStore(out));
  const saved = out.snapshot.value.deals.find((d) => d.id === deal.id);
  // A next step that saved names the deal it saved.
  if (!saved) throw new Error('next_step_without_deal');
  await record(deps, named, 'partnerView.nextStep', deals.fileId, [deal.id]);
  return ok({ nextStep: saved.nextStep });
}
