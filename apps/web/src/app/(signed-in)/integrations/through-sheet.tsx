'use client';

import { COPY, INTEGRATION_TOOLS } from '@partner-desk/copy';
import { AGENT_SKILLS } from '@partner-desk/method';
import type { AgentGrant } from '@partner-desk/platform';
import { ArrowRight, Check } from 'lucide-react';
import { cn } from '@/ui/cn';
import { CopyButton } from '@/ui/copy-button';
import { LEVEL_LABEL } from './agents-shared';
import { stepOne } from './integrations-model';

export type IntegrationTool = (typeof INTEGRATION_TOOLS)[number];

/** One step: what to do, a line under it, and whether it is done (a tick in place of its number). */
export interface Step { text: string; sub?: string; done?: boolean }

/** The numbered steps of a side panel: an assistant's three, a tool's two. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="grid gap-2.5">
      {steps.map((step, i) => (
        <li key={step.text} className="flex items-start gap-2.5">
          <span aria-hidden className={cn(
            'grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold',
            step.done ? 'bg-brand-soft text-brand-strong' : 'border border-line-strong text-ink-2',
          )}>
            {step.done ? <Check className="size-3" /> : i + 1}
          </span>
          <div className="min-w-0 pt-px">
            <p className="text-[13px] text-ink">{step.text}</p>
            {step.sub && <p className="text-xs text-ink-3">{step.sub}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** How the work goes: the tool, the person's assistant, Desk. */
function Flow({ tool }: { tool: string }) {
  const pill = 'rounded px-2 py-1 text-xs font-medium';
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={cn(pill, 'bg-surface-2 text-ink-2')}>{tool}</span>
      <ArrowRight className="size-3 text-ink-3" aria-hidden />
      <span className={cn(pill, 'bg-partner-soft text-partner')}>{COPY.INTEGRATION_YOUR_ASSISTANT_PILL}</span>
      <ArrowRight className="size-3 text-ink-3" aria-hidden />
      <span className={cn(pill, 'bg-brand-soft text-brand-strong')}>{COPY.APP_BADGE}</span>
    </div>
  );
}

/**
 * A tool that works through the person's own AI assistant (Granola, Orbit, web search, another CRM): what happens, the
 * flow, two steps, the prompt to ask with Copy, the Desk skill behind it, and what leaves Desk. Step 1 is done when one
 * of the person's assistants has the level the skill needs; `agents` is null when they couldn't be read.
 */
export function ThroughSheet({ tool, agents }: { tool: IntegrationTool; agents: AgentGrant[] | null }) {
  const skill = AGENT_SKILLS.find((s) => s.name === tool.skill);
  const one = stepOne(agents, skill?.level ?? 'read');
  const sub = one.state === 'done' ? COPY.INTEGRATION_STEP_DESK_DONE(one.assistant)
    : one.state === 'low' ? COPY.INTEGRATION_STEP_DESK_LOW(LEVEL_LABEL[one.level])
      : COPY.INTEGRATION_STEP_DESK_HOW;
  // Web search is turned on in the assistant itself, not added under its connectors: no hint for it.
  const hint = tool.id === 'web-search' ? {} : { sub: COPY.INTEGRATION_STEP_TOOL_HINT };
  return (
    <div className="grid min-w-0 gap-4">
      <p className="text-sm text-ink">{tool.intro}</p>
      <Flow tool={tool.name} />
      <Steps steps={[{ text: COPY.INTEGRATION_STEP_DESK, sub, done: one.state === 'done' }, { text: tool.step, ...hint }]} />
      <div>
        <p className="text-xs text-ink-3">{COPY.INTEGRATION_THEN_ASK}</p>
        <div className="mt-1.5 flex flex-wrap items-start gap-2 rounded-md border border-line bg-surface-2 py-2 pr-2 pl-3">
          <p className="min-w-0 flex-1 basis-48 pt-0.5 text-[13px] text-ink">{tool.prompt}</p>
          <CopyButton size="sm" text={tool.prompt}>{COPY.INTEGRATION_COPY_PROMPT}</CopyButton>
        </div>
      </div>
      {skill && <p className="text-[13px] text-ink-2">{COPY.INTEGRATION_SKILL(skill.title)}</p>}
      {/* [builder's call] What leaves Desk as a grey note under a rule, at the end, as the demo's footer note. Costs if wrong: a line. */}
      <p className="border-t border-line pt-3 text-xs text-ink-3">{tool.leaves}</p>
    </div>
  );
}
