import { Bot, BriefcaseBusiness, Database, FlaskConical, Globe, Webhook, type LucideIcon } from 'lucide-react';

export type LogoName =
  | 'google' | 'googledrive' | 'claude' | 'openai' | 'gemini' | 'grok' | 'grokbot' | 'hubspot' | 'twenty' | 'granola' | 'orbit'
  | 'database' | 'test' | 'assistant' | 'crm' | 'web' | 'webhook';

/** Logos that are files in `public/logos/` (sources in its README). */
export const FILE_LOGOS: Partial<Record<LogoName, string>> = {
  google: 'google.svg',
  googledrive: 'googledrive.svg',
  claude: 'claude.svg',
  openai: 'openai.svg',
  gemini: 'googlegemini.svg',
  grok: 'grok.png',
  grokbot: 'grokbot.png',
  hubspot: 'hubspot.svg',
  twenty: 'twenty.svg',
  granola: 'granola.png',
  orbit: 'orbit.png',
};

/** The rest draw an app icon: they are kinds of tools, not companies. */
const ICONS: Partial<Record<LogoName, LucideIcon>> = {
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
        // Rounded a little, so an app icon drawn as a square (Granola, Grok Bot) sits in the tile like the others.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/logos/${file}`} alt="" width={20} height={20} className="rounded-[4px]" />
      ) : Icon ? (
        <Icon className="size-4 text-neutral-700" aria-hidden />
      ) : null}
    </span>
  );
}
