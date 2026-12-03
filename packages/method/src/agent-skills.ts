// The ready-made skills for an agent (spec 5.5; the last two: issue 29). One text each: the MCP server offers it as a skill, and as a prompt.
// The word people read is "skill", not "job" (owner, 2026-12-03).
// Method content, so it lives here with the method's own license. Tool names in the texts are the agent tools' names.

import { STAGE_LABELS } from './stages';

export type SkillLevel = 'read' | 'change' | 'propose';

export interface AgentSkill {
  name: string;
  title: string;
  /** What it does and when to use it; at most 1,024 characters. */
  description: string;
  /** What its main task needs. */
  level: SkillLevel;
  /** Tools above `level` the text names for "if you can propose" only. */
  optionalTools: readonly string[];
  args: readonly ('partner' | 'market')[];
  /** Markdown, starts with '# '. */
  body: string;
}

/** The sentence that says which level a skill needs, for the levels above read. */
function needs(level: 'change' | 'propose'): string {
  const name = level === 'change' ? 'Read and change' : 'Read, change and propose';
  return `This skill needs the level "${name}". Without it, say so first: the person removes PartnerStandard Desk in this app, adds it again and picks that level, or makes a new API key with it.`;
}

export const AGENT_SKILLS: ReadonlyArray<AgentSkill> = [
  {
    name: 'weekly-review',
    title: 'Weekly review',
    description: 'Run the person\'s weekly partner review in PartnerStandard Desk: what needs them, most urgent first, with the next step for each. Use when they ask for their weekly review, what needs them this week, or which partners to look at.',
    level: 'read',
    optionalTools: [],
    args: [],
    body: [
      '# Weekly review',
      'This skill only reads: change nothing and propose nothing.',
      [
        '1. Read This week with `this_week`.',
        '2. List what needs the person, most urgent first, one line each with what to do next: business reviews coming up, partnerships that need attention, MAP activities due, deal registrations waiting for an answer, partners waiting in recruitment, signed partners with no activity, and how many proposals wait.',
        '3. Use `get_map` or `get_partner` when a line needs more.',
        '4. If nothing needs them, say so in one line.',
      ].join('\n'),
    ].join('\n\n'),
  },
  {
    name: 'after-discovery-call',
    title: 'After a discovery call',
    description: 'Log a discovery call in PartnerStandard Desk, then suggest or propose what it means for the partner hypothesis and the 4C desk check. Use after a first call with a partner, or when the person has call notes to keep.',
    level: 'change',
    optionalTools: ['propose_4c_scores', 'propose_hypothesis_status'],
    args: ['partner'],
    body: [
      '# After a discovery call',
      needs('change'),
      [
        '1. Find the partner with `list_partners` and read it with `get_partner`. If several fit, ask which one. If a call of the same day is logged already, ask before you log another.',
        '2. Take the notes from the person, or from a notes app they connected, for example Granola. Without notes, ask. Never make them up.',
        '3. Log the call with `log_call`, kind discovery, with the notes as they are: notes under the six topic headings go into the topics, the rest goes to Other notes.',
        '4. Read the partner hypothesis of its market with `get_market`. Say whether the call supports it, and which 4C scores the call suggests, each with a reason from the notes.',
        '5. If you can propose, read `list_proposals`, then propose those desk check scores with `propose_4c_scores`, each letter with its evidence from the notes, and the hypothesis\'s status with `propose_hypothesis_status` if the call settles it. The person accepts or rejects them in PartnerStandard Desk.',
      ].join('\n'),
      'Don\'t change the hypothesis, the scores or the stage yourself: the person decides those in PartnerStandard Desk.',
    ].join('\n\n'),
  },
  {
    name: 'prepare-business-review',
    title: 'Prepare the business review for a partner',
    description: 'Prepare a partner\'s coming business review in PartnerStandard Desk: read the MAP, the business case, the deals and the last review, then fill the prep. Use when the person asks to prepare or get ready for a business review or QBR.',
    level: 'change',
    optionalTools: [],
    args: ['partner'],
    body: [
      '# Prepare the business review',
      needs('change'),
      [
        '1. Find the partner\'s MAP with `list_maps` and read it with `get_map`. If several fit, ask which one.',
        '2. Read its business case with `list_cases` and `get_case`, and the coming review with `get_review`. `list_reviews` shows the held ones, with what was agreed last time.',
        '3. Read the partner\'s deals with `list_deals`, and its category\'s operating model with `get_operating_model`: the numbers it keeps and the three questions a review asks. The category Other has no model: skip it.',
        '4. Fill the prep with `prepare_review`: a reason for each activity of the horizon that isn\'t done, the numbers you can back up, the blockers, and commitments for the next horizon, each with its side. Send only what the MAP, the case, the deals or the person\'s notes support. Keep what the prep has: fill only what is empty, and don\'t add a blocker or a commitment that is there already.',
        '5. Say what you filled, what is still open, and which of the three questions the person should ask.',
      ].join('\n'),
      'Don\'t hold the review: the person does that with the partner.',
    ].join('\n\n'),
  },
  {
    name: 'bring-in-deals',
    title: 'Bring in deals from another CRM',
    description: 'Bring deals with partners from another CRM, such as Pipedrive or Zoho, into PartnerStandard Desk: propose the new ones and update the ones on the list. Use when the person asks to bring in, import or update deals from a CRM that PartnerStandard Desk is not connected to.',
    level: 'propose',
    optionalTools: [],
    args: [],
    body: [
      '# Bring in deals from another CRM',
      needs('propose'),
      'The CRM must be connected to this app. If it isn\'t, say so: the person can paste a table on the partner\'s Deals tab instead. If PartnerStandard Desk refuses because a CRM is connected to it, stop: that CRM fills the deals. Never write to the CRM.',
      [
        '1. Agree on the time, for example deals that changed in the last 7 days.',
        '2. Read `get_overview`: if its crm is not null, a CRM is connected to PartnerStandard Desk, so stop and say that this CRM fills the deals. Then read the partners with `list_partners` and the company\'s currency with `get_company_facts`. In the CRM, read the deals that involve one of these partners.',
        '3. Go partner by partner. Read its deals with `list_deals` and compare by customer and deal name.',
        '4. A deal on the list that changed: update it with `update_deal`, with the updatedAt you read as expectedUpdatedAt. Leave a deal with a crmId alone.',
        '5. New deals: read `list_proposals` first. If one of yours waits for this partner, the new one replaces it: send every deal with this partner that isn\'t on the list yet, not only the new ones, or ask the person to answer the waiting one first. Send them with `propose_deals`, at most 50 for a partner. Leave out what you don\'t know, and never guess who brought a deal. Leave out a value in another currency and say so.',
        '6. Say, for each partner, how many you proposed, how many you updated and what you left out. Nothing proposed is on the list until the person adds it in PartnerStandard Desk.',
      ].join('\n'),
    ].join('\n\n'),
  },
  {
    name: 'find-partners-with-orbit',
    title: 'Find partners with Orbit',
    description: 'Find partners the person\'s company is missing with Orbit, leave out the ones PartnerStandard Desk has already, and propose the rest as new partners for one market. Use when the person asks which partners they are missing, who their competitors work with, or to bring partners from Orbit into PartnerStandard Desk.',
    level: 'propose',
    optionalTools: [],
    args: ['market'],
    body: [
      '# Find partners with Orbit',
      needs('propose'),
      'Orbit must be connected to this app. If it isn\'t, say so and point to the market in PartnerStandard Desk: on its Market hypothesis tab, under Find partners with AI, Copy search prompt does the search without Orbit. Give Orbit company names and websites only: never a business case, a plan, a review, a deal or a note. Never start an Expand in Orbit: it costs the person credits.',
      [
        '1. Read PartnerStandard Desk first: `list_markets`, and ask which market when there are several; `get_market` for its must-haves, partner hypotheses and exclusions; every page of `list_partners` for who is a partner already, at any stage and also closed.',
        '2. Use Orbit\'s playbook partner-gaps (a skill, or a prompt of the same name) up to its shortlist. Don\'t send Orbit the partners you read in PartnerStandard Desk: you leave them out yourself in step 3. If you can\'t find the playbook, say so, and offer the search prompt instead.',
        '3. Leave out companies that are partners in PartnerStandard Desk, excluded in the market, or closed as "no". Say how many you left out and why.',
        '4. Show the rest as a short table: company, website, reason, source. Say what comes from Orbit and what is your own judgment. Ask which ones to propose, and for which partner hypothesis if the market has several.',
        '5. Only after the person\'s yes: read PartnerStandard Desk\'s `list_proposals` (Orbit has a tool of the same name). If one of yours waits for this market and hypothesis, say so and ask before you send: the new one replaces it, so add its companies to the chosen ones. Then send them with `propose_partners`, the reason in whyItFits and Orbit\'s sources in sourceDetail. alreadyPartners in the answer names the ones that are partners after all.',
        '6. Say that the companies wait in the market\'s Pipeline, and that nothing is added until the person picks them.',
      ].join('\n'),
    ].join('\n\n'),
  },
  // Issue 29, approved 2026-12-03: works at every level; proposing is its last step, only when allowed.
  {
    name: 'desk-check',
    title: 'Desk check of a new partner',
    description: 'Do the desk check of a new partner in PartnerStandard Desk: research the company on the web and score the four Cs, each with its evidence, then propose the scores if the person allows it. Use when the person asks for a desk check, to research or qualify a new partner, or whether a company is worth a first call.',
    level: 'read',
    optionalTools: ['propose_4c_scores'],
    args: ['partner'],
    body: [
      '# Desk check of a new partner',
      'This skill reads and researches. It changes nothing in PartnerStandard Desk, and it proposes scores only if the person allowed proposing.',
      [
        '1. Find the partner with `list_partners` and read it with `get_partner`. If several fit, ask which one. If the company has more than one partner type, ask which one to check. If that type has desk check scores already, say so and ask before you go on.',
        '2. If the partner has a market, read it with `get_market`: its must-haves, partner hypotheses and exclusions. The resource partnerdesk://method/four-cs says what each score from 0 to 3 means.',
        '3. Research the company on the web: its website, customers and case studies, size, certifications, the vendors it works with, and recent news. If you can\'t search the web, say so and ask the person for links or notes. Never make up a fact.',
        '4. Score the four Cs from 0 to 3: customer base, credibility, capability and commitment. Give each score one or two sentences of evidence and the links it rests on. Commitment is hard to see from outside. If the sources show nothing for a C, don\'t score it 0, because 0 means skip: leave it out and name it as a question for the discovery call. Then say whether the company fits the market\'s must-haves and hypothesis, and what the discovery call should find out.',
        `5. If you can propose, read \`list_proposals\`, then propose the scores you have in one proposal with \`propose_4c_scores\`, each with its evidence and links. The person accepts or rejects them in PartnerStandard Desk. If you can't propose, show the scores: the person enters them on the partner's ${STAGE_LABELS.recruitment} tab.`,
      ].join('\n'),
      'Don\'t move the partner\'s step: the person decides that in PartnerStandard Desk.',
    ].join('\n\n'),
  },
  // Issue 29: asks before every change, because the partner sees the MAP; never deletes.
  {
    name: 'map-after-meeting',
    title: 'Update the MAP after a meeting',
    description: 'Update a partner\'s Mutual Action Plan (MAP) in PartnerStandard Desk from a meeting\'s notes: mark what was done, add what was agreed and move dates, after the person\'s yes. Use after a meeting or call with a partner, or when the person has notes that change the plan.',
    level: 'change',
    optionalTools: [],
    args: ['partner'],
    body: [
      '# Update the MAP after a meeting',
      needs('change'),
      'The partner sees the MAP. So show the person every change first, and make it only after their yes. Never delete an activity: one that is no longer needed gets the status na (N/A on screen), with the reason added to its note.',
      [
        '1. Find the partner\'s MAP with `list_maps` and read it with `get_map`: its activities, milestones and the people on both sides. If several fit, ask which one. If the partner has no MAP yet, say so and stop: the person starts one in PartnerStandard Desk.',
        '2. Take the notes from the person, or from a notes app they connected, for example Granola. Without notes, ask. Never make them up.',
        '3. Match the notes to the plan: activities that were done, activities with a new due date or owner, new activities that were agreed (with their side: us, partner or joint; an owner from the MAP\'s people; a due date; a milestone if one fits), and milestones reached or moved.',
        '4. Show these changes as a short list and ask for a yes. Leave out what the notes don\'t say clearly, and say what you left out.',
        '5. After the yes: change activities with `update_activity`, with the updatedAt you read as expectedUpdatedAt; add the new ones with `add_activity`; change milestones with `update_milestone`. A note you send replaces the old one: keep what it said and add to it. On a conflict, read the MAP again and check that the change still fits.',
        '6. Say what you changed. If the meeting was a call, offer to log it with `log_call`, kind follow_up.',
      ].join('\n'),
      'Don\'t change the partner\'s stage and don\'t hold a business review: the person does those.',
    ].join('\n\n'),
  },
];

/** The SKILL.md: front matter with name and description only (JSON strings are valid YAML), then the body. */
export function skillMarkdown(skill: AgentSkill): string {
  return `---\nname: ${JSON.stringify(skill.name)}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.body}`;
}
