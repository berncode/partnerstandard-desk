import { Bot, BriefcaseBusiness, Database, FlaskConical, Globe, NotebookPen, Webhook, type LucideIcon } from 'lucide-react';

export type LogoName =
  | 'google' | 'googledrive' | 'claude' | 'openai' | 'hubspot' | 'twenty' | 'granola' | 'orbit'
  | 'database' | 'test' | 'assistant' | 'crm' | 'web' | 'webhook';

/** Logos that are files in `public/logos/` (sources in its README). */
export const FILE_LOGOS: Partial<Record<LogoName, string>> = {
  google: 'google.svg',
  googledrive: 'googledrive.svg',
  claude: 'claude.svg',
  openai: 'openai.svg',
  hubspot: 'hubspot.svg',
  twenty: 'twenty.svg',
  orbit: 'orbit.png',
};

// [builder's call] Granola publishes no logo file with clear terms, so it gets an icon. If the owner
// gets a file from Granola, add it to FILE_LOGOS and drop this line. Costs: a generic icon until then.
const ICONS: Partial<Record<LogoName, LucideIcon>> = {
  granola: NotebookPen,
  database: Database,
  test: FlaskConical,
  assistant: Bot,
  crm: BriefcaseBusiness,
  web: Globe,
  webhook: Webhook,
};

/**
 * A 32 px white tile with a border; white in dark mode too, so black marks stay visible. [builder's call] The border is
 * the app's line color, as the accepted demo has it (the theme has no `border` color: the text's would show, near black).
 * Costs if wrong: a border a shade lighter or darker than wanted.
 */
export function IntegrationLogo({ logo }: { logo: LogoName }) {
  const file = FILE_LOGOS[logo];
  const Icon = ICONS[logo];
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-line bg-white">
      {file ? (
        // A tiny static file: next/image gains nothing here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/logos/${file}`} alt="" width={20} height={20} />
      ) : Icon ? (
        <Icon className="size-4 text-neutral-700" aria-hidden />
      ) : null}
    </span>
  );
}
