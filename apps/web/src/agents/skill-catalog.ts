// The five ready-made jobs as skills over MCP (the "skills" extension): one catalog from the method's texts.
import { memorySkillFiles, SkillCatalog } from '@modelcontextprotocol/server/ext/skills';
import { AGENT_SKILLS, skillMarkdown } from '@partner-desk/method';

let catalog: Promise<SkillCatalog> | undefined;

/** The five skills, built once per process. A failed build is not kept: the next call tries again. */
export function agentSkillCatalog(): Promise<SkillCatalog> {
  catalog ??= SkillCatalog.load(
    memorySkillFiles(Object.fromEntries(AGENT_SKILLS.map((skill) => [`${skill.name}/SKILL.md`, skillMarkdown(skill)]))),
    { strict: true },
  ).catch((error: unknown) => {
    catalog = undefined;
    throw error;
  });
  return catalog;
}
