import { AGENT_TOOLS } from '@partner-desk/commands';
import { COPY, MAP_ACTIVITY_STATUS_LABELS } from '@partner-desk/copy';
import { AGENT_SKILLS } from '@partner-desk/method';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PARTNER_TAB_LABELS } from '@/partner/partner-model';
import { agentSkillCatalog } from './skill-catalog';

const RANK = { read: 0, calc: 0, change: 1, propose: 2 } as const;
const toolsIn = (body: string) => [...body.matchAll(/`([a-z0-9]+(?:_[a-z0-9]+)+)`/g)].map((m) => m[1]!);
/** The camelCase words of a body, such as whyItFits: the fields of a tool's input or answer. */
const fieldsIn = (body: string) => [...new Set([...body.matchAll(/\b[a-z]+(?:[A-Z][a-z0-9]*)+\b/g)].map((m) => m[0]))];

describe('the agent skill catalog', () => {
  it('loads strictly and holds every skill, by name', async () => {
    const catalog = await agentSkillCatalog();
    expect(catalog.entries.map((e) => e.frontmatter.name).sort()).toEqual(AGENT_SKILLS.map((s) => s.name).sort());
  });

  it('is built once: a second call gives the same catalog', async () => {
    expect(await agentSkillCatalog()).toBe(await agentSkillCatalog());
  });

  it('every snake_case word in a body is a tool, and no tool is above the skill’s level unless it is optional', () => {
    for (const skill of AGENT_SKILLS) {
      for (const name of toolsIn(skill.body)) {
        const tool = AGENT_TOOLS.find((t) => t.name === name);
        expect({ skill: skill.name, name, known: tool !== undefined }).toEqual({ skill: skill.name, name, known: true });
        if (skill.optionalTools.includes(name)) {
          expect(RANK[tool!.level], `${skill.name} ${name}`).toBeGreaterThan(RANK[skill.level]);
        } else {
          expect(RANK[tool!.level], `${skill.name} ${name}`).toBeLessThanOrEqual(RANK[skill.level]);
        }
      }
      for (const name of skill.optionalTools) expect(toolsIn(skill.body), `${skill.name} ${name}`).toContain(name);
      const needed = Math.max(0, ...toolsIn(skill.body).filter((n) => !skill.optionalTools.includes(n)).map((n) => RANK[AGENT_TOOLS.find((t) => t.name === n)!.level]));
      expect(RANK[skill.level], `${skill.name} level equals what its tools need`).toBe(needed);
    }
  });

  it('every field a body names is in the input or the description of a tool the body names, so a renamed field fails here', () => {
    for (const skill of AGENT_SKILLS) {
      const tools = AGENT_TOOLS.filter((t) => toolsIn(skill.body).includes(t.name));
      for (const field of fieldsIn(skill.body)) {
        const named = tools.some((t) => t.description.includes(field)
          || JSON.stringify(z.toJSONSchema(t.input, { unrepresentable: 'any' })).includes(`"${field}"`));
        expect({ skill: skill.name, field, named }).toEqual({ skill: skill.name, field, named: true });
      }
    }
    // The fields the texts name today, so the test can't pass by finding none.
    expect(AGENT_SKILLS.flatMap((s) => fieldsIn(s.body)).sort()).toEqual(
      ['alreadyPartners', 'crmId', 'expectedUpdatedAt', 'expectedUpdatedAt', 'sourceDetail', 'updatedAt', 'updatedAt', 'whyItFits'],
    );
  });

  it('each body above read names its level, in quotes, as the screen does', () => {
    for (const skill of AGENT_SKILLS) {
      if (skill.level === 'change') expect(skill.body).toContain(`"${COPY.AGENT_LEVEL_CHANGE}"`);
      if (skill.level === 'propose') expect(skill.body).toContain(`"${COPY.AGENT_LEVEL_PROPOSE}"`);
    }
  });

  it('the desk check names the partner tab and the MAP skill the status as the screen does (issue 29)', () => {
    const body = (name: string) => AGENT_SKILLS.find((s) => s.name === name)!.body;
    expect(body('desk-check')).toContain(`partner's ${PARTNER_TAB_LABELS.recruitment} tab`);
    expect(body('map-after-meeting')).toContain(`(${MAP_ACTIVITY_STATUS_LABELS.na} on screen)`);
  });

  it('the Orbit body names the two button words the person sees', () => {
    const orbit = AGENT_SKILLS.find((s) => s.name === 'find-partners-with-orbit')!;
    expect(orbit.body).toContain(COPY.FIND_WITH_AI);
    expect(orbit.body).toContain(COPY.COPY_SEARCH_PROMPT);
    expect(orbit.body).toContain(COPY.TAB_MARKET_HYPOTHESIS);
  });
});
