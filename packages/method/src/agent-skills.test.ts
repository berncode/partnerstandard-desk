import { describe, expect, it } from 'vitest';
import { AGENT_SKILLS, skillMarkdown } from './agent-skills';

const NEEDS = {
  change: 'This skill needs the level "Read and change". Without it, say so first: the person removes PartnerStandard Desk in this app, adds it again and picks that level, or makes a new API key with it.',
  propose: 'This skill needs the level "Read, change and propose". Without it, say so first: the person removes PartnerStandard Desk in this app, adds it again and picks that level, or makes a new API key with it.',
};

describe('the five skills', () => {
  it('are these five, in this order', () => {
    expect(AGENT_SKILLS.map((s) => s.name)).toEqual([
      'weekly-review', 'after-discovery-call', 'prepare-business-review', 'bring-in-deals', 'find-partners-with-orbit',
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

  it('say the level they need, except the review that only reads', () => {
    for (const s of AGENT_SKILLS) {
      if (s.level === 'read') {
        expect(s.body).not.toContain('This skill needs the level');
      } else {
        expect(s.body).toContain(NEEDS[s.level]);
      }
    }
    expect(AGENT_SKILLS.map((s) => s.level)).toEqual(['read', 'change', 'change', 'propose', 'propose']);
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
