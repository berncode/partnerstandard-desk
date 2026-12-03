// What PartnerStandard Desk's MCP server tells an agent (spec 5.5): its instructions, one prompt per skill and three resources. Method
// content, so it lives here with the method's own license. Tool names in the texts are the agent tools' names.
import { CALL_GUIDE, TOPICS } from './call-guide';
import { AGENT_SKILLS, type AgentSkill } from './agent-skills';
import { FOUR_C, FOUR_C_LEVELS } from './four-c';
import { RECRUITMENT_STEPS, STAGES, STAGE_LABELS, STEP_LABELS } from './stages';

export interface AgentPrompt {
  name: string;
  title: string;
  description: string;
  /** The prompt's arguments, all optional text. */
  args: string[];
  text: (args: Record<string, string>) => string;
}

export interface AgentResource {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: 'text/markdown';
  text: string;
}

/** The server's instructions: what PartnerStandard Desk is, that decisions are the person's, where guides and KPIs live. */
export const AGENT_INSTRUCTIONS = [
  'PartnerStandard Desk is where a partner manager runs each partner from the first idea to exit: the partners and their stages, '
    + 'markets with their partner hypotheses, partner programs, business cases, Mutual Action Plans (MAPs) and business reviews. '
    + 'You act in the name of the person who connected you, on their own work only.',
  'Read tools are always allowed. Change tools, when the person allowed them, make small changes: log a call, update a '
    + 'partner\'s facts and contacts, a MAP activity or milestone, a review\'s prep, a market\'s texts, a business case, a deal\'s '
    + 'facts and its stage, or the company facts. Send the expectedUpdatedAt you read with a change. When the answer is a conflict, read again before you '
    + 'change anything. Calculation tools work out a business case, a program\'s cost, a 4C recommendation or a MAP\'s health '
    + 'from what you send, and store nothing.',
  'Decisions are the person\'s: moving a partner\'s stage or step, signing, closing, exit, 4C scores, whether a partner hypothesis holds '
    + 'or a market is validated, sharing, sending and deleting. Suggest them with your reasons, and let the person make them in '
    + 'PartnerStandard Desk.',
  'When the person allowed proposing, the propose tools make some of these decisions a proposal: 4C scores, a partner\'s step or stage, '
    + 'closing, signing, new partners, a hypothesis\'s or a market\'s status, and deals from another CRM. Each proposal waits for the person, who accepts '
    + 'or rejects it in PartnerStandard Desk; nothing changes before. 4C scores are always desk check scores: the confirmed check and '
    + 'moving into Exit stay the person\'s alone. Read list_proposals before you propose again: a new proposal of yours for the '
    + 'same target replaces the one that waits.',
  'Seven skills come with this server, each also as a prompt of the same name: weekly-review (what needs the person), '
    + 'after-discovery-call (log a call and say what it means), prepare-business-review (fill a review\'s prep), bring-in-deals '
    + '(deals from a CRM that isn\'t connected here), find-partners-with-orbit (partners Orbit finds missing, proposed here), '
    + 'desk-check (research a new partner and score the four Cs) and map-after-meeting (update a MAP from a meeting\'s notes). '
    + 'Use the skill when the person asks for what it does. If your app shows neither skills nor prompts, read the skill\'s text '
    + 'as the resource skill://<name>/SKILL.md, for example skill://weekly-review/SKILL.md, and follow it.',
  'For the partnership method, guides and KPIs, use the PartnerStandard Knowledge Hub\'s own MCP server. The resources here hold '
    + 'only a partner\'s stage names, the four Cs and the discovery call\'s six topics.',
].join('\n\n');

/** The line a prompt's argument adds before the text, or nothing when it is missing or blank. */
const ARG_LINES: Record<AgentSkill['args'][number], (value: string) => string> = {
  partner: (v) => `The partner is ${v}.`,
  market: (v) => `The market is ${v}.`,
};

/** One prompt for each skill, of the same name: the lines of the arguments given, then the text. */
export const AGENT_PROMPTS: ReadonlyArray<AgentPrompt> = AGENT_SKILLS.map((skill) => ({
  name: skill.name,
  title: skill.title,
  description: skill.description,
  args: [...skill.args],
  text: (args) => {
    const lines = skill.args.flatMap((key) => {
      const value = args[key]?.trim();
      return value ? [ARG_LINES[key](value)] : [];
    });
    return lines.length ? [...lines, '', skill.body].join('\n') : skill.body;
  },
}));

const stagesText = [
  '# Stages',
  'A partner moves through five stages. Every company is a partner from the day it is added; only its stage and step change.',
  ...STAGES.map((s, i) => {
    const line = `${i + 1}. ${STAGE_LABELS[s]} (\`${s}\`)`;
    if (s !== 'recruitment') return line;
    return `${line}, in four steps: ${RECRUITMENT_STEPS.map((step) => `${STEP_LABELS[step]} (\`${step}\`)`).join(', ')}.`;
  }),
  'Moving a partner to another stage or step, signing, closing a partner and exit are the person\'s decisions in PartnerStandard Desk. A deal\'s stage (registered, first_call, demo or negotiation) is a fact of the deal: at the level `change`, update_deal may set it.',
].join('\n\n');

const fourCsText = [
  '# The four Cs',
  'Each C is scored from 0 to 3. A partner has two sets of scores: the desk check, from research before the first call, and '
    + 'the confirmed check, after talking with the partner. A 0 on any C means skip at the desk and stop once confirmed. The scores are the person\'s to set.',
  ...FOUR_C.map((c) => [
    `## ${FOUR_C_LEVELS[c].label} (\`${c}\`)`,
    ...FOUR_C_LEVELS[c].levels.map((text, score) => `- ${score}: ${text}`),
  ].join('\n')),
].join('\n\n');

const callTopicsText = [
  '# The discovery call\'s six topics',
  'The discovery call is for learning, not selling or qualifying. log_call sorts notes under these headings into the six '
    + 'topics; text under any other heading goes to Other notes.',
  ...TOPICS.map((t) => [
    `## ${CALL_GUIDE[t].title}`,
    `What to learn: ${CALL_GUIDE[t].learn}`,
    'Questions:',
    ...CALL_GUIDE[t].questions.map((q) => `- ${q}`),
  ].join('\n')),
].join('\n\n');

/** Read-only method resources. Guides and KPIs stay with the Knowledge Hub's own MCP server. */
export const AGENT_RESOURCES: ReadonlyArray<AgentResource> = [
  {
    uri: 'partnerdesk://method/stages', name: 'stages', title: 'Stages and steps', mimeType: 'text/markdown',
    description: 'The five stages of a partnership and the four steps of recruitment, with the ids the tools use.',
    text: stagesText,
  },
  {
    uri: 'partnerdesk://method/four-cs', name: 'four-cs', title: 'The four Cs', mimeType: 'text/markdown',
    description: 'Customer base, credibility, capability and commitment, with what each score from 0 to 3 means.',
    text: fourCsText,
  },
  {
    uri: 'partnerdesk://method/call-topics', name: 'call-topics', title: 'Discovery call topics', mimeType: 'text/markdown',
    description: 'The six topics of the discovery call, what to learn and what to ask, as log_call sorts notes into them.',
    text: callTopicsText,
  },
];
