import { describe, expect, it } from 'vitest';
import { AGENT_SKILLS, skillMarkdown } from './agent-skills';

const NEEDS = {
  change: 'This skill needs the level "Read and change". Without it, say so first: the person removes PartnerStandard Desk in this app, adds it again and picks that level, or makes a new API key with it.',
  propose: 'This skill needs the level "Read, change and propose". Without it, say so first: the person removes PartnerStandard Desk in this app, adds it again and picks that level, or makes a new API key with it.',
};

describe('the seven skills', () => {
  it('are these seven, in this order (the last two: issue 29)', () => {
    expect(AGENT_SKILLS.map((s) => s.name)).toEqual([
      'weekly-review', 'after-discovery-call', 'prepare-business-review', 'bring-in-deals', 'find-partners-with-orbit',
      'desk-check', 'map-after-meeting',
    ]);
  });

  it('have a valid name, a description and a body that starts with a heading', () => {
    for (const s of AGENT_SKILLS) {
      expect(s.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(s.name.length).toBeLessThanOrEqual(64);
      expect(s.description.length).toBeGreaterThan(0);
      expect(s.description.length).toBeLessThanOrEqual(1024);
      expect(s.body.startsWith('# ')).toBe(true);
      expect(s.body.length).toBeLessThan(100 * 1024);
    }
  });

  it('have no em dash and no "candidate"', () => {
    for (const s of AGENT_SKILLS) {
      for (const t of [s.title, s.description, s.body]) {
        expect(t.includes('—'), t).toBe(false);
        expect(/candidate/i.test(t), t).toBe(false);
      }
    }
  });

  it('say the level they need, except the two that only read', () => {
    for (const s of AGENT_SKILLS) {
      if (s.level === 'read') {
        expect(s.body).not.toContain('This skill needs the level');
      } else {
        expect(s.body).toContain(NEEDS[s.level]);
      }
    }
    expect(AGENT_SKILLS.map((s) => s.level)).toEqual(['read', 'change', 'change', 'propose', 'propose', 'read', 'change']);
  });

  it('the desk check asks which partner type and before checking again, researches without inventing, and proposes all four at once', () => {
    const desk = AGENT_SKILLS.find((s) => s.name === 'desk-check')!;
    expect(desk.args).toEqual(['partner']);
    expect(desk.optionalTools).toEqual(['propose_4c_scores']);
    for (const words of ['ask which one to check', 'say so and ask before you go on', 'If you can\'t search the web, say so', 'Never make up a fact', 'don\'t score it 0, because 0 means skip', 'the scores you have in one proposal', 'Don\'t move the partner\'s step']) {
      expect(desk.body, words).toContain(words);
    }
  });

  it('the MAP after a meeting changes the plan only after a yes, never deletes, and reads again on a conflict', () => {
    const map = AGENT_SKILLS.find((s) => s.name === 'map-after-meeting')!;
    expect(map.args).toEqual(['partner']);
    expect(map.body.split('\n\n')[1]).toBe(NEEDS.change);
    for (const words of ['The partner sees the MAP', 'only after their yes', 'Never delete an activity', 'read the MAP again', 'kind follow_up', 'Never make them up', 'has no MAP yet, say so and stop', 'keep what it said and add to it']) {
      expect(map.body, words).toContain(words);
    }
  });

  it('the Orbit skill keeps the two proposals lists apart and never starts an Expand', () => {
    const orbit = AGENT_SKILLS.find((s) => s.name === 'find-partners-with-orbit')!;
    expect(orbit.body).toContain('PartnerStandard Desk\'s `list_proposals`');
    expect(orbit.body).toContain('Never start an Expand');
    expect(orbit.body).toContain('Don\'t send Orbit the partners you read in PartnerStandard Desk');
  });

  it('the deal and Orbit skills keep a waiting proposal, the deals skill stops with a connected CRM, the prep keeps what is filled', () => {
    const body = (name: string) => AGENT_SKILLS.find((s) => s.name === name)!.body;
    for (const name of ['bring-in-deals', 'find-partners-with-orbit']) expect(body(name)).toContain('If one of yours waits for this');
    expect(body('bring-in-deals')).toContain('`get_overview`');
    expect(body('prepare-business-review')).toContain('fill only what is empty');
  });

  it('SKILL.md has front matter with name and description only, then the body', () => {
    for (const s of AGENT_SKILLS) {
      const md = skillMarkdown(s);
      expect(md.startsWith(`---\nname: "${s.name}"\ndescription: "`)).toBe(true);
      expect(md.split('\n').filter((l) => l === '---')).toHaveLength(2);
      expect(md.endsWith(s.body)).toBe(true);
      const front = md.slice(4, md.indexOf('\n---\n'));
      expect(front.split('\n')).toEqual([`name: ${JSON.stringify(s.name)}`, `description: ${JSON.stringify(s.description)}`]);
    }
  });
});
