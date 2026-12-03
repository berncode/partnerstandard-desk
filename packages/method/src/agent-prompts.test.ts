import { describe, expect, it } from 'vitest';
import { AGENT_INSTRUCTIONS, AGENT_PROMPTS, AGENT_RESOURCES } from './agent-prompts';
import { AGENT_SKILLS } from './agent-skills';
import { CALL_GUIDE, TOPICS } from './call-guide';
import { FOUR_C, FOUR_C_LEVELS } from './four-c';
import { RECRUITMENT_STEPS, STAGES, STAGE_LABELS, STEP_LABELS } from './stages';

/** Every text an agent reads: the instructions, each prompt with sample arguments, and each resource. */
function texts(): string[] {
  const out = [AGENT_INSTRUCTIONS];
  for (const p of AGENT_PROMPTS) {
    out.push(p.title, p.description, p.text(Object.fromEntries(p.args.map((a) => [a, `<${a}>`]))));
  }
  for (const r of AGENT_RESOURCES) out.push(r.name, r.title, r.description, r.text);
  return out;
}

describe('the agent prompts, instructions and resources', () => {
  it('every text an agent reads says skill, never job (owner, 2026-12-03)', () => {
    for (const t of texts()) expect(/\bjobs?\b/i.test(t), t).toBe(false);
  });

  it('AGENT_PROMPTS and AGENT_INSTRUCTIONS have no em dash and no "candidate"', () => {
    for (const t of texts()) {
      expect(t.includes('—'), t).toBe(false);
      expect(/candidate/i.test(t), t).toBe(false);
    }
  });

  it('are the seven skills, each using its arguments', () => {
    expect(AGENT_PROMPTS.map((p) => p.name)).toEqual(AGENT_SKILLS.map((s) => s.name));
    for (const p of AGENT_PROMPTS) {
      const text = p.text(Object.fromEntries(p.args.map((a) => [a, `<${a}>`])));
      for (const a of p.args) expect(text).toContain(`<${a}>`);
      expect(text.length).toBeGreaterThan(50);
    }
  });

  it('a prompt is its skill\'s text, with a line for each argument given', () => {
    for (const skill of AGENT_SKILLS) {
      const p = AGENT_PROMPTS.find((x) => x.name === skill.name)!;
      expect(p.args).toEqual([...skill.args]);
      expect(p.text({})).toBe(skill.body);
      for (const a of p.args) expect(p.text({ [a]: '  ' }), `${skill.name} ${a}`).toBe(skill.body);
    }
    const after = AGENT_PROMPTS.find((p) => p.name === 'after-discovery-call')!.text({ partner: ' Acme ' });
    expect(after.startsWith('The partner is Acme.\n\n')).toBe(true);
    expect(after.endsWith(AGENT_SKILLS[1]!.body)).toBe(true);
    const orbit = AGENT_PROMPTS.find((p) => p.name === 'find-partners-with-orbit')!.text({ market: 'Germany' });
    expect(orbit.startsWith('The market is Germany.\n\n')).toBe(true);
    expect(orbit.endsWith(AGENT_SKILLS[4]!.body)).toBe(true);
  });

  it('a prompt without its argument still reads as a sentence', () => {
    for (const p of AGENT_PROMPTS) expect(p.text({})).not.toMatch(/undefined|<|>/);
  });

  it('the prompts name only tools an agent has, and leave decisions to the person', () => {
    const after = AGENT_PROMPTS.find((p) => p.name === 'after-discovery-call')!.text({ partner: 'Acme' });
    expect(after).toContain('log_call');
    expect(after).not.toMatch(/score_4c|move_stage|mark_signed/);
    expect(AGENT_PROMPTS.find((p) => p.name === 'prepare-business-review')!.text({ partner: 'Acme' })).toContain('prepare_review');
    expect(AGENT_PROMPTS.find((p) => p.name === 'weekly-review')!.text({})).toContain('this_week');
  });

  it('the instructions say what PartnerStandard Desk is, that decisions are the person\'s, and where guides and KPIs live', () => {
    expect(AGENT_INSTRUCTIONS).toContain('PartnerStandard Desk');
    expect(AGENT_INSTRUCTIONS).toMatch(/decisions/i);
    expect(AGENT_INSTRUCTIONS).toContain('Knowledge Hub');
    expect(AGENT_INSTRUCTIONS).toMatch(/KPI/);
  });

  it('the instructions name the seven skills and the deals from another CRM', () => {
    for (const s of AGENT_SKILLS) expect(AGENT_INSTRUCTIONS).toContain(s.name);
    expect(AGENT_INSTRUCTIONS).toContain('Seven skills come with this server');
    expect(AGENT_INSTRUCTIONS).toContain('deals from another CRM');
  });

  it('the instructions tell an app without skills or prompts where each skill\'s text is: the address the server lists', () => {
    expect(AGENT_INSTRUCTIONS).toContain('skill://<name>/SKILL.md');
    expect(AGENT_INSTRUCTIONS).toContain(`skill://${AGENT_SKILLS[0]!.name}/SKILL.md`);
  });

  it('the instructions keep a deal\'s stage and a partner\'s stage apart', () => {
    expect(AGENT_INSTRUCTIONS).toContain('a deal\'s facts and its stage');
    expect(AGENT_INSTRUCTIONS).toContain('moving a partner\'s stage or step');
    expect(AGENT_INSTRUCTIONS).not.toContain('moving a stage or a step');
    expect(AGENT_INSTRUCTIONS).toContain('a partner\'s step or stage');
    const stages = AGENT_RESOURCES.map((r) => r.text).join('\n');
    expect(stages).toContain('A deal\'s stage (registered, first_call, demo or negotiation) is a fact of the deal: at the level `change`, update_deal may set it.');
    expect(stages).not.toContain('Moving a stage or a step');
  });

  it('the instructions say decisions are proposals the person answers, desk scores only, and to read list_proposals first', () => {
    expect(AGENT_INSTRUCTIONS).toMatch(/propose/);
    expect(AGENT_INSTRUCTIONS).toContain('desk check');
    expect(AGENT_INSTRUCTIONS).toContain('confirmed check');
    expect(AGENT_INSTRUCTIONS).toContain('list_proposals');
    const after = AGENT_PROMPTS.find((p) => p.name === 'after-discovery-call')!.text({ partner: 'Acme' });
    expect(after).toContain('propose_4c_scores');
    expect(after).toContain('desk check');
  });

  it('the resources hold the stages and steps, the four Cs with their texts, and the call topics', () => {
    expect(AGENT_RESOURCES.map((r) => r.uri)).toEqual([
      'partnerdesk://method/stages', 'partnerdesk://method/four-cs', 'partnerdesk://method/call-topics',
    ]);
    const [stages, fourCs, topics] = AGENT_RESOURCES.map((r) => r.text) as [string, string, string];
    for (const s of STAGES) expect(stages).toContain(STAGE_LABELS[s]);
    for (const s of RECRUITMENT_STEPS) expect(stages).toContain(STEP_LABELS[s]);
    for (const c of FOUR_C) for (const level of FOUR_C_LEVELS[c].levels) expect(fourCs).toContain(level);
    for (const t of TOPICS) {
      expect(topics).toContain(CALL_GUIDE[t].title);
      expect(topics).toContain(CALL_GUIDE[t].learn);
    }
    for (const r of AGENT_RESOURCES) expect(r.mimeType).toBe('text/markdown');
  });
});
