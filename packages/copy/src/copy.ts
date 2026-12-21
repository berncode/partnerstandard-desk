import { CRM_NAMES, PARTNER_ACCESS_LABELS, REGISTRATION_STATE_LABELS } from './option-labels';

/** "Reseller" reads "reseller"; a word with capitals inside ("OEM", "IPaaS") keeps them. */
function plainType(typeLabel: string): string {
  return typeLabel.replace(/\p{L}+/gu, (word) => (/^\p{Lu}\p{Ll}*$/u.test(word) ? word.toLowerCase() : word));
}

/** The label of the partner type Other, as PARTNER_TYPE_LABELS has it. It reads "partner" in a sentence. */
const OTHER_LABEL = 'Other';
/** The People section on a partner's page, and its Access button: named again where a line points at them. */
const PEOPLE_TITLE = 'People';
const ACCESS_BUTTON = 'Access';
const CHANGE_PEOPLE_BUTTON = 'Change';

/** The type as a noun after "your": "reseller", "OEM partner"; "partner" for Other. */
function typeNoun(typeLabel: string): string {
  return typeLabel === OTHER_LABEL ? 'partner' : plainType(typeLabel);
}

/** The type with its article, as partnerTypePhrase does: "a reseller", "an OEM partner"; "a partner" for Other. */
export function typeWithArticle(typeLabel: string): string {
  const noun = typeNoun(typeLabel);
  return `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
}

/** Why a partner type of Other has no program (shown grayed out, in Program Designer's style for the other types). */
export const PROGRAM_OTHER_REASON = 'Not covered: a partnership that fits none of the types has no standard program.';

/** The Overview's three periods, as core names them (`OVERVIEW_PERIODS`). */
type OverviewPeriodKey = 'quarter' | 'last-quarter' | 'last-12-months';
/** An Overview period inside a sentence: "2 reviews this quarter", "in the last 12 months". */
function inThePeriod(period: OverviewPeriodKey): string {
  return { quarter: 'this quarter', 'last-quarter': 'last quarter', 'last-12-months': 'in the last 12 months' }[period];
}

/**
 * What a channel review's seller did in the period, in the screens' words (operating models, decision 10): how many deals
 * they registered, the stage names of the open deals they own, and the days their deals were won and lost, newest first.
 */
export interface SellerDidWords { registered: number; open: readonly string[]; won: readonly string[]; lost: readonly string[] }

/** Every message a user reads from core and commands. One place, so the owner can review the words. */
export const COPY = {
  ONE_STEP: 'Move one step at a time.',
  HYPOTHESIS_FIRST: "Write the partner hypothesis first. If either side can't be stated credibly, record 'not now' instead.",
  CONFIRM_FIRST: 'Score all four Cs in the confirmed check first.',
  MAP_BEFORE_SIGNING: "Don't sign the agreement before the MAP is agreed.",
  TOO_LONG: 'This is longer than a sheet cell can hold. Shorten it, or split it over two calls.',
  STEP_ONLY_IN_RECRUITMENT: 'A step only applies in recruitment.',
  /** A partner type's level is a level of its program: no program, no level. */
  LEVEL_NEEDS_PROGRAM: 'Pick a program before a level.',
  SIGNED_CANT_BE_CLOSED: "A signed partner can't be closed.",
  ONLY_SIGNED_CAN_EXIT: 'Only a signed partner can exit.',
  EXIT_DATE_BEFORE_SIGNING: "The exit date can't be before the signing date.",
  ONE_STAGE: 'Move one stage at a time.',
  REOPEN_BEFORE_SIGNING: 'Reopen this partner before you mark it signed.',
  NO_BACK_TO_RECRUITMENT: "A signed partner can't go back to recruitment.",
  CLOSE_AFTER_SIGNING: "A signed partner can't be closed. Use Mark exited instead.",
  EXIT_BEFORE_SIGNING: 'Only a signed partner can be marked exited. Close it as not now or no instead.',
  REASON_NEEDED: 'Add a reason.',
  ALREADY_EXITED: 'This partner is already marked exited.',
  ALREADY_SIGNED: 'This partner is already signed.',
  UNDO_SIGNED_NOT_SIGNED: "This partner isn't signed, so there is no signing to undo.",
  UNDO_SIGNED_EXITED: 'This partner has exited. You can correct the exit, but not undo the signing.',
  CORRECT_EXIT_NOT_EXITED: "This partner hasn't exited, so there is no exit to correct.",
  REOPEN_BEFORE_STEP: 'Reopen this partner before you move it.',
  SIGN_BEFORE_STAGE: 'Mark this partner signed before you move its stage.',
  INVALID_EMAIL: 'Enter a valid email address',
  INVALID_DATE: 'Use a valid date (YYYY-MM-DD)',
  INVALID_SCORE: 'Use 0, 1, 2, 3 or leave it empty',
  MAX_VALUE_POINTS: 'Pick up to 4 value points',
  NOT_NEGATIVE: 'Use 0 or more',
  REQUIRED: (label: string) => `${label} is required`,
  ALREADY_LINKED: 'This partner is already in this market.',
  ALREADY_QUALIFIED: 'This partner already has a qualification',
  /** A second section of one type on an account. `typeLabel` is the partner type's label, as PARTNER_TYPE_LABELS has it. */
  ALREADY_THIS_TYPE: (company: string, typeLabel: string) => `${company} is already ${typeWithArticle(typeLabel)}.`,
  TYPE_FIXED: 'The partner type can’t change. Add the right type, then delete the wrong one.',
  /** A text field of a deal over its limit. */
  DEAL_TOO_LONG: (max: number) => `Keep this to ${max} characters or fewer.`,
  /** A pasted deal row the app can't read. `allowed` lists the labels it does read. */
  DEAL_IMPORT_BAD_VALUE: (value: string) => `We couldn’t read “${value}” as a number. Use a number, like 12000.`,
  /** A pasted value such as "12.000": a dot before three digits may be a decimal mark or a thousands mark. */
  DEAL_IMPORT_UNCLEAR_VALUE: (value: string) =>
    `We couldn’t tell whether “${value}” means ${Number(value)} or ${Number(value.replace('.', ''))}. Write it without the dot.`,
  DEAL_IMPORT_BAD_STATUS: (value: string, allowed: string) => `“${value}” isn’t a status. Use one of: ${allowed}.`,
  DEAL_IMPORT_BAD_DATE: (value: string) => `We couldn’t read “${value}” as a date. Use the form 2026-12-31.`,
  DEAL_IMPORT_BAD_BROUGHT_BY: (value: string, allowed: string) => `“${value}” isn’t a choice for who brought the deal. Use one of: ${allowed}.`,
  DEAL_IMPORT_NEEDS_DATE: 'A won or lost deal needs a date in Closed on, like 2026-10-31.',
  DEAL_IMPORT_TOO_MANY: (max: number) => `That is more than ${max} deals. Paste fewer and try again.`,
  /** A field the CRM holds, on a deal that comes from it. */
  CRM_HELD: (crm: string) => `Change this in ${crm}.`,
  /** A deal from the CRM can't be removed here. */
  CRM_REMOVE_THERE: (crm: string) => `Remove it in ${crm}, or clear its partner there.`,
  /** A deal whose brought by is Not set yet is a problem until someone picks it in Desk. */
  CRM_PROBLEM_BROUGHT_BY: (deal: string) => `Who brought ${deal}? Set it on the deal.`,
  /** A connected CRM older than PartnerStandard Desk supports. `version` as the CRM gives it, without a leading v. */
  CRM_OLD_VERSION: (crm: string, version: string) => `This ${crm} is version ${version}. PartnerStandard Desk needs 2.50 or newer.`,
  /** The CRM refused the key (it was revoked, mistyped, or may not do what is needed). */
  CRM_KEY_REFUSED: (crm: string) => `${crm} didn’t accept the key. Paste a new one on Integrations, under ${crm}.`,
  /** The CRM didn't answer, or answered in a way PartnerStandard Desk can't read. */
  CRM_UNREACHABLE: (crm: string) => `PartnerStandard Desk couldn’t reach ${crm} at this address.`,
  /** Hosted: a CRM address that isn't public https (a private network, plain http, another scheme). */
  CRM_ADDRESS: 'PartnerStandard Desk can only connect to a public https address.',
  /** Who wrote what a read of the CRM brought into the Deals file (its Updated by). */
  CRM_STAMP: (crm: string) => `From ${crm}`,
  /** While a CRM is connected, Add deal and Paste a table are off: a new deal starts in the CRM. */
  CRM_ADD_THERE: (crm: string) => `New deals start in ${crm}: add the deal there and pick the partner.`,
  /** The stage match is saved only when every stage of the CRM has a stage here. */
  CRM_STAGES_MISSING: 'Every stage needs a match.',
  /** The CRM's side panel on Integrations (design-crm-connection, "Connecting"). */
  CRM_INTRO: 'Connect your CRM, and the deals that name a partner there fill the Deals list by themselves. PartnerStandard Desk works without one.',
  /** HubSpot's own texts (design-hubspot-connection). */
  HUBSPOT_KEY_LABEL: 'Service Key',
  HUBSPOT_KEY_HINT: 'Make one in HubSpot under Development, Keys, Service Keys: Create service key, named PartnerStandard Desk. Tick read and write for deals, companies and deal properties, and read for owners.',
  HUBSPOT_RIGHT_MISSING: (right: string) => `This key lacks the right ${right}. Add it to the key in HubSpot, then connect again.`,
  HUBSPOT_PREVIEW_FIELD: (label: string) => `The field ${label} on deals, a dropdown of your partners, described as: Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.`,
  HUBSPOT_FIELD_THEIRS: 'HubSpot has a dropdown named Partner already.',
  HUBSPOT_FIELD_USE: 'Use this field',
  HUBSPOT_FIELD_MAKE: 'Make a new field',
  HUBSPOT_FIELD_OTHER_KIND: 'HubSpot has a field named Partner that isn’t a dropdown. Name the new field.',
  HUBSPOT_FIELD_NAME: 'Name of the new field',
  HUBSPOT_FIELD_NAME_TAKEN: (label: string) => `HubSpot has a field named ${label} already. Pick another name.`,
  HUBSPOT_PIPELINES_TITLE: 'Pipelines',
  HUBSPOT_PIPELINES_INTRO: 'Tick the pipelines that hold partner deals, and pick the one new deals from PartnerStandard Desk go to.',
  HUBSPOT_PIPELINE_FOR_NEW: 'New deals go here',
  HUBSPOT_PIPELINES_NONE: 'Tick at least one pipeline, and pick one for new deals.',
  HUBSPOT_PARTNERS_OURS: (label: string) => `Your partners are the choices of the field ${label} in HubSpot. PartnerStandard Desk keeps them up to date.`,
  HUBSPOT_PARTNERS_INTRO: 'PartnerStandard Desk proposes the choice with the partner’s name. A partner without a choice gets a new one.',
  HUBSPOT_PARTNERS_SHARED: 'Deals in HubSpot with a matched choice come in at the first read, shared with that partner.',
  HUBSPOT_NEW_CHOICE: 'New choice',
  /** HubSpot refuses two choices with one label (the live check). */
  HUBSPOT_CHOICE_TAKEN: (name: string) => `HubSpot has the choice ${name} already. Pick it for this partner.`,
  /** `label`: the field to be made, as named (HUBSPOT_FIELD_LABEL unless the admin typed another). */
  HUBSPOT_NO_PARTNERS: (label: string) => `Add a partner first: the field ${label} lists your partners, and HubSpot needs at least one.`,
  HUBSPOT_CURRENCY_MISSING: (code: string) => `HubSpot doesn’t have the currency ${code}. Add it in HubSpot under Settings, Account Defaults, Currencies, then try again.`,
  /**
   * HubSpot's words for CRM_OTHER_ADDRESS and CRM_UNREACHABLE: no address is typed for it (Ruling 25). `home`: where the
   * account opens. No "another" (Ruling 26): it also answers a Twenty key while HubSpot's deals are on the list.
   */
  HUBSPOT_OTHER_ACCOUNT: (home: string) => `PartnerStandard Desk has deals from the HubSpot account at ${home}. Paste a Service Key of that account.`,
  HUBSPOT_UNREACHABLE: 'PartnerStandard Desk couldn’t reach HubSpot. Try again in a few minutes.',
  /** HubSpot's words for CRM_OFF: a Service Key of the same account, no address (fix wave F6). */
  HUBSPOT_OFF: 'HubSpot is disconnected. Paste a Service Key to connect it again: with a key of the same HubSpot account the matches stay, and PartnerStandard Desk reads every partner deal again.',
  /** The label of the field Desk makes in HubSpot, unless the admin types another (owner, point 4). */
  HUBSPOT_FIELD_LABEL: 'Partner',
  /**
   * A HubSpot deal at a stage the Deals file has no name for: in a pipeline that isn't ticked, or at a stage added since
   * the match [builder's call: in place of CRM_PROBLEM_STAGE, which would show HubSpot's own id for the stage].
   */
  HUBSPOT_PROBLEM_STAGE: (deal: string) => `${deal} is in a pipeline that isn’t ticked, or at a stage that has no match. It keeps its last stage here.`,
  CRM_ADDRESS_LABEL: 'Twenty address',
  CRM_ADDRESS_HINT: 'The address you open Twenty at, for example https://crm.example.com.',
  CRM_KEY_LABEL: 'API key',
  CRM_KEY_HINT: 'Make one in Twenty under Settings, APIs & Webhooks, and name it PartnerStandard Desk. It needs access to the data model, so PartnerStandard Desk can add the field Partner.',
  CRM_CONNECT: 'Connect',
  CRM_PREVIEW_TITLE: (crm: string) => `PartnerStandard Desk will add to ${crm}`,
  CRM_PREVIEW_FIELD: 'The field Partner on opportunities, described as: Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.',
  CRM_PREVIEW_LOST: 'Also add the stage Lost, so a lost deal can be closed in Twenty',
  CRM_SET_UP: (crm: string) => `Add to ${crm}`,
  /** The label of the field Desk adds in Twenty (design point 11). */
  TWENTY_FIELD_LABEL: 'Partner',
  /** `label`: the field Desk uses there by its name (Twenty: TWENTY_FIELD_LABEL; HubSpot: the one in use, else HUBSPOT_FIELD_LABEL). */
  CRM_FIELD_THERE: (crm: string, label: string) => `${crm} already has the field ${label}.`,
  CRM_FIELD_WRONG: 'Twenty has a field named Partner that isn’t a link to a company. Rename it in Twenty, then press Check again.',
  CRM_BY_HAND: 'This key may not change Twenty’s data model. Add the field by hand: in Twenty, open Settings, Data model, Opportunities, and add a Relation field named Partner that points to Companies. Then press Check again.',
  CRM_CHECK_AGAIN: 'Check again',
  CRM_STAGES_TITLE: 'Match the stages',
  CRM_STAGES_INTRO: (crm: string) => `For each stage in ${crm}, pick what it means for the work with the partner. For example: which of your stages means the first call with the partner has happened?`,
  CRM_STAGES_SAVE: 'Save the stages',
  CRM_PICK_ONE: 'Pick one',
  CRM_PARTNERS_TITLE: 'Match the partners',
  CRM_PARTNERS_INTRO: (crm: string) => `PartnerStandard Desk proposes the ${crm} company with the same website or name. A partner without a match can get one later.`,
  CRM_NO_MATCH: 'No match yet',
  /** A partner row's search for its company in the CRM by name, when its website and name differ there. */
  CRM_FIND: (crm: string) => `Find in ${crm}`,
  /** The search found nothing [builder's call: a line of its own, so a search never seems to do nothing]. */
  CRM_FIND_NONE: (crm: string) => `${crm} has no company by that name.`,
  CRM_PARTNERS_SAVE: 'Save the partners',
  CRM_PARTNERS_MORE: 'Look up more partners',
  CRM_TOO_SLOW: (crm: string) => `${crm} answered too slowly. Try again in a minute.`,
  CRM_CONNECTED: (crm: string) => `Connected to ${crm}. PartnerStandard Desk reads it every 15 minutes.`,
  /** Once, right after the match: what its first read brought. The second sentence only when a deal needs a person. */
  CRM_FIRST_READ: (crm: string, deals: number, problems: number) => {
    const came = deals === 0 ? `No deals came in from ${crm} yet.` : `${deals} ${deals === 1 ? 'deal' : 'deals'} came in from ${crm}.`;
    return problems === 0 ? came : `${came} ${problems} ${problems === 1 ? 'needs' : 'need'} you.`;
  },
  CRM_KEY_SHOWN: (last4: string) => `Key ending in ${last4}`,
  CRM_READ_NOW: 'Read now',
  CRM_READ_DONE: 'Read.',
  CRM_MATCH_AGAIN: 'Change the match',
  /** Disconnect (part 2, point 9): Desk stops reading, keeps the matches, and leaves everything in the CRM as it is. */
  CRM_DISCONNECT: 'Disconnect',
  CRM_DISCONNECT_TITLE: (crm: string) => `Disconnect ${crm}?`,
  /** `label`: the field Desk uses there, by its name, as CRM_FIELD_THERE has it. */
  CRM_DISCONNECT_TEXT: (crm: string, label: string) => `PartnerStandard Desk stops reading ${crm}. The deals stay on the list with their last values, and you change them here again. Everything in ${crm} stays as it is, the field ${label} too.`,
  CRM_DISCONNECTED: (crm: string) => `Disconnected from ${crm}.`,
  CRM_OFF: (crm: string) => `${crm} is disconnected. Paste a key to connect it again: at the same address the matches stay, and PartnerStandard Desk reads every partner deal again.`,
  /** Connecting at another address while the Deals file holds deals from the CRM at `address` (ruling F1): refused. */
  CRM_OTHER_ADDRESS: (crm: string, address: string) => `PartnerStandard Desk has deals from the ${crm} at ${address}. Connect that address again.`,
  CRM_CONNECT_AGAIN: 'Connect again',
  /** Integrations: on a CRM's panel while the other CRM is connected. `crm`: the connected CRM's name (`CRM_NAMES`). */
  INTEGRATION_ONE_CRM: (crm: string) => `PartnerStandard Desk connects one CRM at a time. ${crm} is connected now.`,
  /** Integrations: opens a tool's panel. */
  INTEGRATION_OPEN: (name: string) => `Open ${name}`,
  // The Integrations page (design issue 31, approved 2026-12-03).
  NAV_INTEGRATIONS: 'Integrations',
  INTEGRATIONS_TITLE: 'Integrations',
  INTEGRATIONS_SUBTITLE: 'Tools that work with PartnerStandard Desk',
  INTEGRATIONS_BUILT_IN: 'Built in',
  INTEGRATIONS_BUILT_IN_LINE: 'Always on. Nothing to set up.',
  INTEGRATIONS_ASSISTANTS: 'AI assistants',
  INTEGRATIONS_ASSISTANTS_LINE: 'Add Desk to your assistant, and it works in Desk for you.',
  INTEGRATIONS_IN_DESK: 'Connect in Desk',
  INTEGRATIONS_IN_DESK_LINE: 'Set these up here.',
  INTEGRATIONS_THROUGH: 'Through your AI assistant',
  INTEGRATIONS_THROUGH_LINE: 'Connect the tool to the same assistant as Desk, whichever you use. A Desk skill tells it what to do.',
  // Statuses and buttons
  INTEGRATION_ALWAYS_ON: 'Always on',
  INTEGRATION_CONNECTED: 'Connected',
  INTEGRATION_NOT_CONNECTED: 'Not connected',
  INTEGRATION_FINISH: 'Finish setting up',
  INTEGRATION_NEW_KEY: 'Needs a new key',
  INTEGRATION_TURNED_OFF: 'Turned off',
  INTEGRATION_NOT_SET_UP: 'Not set up',
  INTEGRATION_UNAVAILABLE: 'Can’t be read now',
  INTEGRATION_API_COUNT: (keys: number, webhooks: number) => [keys && `${keys} ${keys === 1 ? 'key' : 'keys'}`, webhooks && `${webhooks} ${webhooks === 1 ? 'webhook' : 'webhooks'}`].filter(Boolean).join(', '),
  INTEGRATION_VIEW: 'View',
  INTEGRATION_CONNECT: 'Connect',
  INTEGRATION_MANAGE: 'Manage',
  INTEGRATION_SET_UP: 'Set up',
  /** A row's button, named with its tool for screen readers: "Connect Twenty". */
  INTEGRATION_ACTION_NAMED: (action: string, tool: string) => `${action} ${tool}`,
  // Built in
  INTEGRATION_GOOGLE_SIGN_IN: 'Google sign-in',
  INTEGRATION_GOOGLE_SIGN_IN_TEXT: 'One Google sign-in for all PartnerStandard tools.',
  INTEGRATION_GOOGLE_SIGN_IN_INTRO: 'All PartnerStandard tools share this sign-in. There is nothing to set up.',
  INTEGRATION_GOOGLE_DRIVE: 'Google Drive',
  INTEGRATION_GOOGLE_DRIVE_TEXT: 'Your partners, plans and cases are saved as files in your own Drive.',
  INTEGRATION_DATABASE: 'Your company’s database',
  INTEGRATION_DATABASE_TEXT: 'Your partners, plans and cases are saved in your company’s own database, on this server.',
  INTEGRATION_TEST_STORAGE: 'Test storage',
  // AI assistants
  INTEGRATION_ASSISTANT_TEXT: (assistant: string) => `Work in Desk from ${assistant}.`,
  INTEGRATION_ANOTHER_ASSISTANT: 'Another assistant',
  INTEGRATION_ANOTHER_ASSISTANT_TEXT: 'Any AI assistant that takes a connector by its address.',
  INTEGRATION_ASSISTANT_INTRO: (assistant: string) => `Add PartnerStandard Desk to ${assistant} as a connector. Then ask in your own words, and it works in Desk in your name.`,
  INTEGRATION_YOUR_ASSISTANT: 'your assistant',
  INTEGRATION_STEP_COPY: 'Copy the connector address above.',
  /** [builder's call] The menu words follow Anthropic's help page "Get started with custom connectors using remote MCP" (support.claude.com/en/articles/11175166), read 2026-12-03: Customize, Connectors, then + Add, Add custom connector. Costs if wrong: this one step, until the owner's live check. */
  INTEGRATION_STEP_ADD_CLAUDE: 'In Claude, open Customize, then Connectors, and add a custom connector with this address.',
  /** [builder's call] The menu words follow OpenAI's help page "Connecting custom MCP servers in ChatGPT" (help.openai.com/en/articles/12584461), read 2026-12-03: Plugins, the plus button, then Add custom MCP server (Business and Enterprise plans). Costs if wrong: this one step, until the owner's live check. */
  INTEGRATION_STEP_ADD_CHATGPT: 'In ChatGPT, open Plugins, then add a custom MCP server with this address.',
  /** [builder's call] The menu words follow Google's help page "Connect & manage custom apps for Gemini Apps" (support.google.com/gemini/answer/17209137), read 2026-12-03: gemini.google.com, Settings, Connected Apps, then Add a custom app under Custom apps. Desk registers the client itself, so no credentials. Costs if wrong: this one step's words. */
  INTEGRATION_STEP_ADD_GEMINI: 'In Gemini on the web, open Settings, then Connected Apps, and add a custom app with this address.',
  /** [builder's call] The menu words follow xAI's page "Connectors" (docs.grok.com/grok/connectors), read 2026-12-03: grok.com/connectors, New Connector, then Custom. Costs if wrong: this one step's words. */
  INTEGRATION_STEP_ADD_GROK: 'In Grok, open Connectors, click New Connector, then Custom, and paste this address.',
  /** [builder's call] The menu words follow xAI's page "Use the computer and apps" (docs.grok.com/grok-bot/computer-and-apps), read 2026-12-03: in the desktop app, Connect apps, Add a custom connector, Type Remote HTTPS, Server URL. Costs if wrong: this one step's words. */
  INTEGRATION_STEP_ADD_GROK_BOT: 'In the Grok Bot desktop app, open Connect apps, then Add a custom connector. Give it a name, pick Remote HTTPS, paste this address and click Add plugin.',
  /**
   * Who may add Desk, where the assistant's maker limits it (the same help pages, read 2026-12-03). [builder's call] One
   * line in the panel, under the steps, so nobody follows steps their plan doesn't offer. Costs if wrong: a line that ages
   * when a maker changes its plans.
   */
  INTEGRATION_WHO_CHATGPT: 'ChatGPT takes Desk on Business, Enterprise and Edu. On Business, only an admin or owner can add it. On Pro, it can only read Desk.',
  INTEGRATION_WHO_GEMINI: 'Gemini takes Desk only on a personal Google account, not a work or school one. You must be 18 or over and in the US, with Gemini History on, and use Gemini in English.',
  INTEGRATION_WHO_GROK: 'On Grok Business and Enterprise, an admin adds Desk for the team first.',
  INTEGRATION_STEP_ADD_OTHER: 'In your assistant, add a connector with this address. Some call it an MCP server.',
  INTEGRATION_STEP_ALLOW: 'A PartnerStandard Desk page opens. Pick what it may do, then click Allow.',
  INTEGRATION_SKILLS_CLAUDE: 'The Desk skills come with the connection. Claude loads them on its own.',
  INTEGRATION_SKILLS_OTHER: 'The Desk skills come with the connection. Your assistant may show them as prompts.',
  // Connect in Desk
  INTEGRATION_CRM_TEXT: 'Desk reads the deals you work on with partners.',
  INTEGRATION_API: 'Webhooks and API',
  INTEGRATION_API_TEXT: 'Send Desk’s events to n8n, Zapier or Make, or connect your own code.',
  // Through your AI assistant
  INTEGRATION_YOUR_ASSISTANT_PILL: 'Your assistant',
  INTEGRATION_STEP_DESK: 'Add Desk to your AI assistant.',
  INTEGRATION_STEP_DESK_HOW: 'See AI assistants on this page.',
  INTEGRATION_STEP_DESK_DONE: (assistant: string) => `Done: Desk is in ${assistant}.`,
  INTEGRATION_STEP_DESK_LOW: (level: string) => `This needs the level ${level}: remove Desk in your assistant, add it again and pick that level.`,
  INTEGRATION_STEP_TOOL_HINT: 'In its settings, under connectors.',
  INTEGRATION_THEN_ASK: 'Then ask your assistant',
  INTEGRATION_COPY_PROMPT: 'Copy prompt',
  INTEGRATION_SKILL: (title: string) => `Desk skill: ${title}`,
  CRM_LOADING: (crm: string) => `Looking at ${crm}…`,
  /** Deals page and a partner's Deals tab, while a CRM is connected. `time` in the owner's time zone. */
  CRM_LAST_READ: (crm: string, time: string) => `Stages and values come from ${crm}, last read ${time}.`,
  CRM_NOT_READ: (crm: string) => `Stages and values come from ${crm}. Not read yet.`,
  /** Connected but not matched yet: the Deals list works as without a CRM, and says where to finish. */
  CRM_FINISH: (crm: string) => `Finish connecting ${crm} on Integrations: match the stages and the partners.`,
  CRM_OPEN: (crm: string) => `Open in ${crm}`,
  CRM_NOT_IN: (crm: string) => `Not in ${crm} yet`,
  CRM_PROBLEMS_TITLE: (crm: string) => `Some deals from ${crm} need you`,
  CRM_PROBLEM_STAGE: (deal: string, stage: string) => `${deal} is at the stage ${stage}, which has no match. It keeps its last stage here.`,
  CRM_PROBLEM_CURRENCY: (crm: string, deal: string, code: string) => `${deal}: value in ${code} in ${crm}. It shows no value here and counts in no sum.`,
  /** The problem can't name the company; it also means the partner type of the match has ended. */
  CRM_PROBLEM_PARTNER: (crm: string, deal: string) => `${deal} names a partner in ${crm} that isn’t matched here, or whose partnership has ended.`,
  CRM_PROBLEM_TYPE: (deal: string, company: string) => `${deal}: ${company} is more than one partner type here. Which one is it?`,
  CRM_PROBLEM_TWO: (crm: string, deal: string) => `${deal} names two partners in ${crm}. It shows for neither until one is left.`,
  CRM_PROBLEM_SAME: (deal: string, other: string) => `${deal} may be the same deal as ${other}.`,
  /** The CRM cleared or changed the partner of a deal that partner's registration still protects. `until`: its last day. */
  CRM_PROBLEM_PROTECTED: (crm: string, partner: string, deal: string, until: string) =>
    `${crm} no longer names ${partner} on ${deal}; their registration protects it until ${until}.`,
  /** A deal won in the CRM with no close date there, or a later one than today: it counts in none of the CRM's numbers. */
  CRM_PROBLEM_CLOSE_DATE: (crm: string, deal: string) => `Set the close date of ${deal} in ${crm}.`,
  CRM_MATCH_STAGES: 'Match the stages',
  CRM_MATCH_PARTNERS: 'Match the partners',
  /** The CRM refused a new company: a company in its trash has that website. */
  CRM_IN_TRASH: (crm: string, domain: string) =>
    `${crm} has a company with the website ${domain} in its trash. Restore it there or delete it for good, then try again.`,
  /** A deal Desk would create in the CRM is at a Desk stage no CRM stage is matched to. `stage`: the Desk stage's label. */
  CRM_NO_STAGE_FOR: (crm: string, stage: string) => `No stage in ${crm} is matched to ${stage}. Change the match on Integrations.`,
  /** A CRM deal that names another partner can't be linked to this one. */
  CRM_LINK_OTHER: (crm: string, partner: string) => `This deal names ${partner} as partner in ${crm}.`,
  /** The owner's Deals page while connected: the open deals Desk had before, each linked or created there once (part 2). */
  EARLIER_TITLE: (crm: string) => `Deals not in ${crm} yet`,
  EARLIER_INTRO: (crm: string) =>
    `These open deals were here before ${crm} was connected. Link each to its deal in ${crm}, or create it there. A deal you leave stays in PartnerStandard Desk only.`,
  EARLIER_NO_MATCH: (crm: string) => `No open deal at this customer in ${crm}.`,
  EARLIER_LINK: 'Link',
  EARLIER_CREATE: (crm: string) => `Create in ${crm}`,
  /** Asks the CRM what it has at the customers, only when pressed: each lookup spends Twenty's requests a minute. */
  EARLIER_LOOK_UP: (crm: string) => `Look up in ${crm}`,
  /** The deals are looked up 10 at a time. */
  EARLIER_MORE: 'Look up more deals',
  /** A deal stays with the partner it was added to. */
  DEAL_PARTNER_FIXED: 'A deal can’t move to another partner. Add it to the right partner, then remove this one.',
  /** A change of a deal's stage to something that is not one of the four stages, empty included: a stage is moved, never emptied. */
  DEAL_STAGE_PICK: 'Pick a stage: Registered, First call, Demo or Negotiation.',
  /** A lead set for a deal that is won or lost: a lead holds for an open deal's stage only. */
  DEAL_LEAD_CLOSED: 'A won or lost deal has no lead.',
  /** A partner registers a deal: the customer's website is needed to tell customers apart. */
  REGISTRATION_WEBSITE: 'Enter the customer’s website, like northwind.example.',
  /** The same person registers the same customer again while the first waits. `date` is the first one's day. */
  REGISTER_TWICE: (date: string) => `You registered this customer on ${date} already.`,
  /** The same again while the first was accepted and its deal is still open. `date` is the first one's day. */
  REGISTER_TWICE_OPEN: (date: string) => `You registered this customer on ${date} already, and that deal is still open.`,
  /** Accepting or declining a registration that was answered already. */
  REGISTRATION_ANSWERED: 'This registration was answered already. The list now shows the answer.',
  /** Accepting a registration onto a deal on the list: the deal is under another partner type than the registration. */
  REGISTRATION_ONTO_OTHER_TYPE: 'This deal is on your list under another partner type.',
  /** ... onto a deal that is won or lost. */
  REGISTRATION_ONTO_CLOSED: 'This deal is won or lost already.',
  REGISTRATION_REASON: 'Pick a reason.',
  /** A person at a partner registers a deal for a partner type that isn't signed yet. */
  REGISTER_NOT_SIGNED: 'This partnership isn’t signed yet. You can register deals once it is.',
  /** ... for a partner type that was closed or has exited. */
  REGISTER_ENDED: 'This partnership has ended. No new deals can be registered.',
  /** Too many registrations from one link or one place in an hour. */
  REGISTER_LIMITED: 'Too many registrations at once. Try again in an hour.',
  /** The company's Deals file can't be used right now (none, or its Google access is broken). */
  REGISTER_UNAVAILABLE: 'Registering doesn’t work right now. Try again later, or tell your contact.',
  /** The page of a person at a partner: "Register a deal" (the company's name, else the owner's) and the company's rules. */
  REGISTER_TITLE: (company: string) => `Register a deal with ${company}`,
  REGISTER_SIGNED_IN_AS: (name: string, partner: string) => `Signed in as ${name}, ${partner}.`,
  REGISTER_RULE_PROTECT: (days: number) => `A deal you register is protected for ${days === 1 ? '1 day' : `${days} days`} from the day you register it.`,
  /** Not shown when Company facts gives 0 days to extend. */
  REGISTER_RULE_EXTEND: (days: number) => `While you work on it, it can be extended once, by ${days === 1 ? '1 day' : `${days} days`}.`,
  REGISTER_RULE_ANSWER: (hours: number) => `You get an answer within ${hours === 1 ? '1 hour' : `${hours} hours`}.`,
  REGISTER_RULE_REASONS: 'A registration is turned down only when the customer is already known, required details are missing, or another partner is further along with this customer.',
  REGISTER_FIELD_PARTNERSHIP: 'Partnership',
  REGISTER_FIELD_WORK: 'What you have done so far',
  REGISTER_DEAL_HINT: 'A short name, like the product or the project.',
  REGISTER_WORK_HINT: 'One or two lines: who you spoke to and what happens next.',
  REGISTER_SUBMIT: 'Register',
  REGISTER_DONE: (hours: number) => `Registered. You get an answer within ${hours === 1 ? '1 hour' : `${hours} hours`}.`,
  MY_REGISTRATIONS: 'Your registrations',
  MY_REGISTRATIONS_EMPTY: 'No registrations yet.',
  REGISTERED_ON: (date: string) => `Registered ${date}`,
  /** On the person's page, a registration still waiting: when they get an answer, with the zone it is told in. */
  MY_REGISTRATION_ANSWER_BY: (when: string) => `You get an answer by ${when}.`,
  /** ... once that time has passed. */
  MY_REGISTRATION_ANSWER_LATE: (when: string) => `An answer was due ${when}.`,
  /** "Accepted · Demo": an accepted registration whose deal is open, with the deal's stage. [builder's call] (plan decision 10) */
  MY_REGISTRATION_ACCEPTED_AT: (stage: string) => `${REGISTRATION_STATE_LABELS.accepted} · ${stage}`,
  /** Where "Protected until" stood, once the deal is won or lost. [builder's call] (plan decision 10) */
  MY_REGISTRATION_WON_ON: (day: string) => `Won on ${day}`,
  MY_REGISTRATION_LOST_ON: (day: string) => `Lost on ${day}`,
  /** A person at a partner takes back a registration that still waits (owner, 2026-11-29). */
  MY_REGISTRATION_WITHDRAW: 'Withdraw',
  MY_REGISTRATION_WITHDRAW_ASK: 'Withdraw this registration? It won’t get an answer.',
  MY_REGISTRATION_WITHDRAW_KEEP: 'Keep it',
  MY_REGISTRATION_WITHDRAWN: 'Registration withdrawn.',
  /** [builder's call] ... a file the withdrawal needs can't be used now. */
  MY_REGISTRATION_WITHDRAW_UNAVAILABLE: 'Withdrawing doesn’t work right now. Try again later, or tell your contact.',
  PROTECTED_UNTIL: (date: string, extended: boolean) => `Protected until ${date}${extended ? ', extended once' : ''}`,
  PROTECTION_ENDED: (date: string, extended: boolean) => `Protection ended on ${date}${extended ? ', extended once' : ''}`,
  /** A person at a partner whose link has no tick left. */
  PARTNER_NOTHING_SHARED: 'Nothing is shared with you right now.',
  REGISTRATION_EXTENDED_ONCE: 'The protection was extended once already.',
  REGISTRATION_NOT_ACCEPTED: 'Only an accepted registration is protected.',
  REGISTRATION_EXTEND_CLOSED: 'Only an open deal can be extended.',
  /** The deal row's button: protection grows once by the days of Company facts. */
  REGISTRATION_EXTEND: (days: number) => `Extend by ${days === 1 ? '1 day' : `${days} days`}`,
  /** The toast after Extend: the new last day of protection. */
  REGISTRATION_EXTENDED: (date: string) => `Protection extended to ${date}.`,
  MARKET_TYPE_FIXED: 'A market’s partner type can’t change. Make a new market with the right type, then archive this one.',
  COMPANY_FIXED: 'A partner type stays with its company. Add it to the other company, then delete it here.',
  PARTNER_HAS_TYPES: 'This partner still has partner types. Delete those first.',
  PARTNER_HAS_CONTACTS: 'This partner still has contacts. Delete those first.',
  /** A partner type row the app can't read still names the company being removed. `tab` is the sheet's tab name. */
  ROW_STILL_NAMES_PARTNER: (tab: string, row: number) =>
    `Row ${row} on the "${tab}" tab still names this partner, but it can’t be read. Fix or delete that row in the sheet, then try again.`,
  USE_OWN_CHANGES: 'Change the stage, closing, signing and exit with their own actions.',
  NEEDS_OWN_ID: 'Each new row in an import needs its own id.',
  /** A single add whose id is already in the file (an undo that brings back a row that is there again). */
  ID_TAKEN: 'This is already in your Partners file. Reload the page to see it.',
  NO_TABLE: "We couldn't find the columns. Ask the AI to return the table in the format from the prompt.",
  TOO_LONG_FOR_CELL: 'Too long for a sheet cell',
  MARKET_HYPOTHESIS: 'market hypothesis',
  HOW_BUYS_CUSTOMER_FIRST: 'Partners commit only once an end customer is attached',
  HOW_BUYS_CAPABILITY_FIRST: 'Partners build capability first and find customers second',
  FIX_FIELDS: 'Please fix the highlighted fields',
  GONE: 'This item no longer exists',
  CONFLICT: 'Updated elsewhere since you opened it',
  FILE_GONE: "We can't reach this file. It may have been deleted, or access to it was removed.",
  AUTH_MESSAGE: 'Google needs your permission again. Reconnect Google to keep working.',
  QUOTA_MESSAGE: 'Your Google Drive is full. Free up some space, then try again.',
  UNAVAILABLE_MESSAGE: 'Google Sheets isn’t responding right now. Try again in a moment.',
  BUSY_MESSAGE: 'Another change to this file is still saving. Try again in a moment.',
  /** Self-hosted only (plan 13): the company's database didn't answer. */
  DB_UNAVAILABLE_MESSAGE: 'The database isn’t answering right now. Try again in a moment.',
  /** Self-hosted only (plan 13): a file in the database can't be read (a disk or backup problem). It is never written over. */
  DB_FILE_DAMAGED: 'This file can’t be read. An admin can restore it from a backup.',
  SHEET_CHANGED_MESSAGE: 'Someone was editing this file while you saved',
  /** A program or Company facts file is saved whole: a batch of more than one save is refused. */
  ONE_SAVE_AT_A_TIME: 'Save one change at a time.',
  /** A save sent to a file that holds another program (or other facts). */
  OTHER_FILE: 'This file holds something else. Reload the page.',
  FORBIDDEN: "You don't have access to this.",
  NOT_FOUND_FILE: "We can't find this file. It may have been moved to the trash.",
  /** A program set on a partner type or a market that isn't one of the person's programs (Program Designer's words). */
  PROGRAM_NOT_FOUND: 'We can’t find that program. It may have been deleted.',
  /** A partner type joins, and a market feeds, only a program of its own partner type. */
  PROGRAM_OTHER_TYPE: 'This program is for another partner type.',
  /** Add a program from a market of another partner type. */
  MARKET_OTHER_TYPE: 'This market is for another partner type.',
  PROGRAM_COPY_OTHER_TYPE: 'A copy keeps the partner type. Copy a program of this type.',
  /** Add a program with a type that isn't on the list (Program Designer's words). */
  PROGRAM_PICK_TYPE: 'Pick a partner type from the list.',
  /** A program's partner type is fixed (owner, 2026-10-29). */
  PROGRAM_TYPE_FIXED: 'A program’s partner type can’t change. Add a new program with the right type.',
  /** A save refused because the Partner type in the program's sheet was typed over by hand: what it says, and what it was. */
  PROGRAM_TYPE_CHANGED_IN_SHEET: (typed: string, fixed: string) =>
    `Someone changed the Partner type in this program’s sheet to ${typed}. A program’s partner type can’t change. `
    + `Set it back to ${fixed} on the Program tab of the sheet, then reload this page.`,
  /** A partner type moved to Preferred in a program that has it turned off. `prefName` is the program's name for it. */
  PREFERRED_OFF: (prefName: string) => `This program has no ${prefName} level.`,
  /** Turning Preferred off while partners sit at it. The names are the program's own for its two levels. */
  PREFERRED_IN_USE: (count: number, prefName: string, regName: string) =>
    `${count === 1 ? '1 partner is' : `${count} partners are`} at ${prefName}. Move ${count === 1 ? 'it' : 'them'} to ${regName} first.`,
  /** Deleting a program that partners or markets still point to. */
  PROGRAM_IN_USE: (partners: number, markets: number) => {
    const counted = [
      ...(partners > 0 ? [`${partners} ${partners === 1 ? 'partner' : 'partners'}`] : []),
      ...(markets > 0 ? [`${markets} ${markets === 1 ? 'market' : 'markets'}`] : []),
    ];
    return `This program still has ${counted.join(' and ')}. Move its partners and markets to another program first.`;
  },
  /** A business case's partner type was taken out of Partners (by hand, or the row is gone): the case page's header too. */
  CASE_TYPE_GONE: 'This partner type is no longer in Partners.',
  /**
   * A case address whose case isn't in the directory (owner, 2026-10-30): its partner type was removed and its file
   * kept in Drive, or it was deleted, or it never was. A listed case whose file is gone shows the store's FILE_GONE text instead.
   */
  CASE_NOT_LISTED: 'This case is no longer in PartnerStandard Desk. If its file was kept, it is still in your Google Drive.',
  /** Sharing a case whose file has rows that can't be read: its link would only say it can't be shown. */
  CASE_SHARE_ROWS_UNREADABLE: 'Some rows in this case’s file can’t be read, so the link couldn’t show the case. Fix them in the file, then share again.',
  /** A new or recalculated case whose partner type is in no program, while its type has programs: the person picks one. */
  CASE_PICK_PROGRAM: 'Pick the program this case is for.',
  /** Deleting a partner type that has business cases any other way than Remove, which asks what happens to them. */
  CASES_USE_REMOVE: 'This partner type has business cases. Use Remove on its tab, which asks what happens to them.',
  /** Removing a partner type, or starting a new Partners file, while business cases would be left behind (spec 5.5). */
  CASES_CHOOSE: (count: number) => (count === 1
    ? 'There is 1 business case for this. Choose: move it to the trash, or keep its file.'
    : `There are ${count} business cases for this. Choose: move them to the trash, or keep their files.`),
  /**
   * Removing a partner type, or starting a new Partners file, while business cases or MAPs would be left behind (spec
   * 5.5, 5.6). With cases only, the words of CASES_CHOOSE.
   */
  ITEMS_CHOOSE: (cases: number, maps: number) => {
    if (maps === 0) return COPY.CASES_CHOOSE(cases);
    const mapsText = maps === 1 ? 'a MAP' : `${maps} MAPs`;
    if (cases === 0) {
      return maps === 1
        ? 'There is a MAP for this. Choose: move its file to the trash, or keep it. Either way its links stop working.'
        : `There are ${maps} MAPs for this. Choose: move their files to the trash, or keep them. Either way their links stop working.`;
    }
    const casesText = cases === 1 ? '1 business case' : `${cases} business cases`;
    return `There are ${casesText} and ${mapsText} for this. Choose: move their files to the trash, or keep them. Either way their links stop working.`;
  },
  /** Deleting a partner type that has a MAP any other way than Remove, which asks what happens to it. */
  MAP_USE_REMOVE: 'This partner type has a MAP. Use Remove on its tab, which asks what happens to it.',
  /** Starting a second MAP for one partner type (spec 5.1: one MAP per partner type). */
  MAP_ALREADY: 'This partner type has a MAP already.',
  /** A MAP whose partner type is no longer in Partners (taken out by hand). */
  MAP_TYPE_GONE: 'This partner type is no longer in Partners.',
  /** A MAP address whose MAP isn't in the directory, or isn't this person's: deleted, removed with its partner type, or never there. */
  MAP_NOT_LISTED: 'This MAP is no longer in PartnerStandard Desk. If its file was kept, it is still in your Google Drive.',
  /** The guided first MAP sent for a MAP that has objectives, activities or exit triggers already (spec 5.2). */
  MAP_FILLED_ALREADY: 'This MAP has been filled in already. Open it to make changes.',
  /** A person with a link, after the partner type's exit (spec 5.3): the MAP stays readable. */
  MAP_READ_ONLY_AFTER_EXIT: 'This partnership has ended. You can still read the plan, but not change it.',
  /** Sharing a MAP with a person who is no longer on its People tab. */
  MAP_PERSON_GONE: 'This person is no longer in the plan.',
  /** Sharing a MAP with a person without an email address. */
  MAP_PERSON_NO_EMAIL: 'Add an email address for this person first.',
  /** Giving a person a link with nothing ticked (partner access). */
  ACCESS_TICK_ONE: 'Tick at least one.',
  /** Giving a person at a partner a link when they have no email address. */
  ACCESS_NO_EMAIL: 'Add an email address first.',
  /** Changing the ticks of a person who has no link yet. */
  ACCESS_NO_LINK: 'This person has no link yet. Send or copy one first.',
  /** Access for a person, on the partner page (People). */
  ACCESS_BUTTON,
  ACCESS_FOR: (name: string) => `Access for ${name}`,
  ACCESS_TEXT: (name: string) => `One personal link for ${name}. You choose what it opens. Nothing is shared until you send or copy the link.`,
  ACCESS_REGISTER_HINT: 'Register a deal with you and see their own registrations.',
  ACCESS_SHARED_DEALS_HINT: 'See every deal you work on together with their company, and every registration from it.',
  ACCESS_CASE_HINT: 'See their side of each business case you shared with a link.',
  ACCESS_REVIEWS_HINT: 'See the summaries you sent of your reviews with them.',
  /** Under the ticks, once: what unticking and Turn off do not end. */
  ACCESS_LINKS_STAY: 'Unticking a box takes that part off their page at once. A link you sent for a business case or a review summary still opens for anyone who has it. Stop it where you shared it.',
  ACCESS_NO_LINK_YET: 'No link yet',
  ACCESS_SENT_ON: (date: string) => `Link made ${date}`,
  ACCESS_LAST_USED: (date: string) => `Last used ${date}`,
  ACCESS_EXPIRED: 'Not used for 90 days. Send a new link.',
  ACCESS_REPLACES: 'A new link replaces the one sent before. Browsers already signed in stay signed in.',
  ACCESS_NO_MAIL: 'Email isn’t set up, so links can’t be emailed. Copy the link and send it yourself.',
  ACCESS_COPIED: 'Link copied.',
  ACCESS_TURN_OFF: 'Turn off',
  ACCESS_TURN_OFF_TITLE: (name: string) => `Turn off access for ${name}?`,
  /** What Turn off ends (the person's page, their partner-side plan links) and what it leaves open (links not tied to a person). */
  ACCESS_TURN_OFF_TEXT: (name: string) =>
    `${name} can no longer open their page or their links to Mutual Action Plans, on any device. `
    + 'Links you sent for a business case or a review summary stay open. Stop those where you shared them.',
  ACCESS_TURNED_OFF: (plans: number) => (plans === 0 ? 'Access turned off.' : `Access turned off, and ${plans === 1 ? '1 plan link' : `${plans} plan links`} too.`),
  ACCESS_LOAD_FAILED: 'Access couldn’t be loaded. Reload the page to try again.',
  /** Asking for a new personal link at /p: the same words whether or not the address has a link. */
  PARTNER_RELINK_SENT: 'If that address can use this page, a new link is on its way. Check your inbox.',
  /** Asking for a new personal link where the app cannot send email. */
  PARTNER_RELINK_NO_MAIL: 'Email isn’t set up here. Ask your contact for a new link.',
  /** Asking for a new personal link with something that is not an email address. */
  PARTNER_RELINK_BAD_EMAIL: 'Enter your work email address.',
  /** /p, signed out: the heading, the line under it, the field and the button that asks for a new link. */
  PARTNER_SIGN_IN_TITLE: 'Sign in with your link',
  PARTNER_SIGN_IN_TEXT: 'Enter your work email. If it can use this page, we send you a new link.',
  PARTNER_SIGN_IN_EMAIL: 'Work email',
  PARTNER_SIGN_IN_SEND: 'Send me a link',
  /** /p?link=invalid: a link that is unknown, turned off or not a link. Never says which. */
  PARTNER_LINK_INVALID: 'That link doesn’t work any more. Ask for a new one below.',
  /** /p?link=expired only: the route saw the link itself idle for 90 days. */
  PARTNER_LINK_EXPIRED: 'Your link wasn’t used for 90 days, so it stopped working. Ask for a new one below.',
  /** /p?signed=out, after Sign out. */
  PARTNER_SIGNED_OUT: 'You’re signed out.',
  /** A browser session that ended (its 30 days, or its link idle): says nothing of whether the link still works. */
  PARTNER_SESSION_ENDED: 'You were signed out. Open the link in your email again, or ask for a new one below.',
  /** A session whose personal link was turned off. */
  PARTNER_ACCESS_OFF: 'Your access was turned off. Ask your contact if you think this is a mistake.',
  /** The signed-in /p page's heading where it has no other (nothing shared, can't be shown), and the name of the one view's menu row. */
  PARTNER_PAGE_TITLE: 'Your page',
  /** The one view at /p: a file of the company's that can't be used right now (its Google access broken, or not readable). */
  PARTNER_VIEW_UNAVAILABLE: 'This can’t be shown right now. Try again later, or tell your contact.',
  /** The landing at /p for a person who may open two or more kinds: the heading over the menu's rows. */
  PARTNER_VIEW_TITLE: (company: string) => `What ${company} shares with you`,
  /** ... the line under each row of the menu. Deals reads by the ticks: Register deals, See all shared deals, or both. */
  PARTNER_VIEW_LINES: {
    register: 'Register a deal and see the answers.',
    shared: 'Every deal you work on together.',
    both: 'Register a deal, and see every deal you work on together.',
    plan: 'The plan you work on together.',
    cases: 'The business cases shared with you.',
    reviews: 'The summaries of your reviews.',
  },
  /** An address under /p for a kind the person may not open: inside the frame, never another person's data. */
  PARTNER_VIEW_NOT_SHARED: 'This isn’t shared with you. Ask your contact if you think it should be.',
  /** All shared deals, as a person at the partner reads them (decision 11): the company's name, never "Us" or "The partner". */
  SHARED_DEALS_EMPTY: 'No deals yet.',
  SHARED_REGISTRATIONS_TITLE: (partner: string) => `Registrations from ${partner}`,
  SHARED_BROUGHT_BY: (name: string) => `Brought by ${name}`,
  /** ... a deal's owner on one side: "Owner at Contoso: Anna". */
  SHARED_OWNER_LINE: (company: string, name: string) => `Owner at ${company}: ${name}`,
  /** ... a deal's next step: "Next step: Demo on Friday". */
  SHARED_NEXT_STEP: (step: string) => `Next step: ${step}`,
  /**
   * ... the deal-flow agreement above the deals, our company named (operating models, decision 17), a lead in the
   * partner's words ("Contoso leads", "Litware Group leads"; Together as it is), and an open deal's stage with its lead.
   */
  PARTNER_DEAL_FLOW_TITLE: (company: string) => `How we work deals with ${company}`,
  DEAL_LEAD_BY: (company: string) => `${company} leads`,
  SHARED_STAGE_LEAD: (stage: string, lead: string) => `${stage} · ${lead}`,
  /** ... the day a won or lost deal closed: "Closed on 10 Nov 2026". */
  SHARED_CLOSED_ON: (day: string) => `Closed on ${day}`,
  /** A registration whose registering person isn't one of the reader's company any more. */
  SHARED_REGISTERED_ON: (date: string) => `Registered on ${date}`,
  /**
   * ... the deal's owner at the partner changes its next step (joint pipeline, decision 12): the button beside it, and the
   * line for a deal with none yet [builder's call].
   */
  PARTNER_NEXT_STEP_CHANGE: 'Change',
  PARTNER_NEXT_STEP_NONE: 'No next step yet.',
  /** ... the text was changed since the page read it (by the company, or a colleague named owner meanwhile). */
  PARTNER_NEXT_STEP_CHANGED: 'Someone changed this next step meanwhile. The page now shows it as it is.',
  /** ... the person is no longer the deal's owner at the partner. */
  PARTNER_NEXT_STEP_NOT_YOURS: 'You can’t change this next step any more. Ask your contact if you think you should.',
  /** ... the deal was won or lost. */
  PARTNER_NEXT_STEP_CLOSED: 'This deal is closed, so its next step can’t change.',
  /** ... the partner type isn't signed, or has ended. */
  PARTNER_NEXT_STEP_NOT_RUNNING: 'You can change next steps here while your partnership runs.',
  /** ... the deal was removed, or isn't the person's company's. */
  PARTNER_DEAL_GONE: 'This deal is no longer shared with you.',
  /** ... too many changes from one link or one place in an hour. */
  PARTNER_NEXT_STEP_LIMITED: 'Too many changes at once. Try again in an hour.',
  /** ... a file the save needs can't be used now (as `REGISTER_UNAVAILABLE` says it for registering). */
  PARTNER_NEXT_STEP_UNAVAILABLE: 'Saving doesn’t work right now. Try again later, or tell your contact.',
  /** ... a business case whose link was stopped, or that isn't the person's company's. */
  PARTNER_CASE_GONE: 'This business case is no longer shared with you.',
  /** ... a review summary whose link was turned off, or that isn't the person's company's. */
  PARTNER_SUMMARY_GONE: 'This summary is no longer shared with you.',
  /** ... the plan in the view, when its plan link was revoked, the person is out of its People, or it isn't their company's. */
  PARTNER_PLAN_GONE: 'This plan is no longer shared with you.',
  /** ... the heading over the list of plans, for a person in two partner types' plans: one row per partner type. */
  PARTNER_PLANS_TITLE: 'Mutual Action Plans',
  /** ... the way back from one plan to that list, for a person in two or more plans. */
  PARTNER_BACK_PLANS: 'All Mutual Action Plans',
  /** ... Business case: the heading over the cases shared with the person's company, and what it says when there is none. */
  PARTNER_CASES_TITLE: 'Business cases shared with you',
  PARTNER_CASES_EMPTY: 'No business case is shared with you yet.',
  /** ... a row of that list: the partner type and the day its link was made, never the case's title. */
  PARTNER_CASE_ROW: (type: string, date: string) => `${type}, shared ${date}`,
  /** ... the way back from one case to the list. */
  PARTNER_BACK_CASES: 'All business cases',
  /** ... Reviews: the heading over the summaries sent to the person's company, and what it says when there is none. */
  PARTNER_REVIEWS_TITLE: 'Review summaries',
  PARTNER_REVIEWS_EMPTY: 'No review summary is shared with you yet.',
  /** ... a row of that list: when the review was held, and below it when its summary was sent. */
  PARTNER_REVIEW_ROW: (date: string) => `Review held on ${date}`,
  PARTNER_REVIEW_SENT: (date: string) => `Summary sent ${date}`,
  /** ... the way back from one summary to the list. */
  PARTNER_BACK_REVIEWS: 'All review summaries',
  /**
   * ... below a held review's summary, for a person with See all shared deals (the joint pipeline, part 2, decision 9):
   * the review's deal lines as it kept them. [builder's call] The heading and its line. Costs if wrong: two strings.
   */
  PARTNER_REVIEW_DEALS_TITLE: 'Deals at this review',
  PARTNER_REVIEW_DEALS_TEXT: 'The deals you work on together, as they stood when the review was closed.',
  /** Moving the MAP's open dates before the partner type is signed (spec 5.3). */
  MAP_DATES_NOT_SIGNED: 'Record the signed agreement first. The open dates move by the days between the planned start and the signing.',
  /** Moving the MAP's open dates a second time for the same signing. */
  MAP_DATES_MOVED_ALREADY: 'The open dates were already moved for this signing.',
  /** Who changed a row by a magic link: "Lena Ortiz (by link)" [builder's call]; "Someone" when the name isn't known. */
  LINK_ACTOR: (name: string) => `${name.trim() || 'Someone'} (by link)`,
  /** Who changed a row by accepting an agent's proposal: "Ruth, proposed by Desk Agent" (agent proposals spec 10.3) [builder's call]. */
  ACTOR_PROPOSED_BY: (person: string, agent: string) => `${person}, proposed by ${agent}`,
  /** What an agent is called when its client gave no name. */
  AGENT_FALLBACK_NAME: 'Agent',
  /** Who an agent's work is credited to, wherever a person reads it: the agent's own name stays only on Integrations (owner, 2026-11-14). */
  DESK_AGENT: 'Desk Agent',
  /** An agent or a script asked for a tool (or an API route's tool) that doesn't exist. */
  AGENT_NO_TOOL: 'No tool has this name.',
  /** A field an agent sent that the tool doesn't take, in the answer's field errors. */
  AGENT_UNKNOWN_FIELD: 'This tool does not take this field.',
  /** A change tool's change met newer data (its expectedUpdatedAt is old, or the file changed by hand). Nothing was written. */
  AGENT_CONFLICT: 'This changed since you read it. Read it again, then send your change.',
  /** A change tool that makes several changes stopped at one: the ones before it are saved. */
  AGENT_SAVED_PART: (saved: number, total: number, message: string) => `Saved ${saved} of ${total} changes, then this one failed: ${message}`,
  /** A step of a change tool failed on our side (a database or Google failure), after earlier steps were saved. */
  AGENT_STEP_FAILED: 'PartnerStandard Desk couldn’t save it just now. Read it again before you send the rest.',
  /** A change tool was sent nothing to change. */
  AGENT_NOTHING_TO_CHANGE: 'Send at least one field to change.',
  /**
   * set_deal_flow before the company's first deal (operating models, decision 14): there is no Deals file yet, and only
   * a person's first deal makes it. Its own words, not the file-in-the-trash ones (final review B1).
   */
  AGENT_DEAL_FLOW_FIRST_DEAL: 'A person adds the first deal in PartnerStandard Desk before an agent can set the deal flow.',
  /** An agent's request or tool failed on our side (a database failure, a bug): no detail, ids go to the log. */
  AGENT_TRY_AGAIN: 'PartnerStandard Desk couldn’t do this just now. Try again in a minute.',
  /** A tool met the person's Google access gone (agents spec 5.6): only the person can connect it again. */
  AGENT_RECONNECT_GOOGLE: 'PartnerStandard Desk can’t reach this person’s Google Drive. Ask them to open PartnerStandard Desk and connect Google again.',
  /** The first line of a tool's answer, above its JSON: a tool that answers one record or a change. */
  AGENT_RESULT_DONE: 'Done. The result follows as JSON.',
  /** The first line of a tool's answer, above its JSON: one page of a list. */
  AGENT_RESULT_ITEMS: (count: number, more: boolean) =>
    `${count} ${count === 1 ? 'item' : 'items'} on this page.${more ? ' For the next page, send nextCursor as cursor.' : ''}`,
  /** The REST API (agents spec 6): a request with no key, or one PartnerStandard Desk doesn't know or that was turned off. */
  AGENT_UNAUTHORIZED: 'Send a PartnerStandard Desk API key that is still on, or connect your app to PartnerStandard Desk again.',
  /** The REST API: more than 60 requests in a minute with one key or app (agents spec 8). Retry-After says how long. */
  AGENT_RATE_LIMITED: 'Too many requests this minute. Wait the seconds in Retry-After, then try again.',
  /** The REST API: an address under /api/v1 that isn't one of its routes. */
  AGENT_NO_ROUTE: 'There is nothing at this address. The list of addresses is at /api/v1/openapi.json.',
  /** The REST API: a request body over 256 KB. */
  AGENT_TOO_LARGE: 'This request is too large. Send at most 256 KB.',
  /** The REST API: a body that isn't one JSON object. */
  AGENT_BAD_BODY: 'Send the body as one JSON object.',
  /** The REST API's description (`/api/v1/openapi.json`): its title, what it is, and how to sign a request. */
  AGENT_API_TITLE: 'PartnerStandard Desk API',
  AGENT_API_DESCRIPTION: 'Read and change your partner work in PartnerStandard Desk, under the same rules as the screens. '
    + 'Every request acts for the person who made the key, with their access. Refusals come as problem JSON with a code.',
  AGENT_API_KEY_HELP: 'An API key from Integrations, under Webhooks and API, sent as "Authorization: Bearer pd_…". An app you connected to PartnerStandard Desk sends its own.',
  /** The REST API's description: what each answer means, by HTTP status. */
  AGENT_API_RESPONSES: {
    200: 'The result.',
    400: 'The body is not one JSON object.',
    401: 'No API key, or one PartnerStandard Desk doesn’t know or that was turned off.',
    403: 'This key or app may only read.',
    404: 'Not found, or not yours.',
    409: 'It changed since you read it, or its sheet was changed by hand. Read it again.',
    413: 'The body is over 256 KB.',
    422: 'The input is not valid. fieldErrors names each field.',
    424: 'The person must open PartnerStandard Desk and connect Google again.',
    429: 'Too many requests this minute. Retry-After says when to try again.',
    503: 'PartnerStandard Desk or Google couldn’t do it just now. Try again in a minute.',
    507: 'The person’s Google Drive is full.',
  },
  /** The allow page (agents spec 4.3, 10): an AI assistant or another app asks to use PartnerStandard Desk as the person. */
  AGENT_ALLOW_PAGE_TITLE: 'Allow an app',
  AGENT_ALLOW_TITLE: (app: string) => `Allow ${app} to use PartnerStandard Desk?`,
  AGENT_ALLOW_TEXT: (person: string) => `It acts in your name, ${person}, with your access. You can turn it off in Integrations at any time.`,
  /** Where the app sends the person back after Allow: the host of its return address (any app can call itself "Claude"). */
  AGENT_ALLOW_RETURN: (host: string) => `After you allow it, you go back to ${host}.`,
  /** The same, when the app's return address is its own scheme on this device (`cursor:`), not a web address. */
  AGENT_ALLOW_RETURN_APP: (scheme: string) => `After you allow it, you go back to an app on this device (${scheme}).`,
  AGENT_ALLOW_LEVEL: 'What it can do',
  AGENT_LEVEL_READ: 'Read only',
  AGENT_LEVEL_READ_TEXT: 'It can see your partners, markets, programs, cases, MAPs, reviews, deals and deal registrations.',
  AGENT_LEVEL_CHANGE: 'Read and change',
  // [builder's call] "(a deal’s stage too)": a deal's stage is a fact an agent may set at this level, a partner's stage is a decision. Costs if wrong: one phrase, here and in the guide's table.
  AGENT_LEVEL_CHANGE_TEXT: 'It can also log calls, update MAP activities and deals (a deal’s stage too), and fill in reviews. It can never sign, close a partner, move a partner to another stage or send anything to a partner.',
  /** The third level (agent proposals spec 5.1, 10.4). No screen offers it before this plan's task 12. */
  AGENT_LEVEL_PROPOSE: 'Read, change and propose',
  AGENT_LEVEL_PROPOSE_TEXT: 'It can also propose 4C scores, moving a partner to another stage, closing a partner, signing, new partners, the status of a hypothesis or a market, and deals from another CRM. Each proposal waits for you in PartnerStandard Desk. Nothing changes until you accept it.',
  AGENT_ALLOW: 'Allow',
  /** The allow page's address is old, changed, or names an app that isn't registered. */
  AGENT_ALLOW_INVALID_TITLE: 'This request has run out',
  AGENT_ALLOW_INVALID: 'Go back to your app and connect PartnerStandard Desk again.',
  /** Allow or Cancel didn't go through. */
  AGENT_ALLOW_FAILED: 'PartnerStandard Desk couldn’t finish this. Go back to your app and connect again.',
  /** A webhook's address (Integrations and the API, agents spec 7.4): hosted, https only. */
  WEBHOOK_URL_HTTPS: 'Use an https address.',
  /** The address is, or leads to, a private or local network. */
  WEBHOOK_URL_PRIVATE: 'This address leads to a private network. Use a public https address.',
  /** The address's name finds no server. */
  WEBHOOK_URL_UNKNOWN: 'We couldn’t find this address. Check it and try again.',
  /** The address holds a user name or password (https://name:password@…), which nothing would send. */
  WEBHOOK_URL_CREDENTIALS: 'Leave the user name and password out of the address.',
  /** A person has as many webhooks as PartnerStandard Desk keeps for one person. */
  WEBHOOK_LIMIT: (max: number) => `You can have up to ${max} webhooks. Delete one first.`,
  /** The webhook is gone, or was never this person's. */
  WEBHOOK_GONE: 'This webhook no longer exists.',
  /**
   * The AI assistants, API keys and webhooks that act in the person's name (agents spec 4.5, 7.1, 10), on Integrations:
   * each assistant's side panel, and Webhooks and API's.
   */
  AGENTS_ADDRESS: 'Connector address',
  /** Self-hosted on plain http: the agents' sign-in is off (it needs https, or this machine). */
  AGENTS_CONNECT_NEEDS_HTTPS: 'AI assistants can connect once PartnerStandard Desk runs on an https address.',
  AGENTS_COPY_ADDRESS: 'Copy address',
  AGENTS_ALLOWED_ON: (date: string) => `Allowed ${date}`,
  AGENTS_CREATED_ON: (date: string) => `Created ${date}`,
  AGENTS_LAST_USED: (date: string) => `Last used ${date}`,
  AGENTS_NOT_USED: 'Not used yet',
  /** Integrations, an agent's or a key's row, when its proposals wait for the person. */
  SETTINGS_PROPOSALS_WAITING: (n: number) => `${n === 1 ? '1 proposal' : `${n} proposals`} waiting`,
  TURN_OFF: 'Turn off',
  TURN_ON: 'Turn on',
  TURN_OFF_NAMED: (name: string) => `Turn off ${name}`,
  TURN_ON_NAMED: (name: string) => `Turn on ${name}`,
  AGENTS_CONNECTED: 'Connected agents',
  AGENTS_NONE: 'No agents connected yet.',
  TURN_OFF_TITLE: (name: string) => `Turn off ${name}?`,
  AGENT_TURN_OFF_TEXT: 'It stops at once. To use it again, connect it again in the app. Your Google sign-in stays as it is.',
  API_KEYS: 'API keys',
  API_KEYS_HINT: 'For n8n, Zapier, Make or your own scripts. Each key acts in your name.',
  API_KEYS_NONE: 'No API keys yet.',
  API_KEY_CREATE: 'Create key',
  API_KEY_NAME: 'Name',
  API_KEY_NAME_HINT: (person: string) => `Only Integrations shows this name, so you can tell your keys apart. Its changes show as “Desk Agent for ${person}”.`,
  API_KEY_NAME_MISSING: 'Name the key.',
  API_KEY_NAME_LONG: (max: number) => `Use at most ${max} characters.`,
  API_KEY_MADE_TITLE: 'Your new API key',
  API_KEY_FIELD: (name: string) => `API key ${name}`,
  API_KEY_COPY: 'Copy key',
  API_KEY_ONCE: 'Copy this key now. It can’t be shown again.',
  API_KEY_TURN_OFF_TEXT: 'Anything that uses this key stops working at once. A key can’t be turned on again: create a new one instead.',
  WEBHOOKS: 'Webhooks',
  WEBHOOKS_HINT: 'PartnerStandard Desk sends the events you pick to your address, from the moment you add it. Each one holds ids only: read the details, and what was there before, through the API.',
  WEBHOOKS_NONE: 'No webhooks yet.',
  /** In place of the card's lists when they couldn't be read. */
  AGENTS_LOAD_FAILED: 'Your agents, API keys and webhooks couldn’t be loaded just now. Reload the page to try again.',
  WEBHOOK_ADD: 'Add webhook',
  WEBHOOK_URL_LABEL: 'Address',
  WEBHOOK_URL_HINT: 'A public https address, for example from n8n or Zapier.',
  WEBHOOK_EVENTS_LABEL: 'Events',
  WEBHOOK_EVENTS_MISSING: 'Pick at least one event.',
  /** What each event means, beside its name (which receivers use as is). */
  WEBHOOK_EVENT_TEXT: {
    'partner.stage_changed': 'A partner moves to another stage',
    'partner.signed': 'A partner is signed',
    'activity.overdue': 'A MAP activity is overdue',
    'health.changed': 'A MAP’s health changes',
    'review.due': 'A review is coming up',
    'proposal.created': 'An agent proposes a change',
    'proposal.answered': 'You answer an agent’s proposal',
  } as const,
  WEBHOOK_MADE_TITLE: 'Your new webhook',
  WEBHOOK_SECRET_LABEL: 'Signing secret',
  WEBHOOK_SECRET_COPY: 'Copy secret',
  WEBHOOK_SECRET_ONCE: 'Copy this signing secret now. It can’t be shown again. Your receiver uses it to check that a delivery came from PartnerStandard Desk.',
  WEBHOOK_STATUS_ACTIVE: 'On',
  WEBHOOK_STATUS_OFF: 'Turned off',
  WEBHOOK_STATUS_OFF_FAILING: 'Turned off after 3 days of failed deliveries',
  WEBHOOK_SEND_TEST: 'Send test',
  WEBHOOK_SEND_TEST_NAMED: (url: string) => `Send test to ${url}`,
  WEBHOOK_TEST_SENT: 'Test sent.',
  WEBHOOK_DELETE: 'Delete',
  WEBHOOK_DELETE_NAMED: (url: string) => `Delete ${url}`,
  WEBHOOK_DELETE_TITLE: 'Delete this webhook?',
  WEBHOOK_DELETE_TEXT: 'PartnerStandard Desk stops sending to this address, and the deliveries still waiting are dropped.',
  WEBHOOK_DELIVERIES: 'Last deliveries',
  WEBHOOK_DELIVERIES_NONE: 'Nothing sent yet.',
  WEBHOOK_DELIVERY_TIME: 'Time',
  WEBHOOK_DELIVERY_EVENT: 'Event',
  WEBHOOK_DELIVERY_ANSWER: 'Answer',
  WEBHOOK_ANSWER_WAITING: 'Waiting',
  WEBHOOK_ANSWER_NONE: 'No answer',
  /** "Send again" on a failed delivery in Last deliveries (question 28), and what it answers. */
  WEBHOOK_SEND_AGAIN: 'Send again',
  WEBHOOK_SEND_AGAIN_NAMED: (type: string, time: string) => `Send again: ${type} of ${time}`,
  WEBHOOK_SENT_AGAIN: 'Sent again.',
  WEBHOOK_SEND_AGAIN_BUSY: 'This delivery is being sent right now. Look again in a minute.',
  WEBHOOK_SEND_AGAIN_OFF: 'Turn this webhook on first.',
  WEBHOOK_SEND_AGAIN_NOT_FAILED: 'This delivery doesn’t need sending again.',
  WEBHOOK_DELIVERY_GONE: 'This delivery is no longer kept.',
  /** The row's note after Turn on: what waited while the webhook was off doesn't go out. */
  WEBHOOK_TURNED_ON: 'Turned on. What waited while it was off was dropped.',
  /** Asking for a new MAP link (the MAP app's words). The same answer whether or not the address has access. */
  MAP_RELINK_SENT: 'If that address can use this plan, a new link is on its way. Check your inbox.',
  MAP_RELINK_LIMITED: 'Too many requests. Try again in an hour.',
  MAP_RELINK_NO_MAIL: 'Email isn’t set up here. Ask the person who shared the plan for a new link.',
  MAP_RELINK_BAD_EMAIL: 'Enter the email address the link was sent to.',
  /** The Share dialog on the owner's MAP page (the MAP app's words, with "MAP" for "plan"). */
  MAP_SHARE: 'Share',
  MAP_SHARE_TITLE: 'Share this MAP',
  MAP_SHARE_TEXT: 'Each person gets their own link and can edit their side of the MAP. No account needed.',
  MAP_SHARE_LOADING: 'Loading who has access…',
  MAP_SHARE_LOAD_FAILED: 'Something went wrong loading who has access. Try again.',
  MAP_SHARE_NOBODY: 'Add an email address to someone in People, on either side, to share this MAP with them.',
  MAP_SHARE_NO_MAIL: 'Email isn’t set up, so links can’t be emailed yet. Copy a link and send it yourself.',
  MAP_SHARE_LAST_USED: (date: string) => `Last used ${date}`,
  MAP_SHARE_NOT_USED: 'Link not used yet',
  MAP_SHARE_NO_ACTIVE: (date: string | null) => (date ? `No active link · last used ${date}` : 'No link yet'),
  MAP_SHARE_NOT_IN_MAP: 'No longer in this MAP',
  /** Someone taken off People who still has a link: we keep no name or address, only a hash. */
  MAP_SHARE_SOMEONE_REMOVED: 'Someone taken off People',
  MAP_SEND_LINK: 'Send link',
  MAP_SEND_LINK_TO: (name: string) => `Send link to ${name}`,
  MAP_COPY_LINK: 'Copy link',
  MAP_COPY_LINK_FOR: (name: string) => `Copy link for ${name}`,
  MAP_LINK_FOR: (name: string) => `Link for ${name}`,
  MAP_COPY: 'Copy',
  MAP_REVOKE: 'Revoke',
  MAP_REVOKE_FOR: (name: string) => `Revoke access for ${name}`,
  MAP_REVOKE_WARNING: (name: string) => `${name} will lose access at once, on every device. Reminders and weekly updates about this MAP stop too.`,
  MAP_REMOVE_ACCESS: 'Remove access',
  MAP_REMOVE_ACCESS_FOR: (name: string) => `Remove access for ${name}`,
  MAP_CANCEL_REMOVE_FOR: (name: string) => `Cancel removing access for ${name}`,
  MAP_ACCESS_REMOVED: 'Access removed.',
  /** The link holder's MAP page (spec 4), outside the app frame. */
  MAP_LINK_SHARED_BY: (ownerName: string) => `${ownerName} shared this MAP with you.`,
  MAP_LINK_EDITING_AS: (name: string, sideName: string) =>
    `You’re editing as ${name}: you can update the activities and objectives on the ${sideName} side.`,
  MAP_LINK_SOMEONE: 'someone with a link',
  /** The link pages (the MAP app's `/c/*` words, with "MAP" for "plan"). Never the owner's words about files. */
  LINK_INVALID_TITLE: 'This link doesn’t work',
  LINK_INVALID_TEXT: 'It may have been replaced or switched off. Ask the person who shared the MAP with you for a new link.',
  LINK_EXPIRED_TITLE: 'Your link has expired',
  LINK_EXPIRED_TEXT: 'Enter the address your link was sent to, and we’ll send you a new one.',
  LINK_EMAIL_ADDRESS: 'Email address',
  LINK_SEND_NEW: 'Send me a new link',
  LINK_REMOVED_TITLE: 'Your access to this MAP was removed',
  LINK_REMOVED_TEXT: 'Ask the person who shared it with you if you think this is a mistake.',
  LINK_SIGNED_OUT_TITLE: 'You’re signed out of this MAP',
  LINK_SIGNED_OUT_TEXT: 'Open your link again to come back.',
  /** A link holder's save that can't be made. */
  LINK_ACCESS_REMOVED: 'Your access to this MAP was removed.',
  LINK_ACCESS_ENDED: 'Your access to this MAP has ended. Open your link again, or ask for a new one.',
  LINK_MAP_UNAVAILABLE: 'This MAP can’t be reached right now. Try again in a few minutes.',
  /** A share link that is turned off, was never made, or whose case or owner is gone (Business Case app's words). */
  SHARE_GONE: "This link doesn't work any more. Ask the person who sent it for a new one.",
  /** A share link whose case can't be read from the owner's Drive just now. Never stale numbers. */
  SHARE_UNAVAILABLE: "This case can't be shown right now.",
  /** A program started from a market is made, but the market couldn't be set to feed it. */
  MARKET_LINK_NOT_MADE: 'The program is ready, but the market doesn’t feed it yet. Set Feeds program on the market.',
  SIGN_IN_OTHER_PROVIDER: 'This email already signs in another way. Use the button you signed in with before.',
  SIGN_IN_NO_EMAIL: 'That account didn’t share an email address, and PartnerStandard Desk needs one to sign you in.',
  SIGN_IN_FAILED: 'Sign-in didn’t finish. Try again.',
  DELETE_ACCOUNT_FAILED: 'We couldn’t finish deleting your account. Sign in again and retry, or email hello@partnerstandard.com.',
  /** The same on a company server, where PartnerStandard can't help: the company's own admin can. */
  DELETE_ACCOUNT_FAILED_COMPANY: 'We couldn’t finish deleting your account. Sign in again and retry, or ask your admin.',
  SIGN_IN_TITLE: 'Sign in to PartnerStandard Desk',
  SIGN_IN_GOOGLE: 'Continue with Google',
  SIGN_IN_TEST: 'Continue with a test account',
  /** A company server's sign-in by email link (plan 14). */
  SIGN_IN_EMAIL_LABEL: 'Your email',
  SIGN_IN_EMAIL_SEND: 'Email me a link',
  SIGN_IN_EMAIL_SENT: 'Check your email. If this address may sign in here, a link is on its way. It works once, for 15 minutes.',
  SIGN_IN_EMAIL_BAD: 'Enter one email address.',
  SIGN_IN_EMAIL_TOO_MANY: 'That’s a lot of links. Wait a few minutes, then ask again.',
  SIGN_IN_EMAIL_FAILED: 'The link couldn’t be sent. Try again in a moment.',
  SIGN_IN_NO_MAIL: 'Email links need mail settings on this server (RESEND_API_KEY and EMAIL_FROM). Ask whoever runs it.',
  SIGN_IN_NO_ADMIN: 'This server has no first admin yet. Whoever runs it sets ADMIN_EMAIL to the address of the person who signs in first.',
  SIGN_IN_CONFIRM_TITLE: (email: string) => `Sign in to PartnerStandard Desk as ${email}?`,
  SIGN_IN_CONFIRM_BUTTON: 'Sign in',
  SIGN_IN_CONFIRM_GONE: 'This link was used already or is too old. Ask for a new one.',
  SIGN_IN_CONFIRM_NEW: 'Get a new link',
  SIGN_IN_AGAIN: 'Sign in again',
  SIGN_IN_TEXT: 'Your partner work lives in your own Google Drive. We never store it.',
  SIGN_IN_AGREE_BEFORE: 'By continuing you agree to the ',
  SIGN_IN_TERMS_LINK: 'Terms',
  SIGN_IN_AGREE_MIDDLE: ' and acknowledge the ',
  PARTNERS_TITLE: 'Partners',
  APP_NAME: 'PartnerStandard Desk',
  /** Beside the PartnerStandard logo, which says the first word: together they read as the name. */
  APP_BADGE: 'Desk',
  /**
   * The Community Edition: every build but PartnerStandard's own hosted service (owner, 2026-11-15). It shows its name,
   * a plain mark and this badge, never the PartnerStandard logo, and its footer says who doesn't run it.
   */
  COMMUNITY_APP_NAME: 'PartnerStandard Desk Community Edition',
  COMMUNITY_BADGE: 'Community',
  COMMUNITY_FOOTER: 'PartnerStandard Desk Community Edition. Not run by PartnerStandard.',
  LANDING_TITLE: 'One workspace for every partner, from the first idea to exit.',
  LANDING_TEXT: 'Find the right partners, sign them, grow with them and plan the exit. Guided by the PartnerStandard method.',
  LANDING_START: 'Sign in with Google',
  LANDING_TEST: 'Try with a test account',
  LANDING_STORAGE: 'Your work stays in your Google Drive.',
  /** The landing page's sample of This week, under the hero: a heading and one line (no label: owner, 2026-11-14). */
  LANDING_SAMPLE_TITLE: 'Your week in PartnerStandard Desk',
  LANDING_SAMPLE_TEXT: 'What needs you across your partners, in one place. Brookvale Software and its partners are made up.',
  /** Hosted's landing page, below the sample week, once the code is public (owner, 2026-11-14). */
  COMMUNITY_TITLE: 'Run it on your own server: the Community Edition',
  COMMUNITY_TEXT: 'PartnerStandard Desk is open source. The Community Edition is the same app for your own server. Your team signs in by email, and all partner work stays in your company’s own database.',
  COMMUNITY_POINTS: ['Teams with roles: admins, partner managers and viewers', 'Agents, the API and webhooks, as here', 'One Docker image'],
  COMMUNITY_LICENSE: 'It’s free under the AGPL license. You run, update and back it up yourself.',
  COMMUNITY_LINK: 'See it on GitHub',
  ACCOUNT_DELETED: 'Your account is deleted. Your files are still in your Google Drive.',
  GOOGLE_CONNECTIONS_BEFORE: "To remove PartnerStandard's access to your Google account entirely, use ",
  GOOGLE_CONNECTIONS_LINK: "Google's Third-party connections page",
  FOOTER_NAME: '© PartnerStandard Desk',
  FOOTER_PRIVACY: 'Privacy Policy',
  FOOTER_TERMS: 'Terms of Service',
  FOOTER_IMPRINT: 'Imprint',
  FOOTER_HUB: 'Knowledge Hub',
  COMPANY_UNNAMED: 'Your company',
  NAV_LABEL: 'Main menu',
  NAV_BREADCRUMB: 'Breadcrumb',
  NAV_WORKSPACE: 'Workspace',
  NAV_FIND_PAGE: 'Find a page',
  NAV_NO_PAGES: 'No pages found.',
  NAV_SEARCH_HELP: 'Use the arrow keys to choose a page. Press Enter to open it or Escape to go back.',
  NAV_SHORTCUT: 'Ctrl K',
  NAV_SHORTCUT_MAC: '⌘ K',
  NAV_PARTNERS: 'Partners',
  /** The sidebar's heading over the guides (owner, 2026-11-01). */
  NAV_GUIDES: 'Guides',
  /** The switch at the top of the sidebar (owner, 2026-11-26): its name for screen readers, and the app's two parts. */
  NAV_PART_LABEL: 'Part of the app',
  NAV_OPERATIONS: 'Operations',
  NAV_STRATEGY: 'Strategy',
  /** The Overview, Strategy's first page: its sidebar link and title, and the line under the title. */
  NAV_OVERVIEW: 'Overview',
  OVERVIEW_SUBTITLE: 'All your partners at once. Every number opens the partners behind it.',

  // The Overview's page (plan strategy overview, Task 5): the period, the six blocks, the four checks and their lines.
  /** The choice at the top right, kept in the address. */
  OVERVIEW_PERIOD: 'Period',
  OVERVIEW_PERIOD_CHOICES: { quarter: 'This quarter', 'last-quarter': 'Last quarter', 'last-12-months': 'Last 12 months' },
  /** Before the numbers that count what happened in the period: Signed, Closed, Exited; Won, Lost. */
  OVERVIEW_IN_PERIOD: { quarter: 'This quarter', 'last-quarter': 'Last quarter', 'last-12-months': 'In the last 12 months' },
  OVERVIEW_TO_CHECK: 'To check',
  OVERVIEW_STAGES: 'Stages',
  OVERVIEW_MARKETS: 'Markets',
  OVERVIEW_PROGRAMS: 'Programs',
  OVERVIEW_RESULTS: 'Plan against result',
  OVERVIEW_DEALS: 'Deals',
  /** The columns and labels of the blocks. The first column of each table is named for screen readers only. */
  OVERVIEW_MARKET: 'Market',
  OVERVIEW_PROGRAM: 'Program',
  OVERVIEW_NUMBER: 'Number',
  OVERVIEW_SIGNED: 'Signed',
  OVERVIEW_CLOSED: 'Closed',
  OVERVIEW_EXITED: 'Exited',
  /** [builder's call] The Programs table's column for its partners at each level, each under the program's own level name. */
  OVERVIEW_LEVELS: 'Partners per level',
  OVERVIEW_SIGNED_90: 'Signed 90+ days',
  OVERVIEW_WITH_DEAL: 'With a deal',
  OVERVIEW_NO_PROGRAM: 'No program',
  OVERVIEW_TARGET: 'Target',
  OVERVIEW_ACTUAL: 'Actual',
  OVERVIEW_RESULT_LABELS: { dealsWon: 'Deals won', weBill: 'What we bill', partnerEarns: 'What the partner earns' },
  OVERVIEW_OPEN: 'Open',
  OVERVIEW_WON: 'Won',
  OVERVIEW_LOST: 'Lost',
  OVERVIEW_WAITING: 'Waiting for your answer',
  /** Beside Plan against result's title: the reviews held in the period, a button that opens them. */
  OVERVIEW_REVIEWS_HELD: (period: OverviewPeriodKey, n: number) => `reviews held ${inThePeriod(period)}: ${n}`,
  OVERVIEW_REACHED: (reached: number, of: number) => `Reached the target for deals won: ${reached} of ${of} ${of === 1 ? 'review' : 'reviews'}`,
  /** A number's name for a screen reader: what it counts, then the number shown. */
  OVERVIEW_COUNT: (label: string, n: number | string) => `${label}: ${n}`,
  /** A number in a table, named by its row and its column. */
  OVERVIEW_CELL: (row: string, column: string, n: number | string) => `${row}, ${column}: ${n}`,
  /** The number at the end of a check's row: the partners or the reviews behind it. */
  OVERVIEW_CHECK_PARTNERS: (n: number) => `${n} ${n === 1 ? 'partner' : 'partners'}`,
  OVERVIEW_CHECK_REVIEWS: (n: number) => `${n} ${n === 1 ? 'review' : 'reviews'}`,
  /** The four checks (owner, points 1 to 4): what Desk sees, then what to check. */
  OVERVIEW_CHECK_MARKET: (market: string, n: number) => `${market}: ${n} ${n === 1 ? 'partner' : 'partners'} reached Qualification, none signed.`,
  OVERVIEW_CHECK_MARKET_TODO: "Check the market's partner hypotheses.",
  OVERVIEW_CHECK_HYPOTHESIS: (market: string, hypothesis: string, n: number, period: OverviewPeriodKey) =>
    `${market}, hypothesis '${hypothesis}': ${n} ${n === 1 ? 'review' : 'reviews'} ${inThePeriod(period)} ${n === 1 ? 'says' : 'say'} it doesn't hold.`,
  OVERVIEW_CHECK_HYPOTHESIS_TODO: 'Check the hypothesis.',
  OVERVIEW_CHECK_SIGNED: (program: string, withDeal: number, signed: number, days: number) =>
    `${program}: ${withDeal} of ${signed} ${signed === 1 ? 'partner' : 'partners'} signed over ${days} days ago ${signed === 1 ? 'has' : 'have'} a deal.`,
  OVERVIEW_CHECK_SIGNED_TODO: 'Check the bar for signing and what onboarding asks for.',
  OVERVIEW_CHECK_TARGET: (program: string, below: number, of: number, period: OverviewPeriodKey) =>
    `${program}: ${below} of ${of} ${of === 1 ? 'review' : 'reviews'} ${inThePeriod(period)} won fewer deals than ${of === 1 ? 'its' : 'their'} target.`,
  OVERVIEW_CHECK_TARGET_TODO: "Check the business case's assumptions or the program's offer.",
  OVERVIEW_NOTHING_TO_CHECK: 'Nothing to check right now.',
  /** The link at the end of a check's row, shown as the market's or program's name: its name for a screen reader. */
  OVERVIEW_CHECK_OPEN: (name: string) => `Open ${name}`,
  /** A file the Overview could not read: the block says what is left out. */
  OVERVIEW_UNREAD_MAPS: (n: number) => (n === 1 ? '1 plan could not be read. Its reviews are not counted.' : `${n} plans could not be read. Their reviews are not counted.`),
  OVERVIEW_UNREAD_MARKETS: (n: number) => (n === 1
    ? '1 market could not be read. Its partner hypotheses are not checked.'
    : `${n} markets could not be read. Their partner hypotheses are not checked.`),
  /** `reg`, `pref`: the usual level names (`levelNames({})`). */
  OVERVIEW_UNREAD_PROGRAMS: (n: number, reg: string, pref: string) => (n === 1
    ? `1 program could not be read. Its levels show as ${reg} and ${pref}.`
    : `${n} programs could not be read. Their levels show as ${reg} and ${pref}.`),
  /** `n`: the reviews in the period whose business case could not be read; they still count for deals won. */
  OVERVIEW_UNREAD_CASES: (n: number) => (n === 1
    ? 'The business case of 1 review could not be read. Its money is not counted.'
    : `The business cases of ${n} reviews could not be read. Their money is not counted.`),
  OVERVIEW_UNREAD_DEALS: 'The deals list could not be read. Its deals are not counted.',
  /** A block with nothing in it. */
  OVERVIEW_NO_MARKETS: 'No markets yet.',
  OVERVIEW_NO_PROGRAMS: 'No programs yet.',
  OVERVIEW_NO_REVIEWS: 'No business review was held in this period.',
  OVERVIEW_NO_DEALS: 'No deals on the list yet.',
  /** Without a Partners file (nothing counted at all), above the blocks, with Go to Partners. */
  OVERVIEW_NOTHING_YET: 'Nothing here yet. Add your partners, and the Overview counts them.',
  /** The short list a number opens right below its row (Task 6): its name, by what it lists. */
  OVERVIEW_LIST_LABELS: { partners: 'Partners behind this number', reviews: 'Reviews behind this number', deals: 'Deals behind this number' },
  /** A sum in Plan against result, named by its row and column and by the reviews it opens. */
  OVERVIEW_SUM: (row: string, column: string, value: string, reviews: number) =>
    `${row}, ${column}: ${value}, from ${reviews} ${reviews === 1 ? 'review' : 'reviews'}`,
  /**
   * The block of the connected CRM's numbers beside Deals (design "The Overview, with a CRM connected"): its title, its
   * two totals and their partner lines by who brought them, and the table's columns. `crm`: the CRM's name (`CRM_NAMES`).
   */
  OVERVIEW_CRM_TITLE: (crm: string) => `In ${crm}`,
  OVERVIEW_CRM_WON: (crm: string) => `Won in ${crm}`,
  OVERVIEW_CRM_OPEN: (crm: string) => `Open in ${crm} today`,
  OVERVIEW_CRM_BY_PARTNER: 'Brought by partners',
  OVERVIEW_CRM_BY_US: 'Brought by us, with a partner',
  OVERVIEW_CRM_NOT_SET: 'Not set yet',
  OVERVIEW_CRM_DEALS: 'Deals',
  OVERVIEW_CRM_VALUE: 'Value',
  OVERVIEW_CRM_SHARE: 'Share',
  /** Beside the block's title: when the totals were read, a time today ("06:12"), else with its day ("29 Nov, 06:12"). */
  OVERVIEW_CRM_READ_AT: (when: string) => `totals of ${when}`,
  /** While the Overview reads the CRM's totals in the background; the kept totals show meanwhile. */
  OVERVIEW_CRM_READING: (crm: string) => `Reading ${crm}…`,
  OVERVIEW_CRM_FAILED: (crm: string, when: string) => `${crm} couldn’t be read; these are the totals of ${when}.`,
  /** No totals kept yet, for whoever reads them now (the owner's open). */
  OVERVIEW_CRM_FIRST: (crm: string) => `PartnerStandard Desk reads ${crm}’s totals now.`,
  /** No totals kept yet, for someone who can't read them now (a viewer, an agent): the owner's open or the daily read brings them. */
  OVERVIEW_CRM_NONE: (crm: string) => `No totals from ${crm} yet.`,
  OVERVIEW_CRM_OTHER_CURRENCY: (n: number) => (n === 1
    ? '1 deal in another currency is left out of the values.'
    : `${n} deals in other currencies are left out of the values.`),
  /** Under Won (Ruling 5): the CRM's won deals with no close date, or a later one, counted in no total. */
  OVERVIEW_CRM_UNDATED: (crm: string, n: number) => (n === 1
    ? `1 won deal in ${crm} has no close date, or a later one, and is left out.`
    : `${n} won deals in ${crm} have no close date, or a later one, and are left out.`),
  /** A share above 0 and below 1% (rounded, it would read 0%). */
  OVERVIEW_CRM_UNDER_ONE: 'under 1%',
  /** Without a connected CRM: the one line, a link to the CRM on Integrations. */
  OVERVIEW_CRM_CONNECT: 'Connect your CRM to see the share partners bring.',

  /** The sidebar's top line while the company has no name yet: a link to Settings. */
  NAME_YOUR_COMPANY: 'Name your company',
  NAV_MARKETS: 'Markets',
  NAV_CALL_GUIDE: 'Call guide',
  /** The How it works guide (2026-11-01): its sidebar link, title and the headings of its parts. */
  NAV_GUIDE: 'How it works',
  GUIDE_TITLE: 'How PartnerStandard Desk works',
  GUIDE_CONTENTS: 'Contents',
  GUIDE_WHERE: 'Where',
  GUIDE_STEPS: 'Steps',
  GUIDE_APP_DOES: 'What the app does for you',
  GUIDE_HUB: 'More on the Knowledge Hub',
  GUIDE_SCROLL_HINT: 'Scroll sideways to see the whole journey.',
  /** Under a wide picture in a section, on a narrow screen. */
  GUIDE_SCROLL_HINT_PICTURE: 'Scroll sideways to see the whole picture.',
  NAV_SETTINGS: 'Settings',
  NAV_OPEN: 'Open menu',
  NAV_CLOSE: 'Close menu',
  NAV_SHRINK: 'Shrink menu',
  NAV_EXPAND: 'Expand menu',
  ACCOUNT: (name: string) => `Account: ${name}`,
  SIGN_OUT: 'Sign out',
  SIGN_OUT_FAILED: 'Couldn’t sign you out. Check your connection and try again.',
  THEME: 'Theme',
  THEME_LIGHT: 'Light',
  THEME_DARK: 'Dark',
  THEME_SYSTEM: 'System',
  CLOSE: 'Close',
  SIGNED_OUT: 'You’re signed out. Sign in again to keep working.',
  COMPANY_NAME_TOO_LONG: 'Keep the company name to 80 characters or fewer.',
  COMPANY_NAME_INVALID: 'Remove special characters from the company name.',
  /** The Partners screen. */
  PARTNERS_SUBTITLE: 'Every company you work with, from the first idea to exit.',
  FIND_PARTNERS: 'Find partners',
  ADD_PARTNER: 'Add a partner',
  PARTNER_VIEWS: 'Partner views',
  PARTNER_FILTERS: 'Filter partners',
  ALL_PARTNER_TYPES: 'All partner types',
  ALL_MARKETS: 'All markets',
  ALL_STAGES: 'All stages',
  FILTER_PARTNER_TYPE: 'Partner type',
  FILTER_MARKET: 'Market',
  FILTER_STAGE: 'Stage',
  LAYOUT_LABEL: 'Layout',
  LAYOUT_LIST: 'List',
  LAYOUT_BOARD: 'Board',
  COLUMN_COMPANY: 'Company',
  COLUMN_PARTNER_TYPE: 'Partner type',
  COLUMN_STAGE: 'Stage',
  COLUMN_MARKETS: 'Markets',
  COLUMN_UPDATED: 'Updated',
  NO_MARKET: 'No market',
  STAGE_IN_RECRUITMENT: (step: string) => `Recruitment · ${step}`,
  STAGE_EXITED: 'Exited',
  BOARD_EMPTY_COLUMN: 'None',
  EMPTY_PARTNERS_TITLE: 'No partners yet',
  EMPTY_PARTNERS_TEXT: 'Add a company you know, or find new ones with the search prompt in a market.',
  EMPTY_POTENTIAL: 'Nobody is in recruitment right now. Add a company, or find new ones with a market’s search prompt.',
  EMPTY_ACTIVE: 'No active partners yet. A partner shows here once you mark it signed.',
  EMPTY_CLOSED: 'Nothing is closed. Partners you turn down, and partners that exit, show here.',
  EMPTY_FILTER_TITLE: 'No partners match these filters.',
  EMPTY_FILTER_TEXT: 'Try another partner type, market, program or stage.',
  CLEAR_FILTERS: 'Clear filters',
  FIND_PARTNERS_TIP: 'Pick a market. Its search prompt finds companies that fit it.',
  /** The Add a partner dialog. */
  ADD_PARTNER_TEXT: 'For a company you know, or a partner you already work with. To find new companies, use the search prompt in a market.',
  FIELD_COMPANY: 'Company',
  FIELD_COMPANY_PLACEHOLDER: 'e.g. Alpenblick IT GmbH',
  FIELD_WEBSITE: 'Website',
  FIELD_COUNTRY: 'Country',
  FIELD_PARTNER_TYPE: 'Partner type',
  FIELD_WHERE: 'Where are they now?',
  WHERE_GROUP_WORKING: 'Already working together',
  FIELD_SIGNED_ON: 'Signed on',
  SIGNED_DATE_NEEDED: 'Add the date they signed.',
  FIELD_MARKET: 'Market (optional)',
  MARKET_HINT: 'Only markets for this partner type.',
  CANCEL: 'Cancel',
  PARTNER_ADDED: 'Partner added',
  PARTNER_ADDED_NOT_MOVED: 'Partner added, but not moved to where you chose. Check where it is.',
  MARKET_ADDED_TO_PARTNER: (market: string) => `Added to ${market}`,
  SAME_TYPE_FOUND: (company: string, type: string) => `${company} is already a partner as ${type}.`,
  ALREADY_IN_THIS_MARKET: (market: string) => `It is already in ${market}.`,
  ADD_MARKET_TO_IT: (market: string) => `Add ${market} to it`,
  OPEN_IT: 'Open it',
  /** The company already has another partner type. Both type labels are as PARTNER_TYPE_LABELS has them. */
  ALREADY_YOUR_TYPE: (company: string, existingType: string, addedType: string) =>
    `${company} is already your ${typeNoun(existingType)}. This adds ${company} as ${typeWithArticle(addedType)}.`,
  ON_EXCLUSIONS: (company: string) => `${company} is on this market’s Exclusions. Add anyway?`,
  ADD_ANYWAY: 'Add anyway',
  /** The editor: saving each change in the background. */
  SAVE_CONFLICT: 'Updated elsewhere just now. Refresh?',
  SAVE_OFFLINE: 'Couldn’t save your change. Check your connection and try again.',
  SAVE_READ_ONLY: 'Reconnect Google to keep editing.',
  /** An add with no clear answer may be in the file: refresh and look before adding it again. */
  SAVE_ADD_UNKNOWN: 'We couldn’t tell if this was saved. Refresh the page and check before you add it again.',
  UNDO_TOO_LATE: 'Too late to undo. It was already deleted.',
  /** Undo after the file changed so that the change can't be taken back (the row it brings back is there again). */
  UNDO_NOT_POSSIBLE: 'This can’t be undone any more. It changed since. Reload the page to see it as it is now.',
  UNDO: 'Undo',
  DELETED: 'Deleted',
  RETRY: 'Retry',
  REFRESH: 'Refresh',
  /** Stands for the person on a change until the server's copy, with their name, comes back. Not normally seen. */
  YOU: 'You',
  RECONNECT_TITLE: 'Reconnect Google to keep working.',
  RECONNECT_TEXT: 'This page is read-only until you do. Your last change wasn’t saved.',
  RECONNECT_BUTTON: 'Reconnect Google',
  /**
   * The partner page. The Recruitment app's candidate page words, with "partner" for "candidate", and new ones of its
   * own.
   */
  PARTNER_GONE: 'This partner isn’t in your list any more.',
  BACK_TO_PARTNERS: 'Back to Partners',
  STAGE_GROUP: 'Stage',
  STEP_GROUP: 'Recruitment step',
  GO_AHEAD_ANYWAY: 'Go ahead anyway',
  MOVED_TO: (label: string) => `Moved to ${label}`,
  SIGN_TO_MOVE_ON: 'Mark signed moves a partner to Onboarding.',
  EXIT_UNDER_WAY: 'The exit is under way. Use Mark exited when it’s done.',
  CLOSE_PARTNER: 'Close partner',
  MARK_SIGNED: 'Mark signed',
  MARK_EXITED: 'Mark exited',
  CLOSED_AS: 'Closed as',
  REOPEN: 'Reopen',
  REOPENED: 'Reopened',
  RECRUITMENT_SIGNED: (date: string) => `Signed ${date}`,
  SIGNED_ON: (date: string) => `Signed on ${date}`,
  SIGNED_ON_UNKNOWN: 'Signed on an unknown date',
  EXITED_ON_DATE: (date: string) => `Exited on ${date}`,
  MARKED_SIGNED: 'Marked signed',
  MARKED_EXITED: 'Marked exited',
  UNDO_SIGNING: 'Undo signing',
  SIGNING_UNDONE: 'Signing undone',
  CORRECT_EXIT: 'Correct exit',
  EXIT_CORRECTED: 'Exit corrected',
  CORRECT_EXIT_TITLE: (company: string) => `Correct the exit of ${company}`,
  CORRECT_EXIT_TEXT: 'The exit date and the reason can be changed. The partner stays exited.',
  ADD_PARTNER_TYPE: 'Add partner type',
  ADD_PARTNER_TYPE_TEXT: 'Another way you work with this company. The type stays as you choose it.',
  TYPE_TABS: 'Partner types',
  // The tabs of one partner type's page, the lines for its company and people, and the words of a tab with nothing yet.
  PARTNER_PARTS: 'Parts of this partner type',
  PARTNER_TAB_WAITING: (count: number) => `${count} ${count === 1 ? 'proposal' : 'proposals'} waiting`,
  MAP_TAB_EMPTY: 'No Mutual Action Plan yet. You can start one after Qualification, with Proceed to MAP.',
  DEALS_TAB_EMPTY: 'Deals start when the partner signs.',
  COMPANY_DETAILS_EMPTY: 'No company details yet',
  EDIT_COMPANY_DETAILS: 'Edit company details',
  SHOW_ALL: 'Show all',
  /** The names of Show all, read only, on the company line and the People line. */
  SHOW_ALL_COMPANY_DETAILS: 'Show all company details',
  SHOW_ALL_PEOPLE: 'Show all people',
  CHANGE_PEOPLE_BUTTON,
  CHANGE_PEOPLE: 'Change people',
  REMOVE_PARTNER_TYPE: (type: string) => `Remove ${type}`,
  PARTNER_TYPE_REMOVED: 'Partner type removed',
  /** The confirm dialog before a partner type goes. `typeLabel` is the type's label, as PARTNER_TYPE_LABELS has it. */
  REMOVE_TYPE_TITLE: (company: string, typeLabel: string) => `Remove ${company} as ${typeWithArticle(typeLabel)}?`,
  /** The company keeps other partner types. */
  REMOVE_TYPE_TEXT: (company: string) => `${company} stays in Partners, with its other partner types and its contacts.`,
  /** The company's last partner type: the company and its contacts go with it. */
  REMOVE_LAST_TYPE_TEXT: (company: string) =>
    `This is ${company}’s only partner type, so ${company} and its contacts are removed from Partners too. You can undo this for a few seconds.`,
  REMOVE: 'Remove',
  /** The confirm dialog before a signing is undone. */
  UNDO_SIGNING_TITLE: (company: string) => `Undo the signing of ${company}?`,
  UNDO_SIGNING_TEXT: 'The partner goes back to Recruitment, step MAP, and its signed date is cleared. Calls and the MAP stay.',
  /** Adding a partner type: it was added, but a move to where the person chose failed. */
  PARTNER_TYPE_ADDED_NOT_MOVED: 'Partner type added, but not moved to where you chose. Check where it is.',
  ADD_IT_TO_A_MARKET: 'Add it to a market',
  CLOSE_TITLE: (company: string) => `Close ${company}`,
  CLOSE_TEXT: 'It keeps its stage, so you can reopen it where it was.',
  CLOSE_AS: 'Close as',
  CLOSE_NOT_NOW_HELP: 'A fit, but not now. You can reopen it later.',
  CLOSE_NO_HELP: 'Not a fit. Future search prompts leave it out.',
  CLOSED_TOAST: (label: string) => `Closed as ${label}`,
  FIELD_REASON: 'Reason',
  CLOSE_REASON_PLACEHOLDER: 'e.g. Busy with a merger until spring',
  SIGN_TITLE: (company: string) => `Mark ${company} signed`,
  SIGN_TEXT: 'The agreement is signed. The partner moves to Onboarding.',
  FIELD_DATE_SIGNED: 'Date signed',
  EXIT_TITLE: (company: string) => `Mark ${company} exited`,
  EXIT_TEXT: 'The partnership has ended. The partner moves to Closed and keeps its record.',
  FIELD_EXIT_DATE: 'Exit date',
  EXIT_REASON_PLACEHOLDER: 'e.g. They stopped selling in this region',
  PROCEED_TO_MAP: 'Proceed to MAP',
  PROCEED_FROM_QUALIFICATION: (company: string, step: string) => `Proceed to MAP works from Qualification. ${company} is at ${step}.`,
  CLOSED_ALREADY: (label: string) => `Closed already as ${label}.`,
  DETAILS_TITLE: 'Details',
  DETAILS_TEXT: 'Who they are and where they come from.',
  FIELD_VERTICAL: 'Vertical',
  FIELD_SUB_VERTICAL: 'Sub-vertical',
  FIELD_TARGET_CUSTOMER_TYPE: 'Target customer type',
  FIELD_SOURCE: 'Source',
  FIELD_SOURCE_DETAIL: 'Source detail',
  SOURCE_DETAIL_PLACEHOLDER: 'The search, or the company it competes with',
  FIELD_WHY_IT_FITS: 'Why it fits',
  FIELD_COMMENTS: 'Comments',
  CLICK_TO_WRITE: 'Click to write',
  EMPTY_VALUE: 'empty',
  PARTNER_UPDATED: 'Partner updated',
  MARKETS_TITLE: 'Markets',
  MARKETS_TEXT: 'The markets this partner is in, each with the partner hypothesis it matches there.',
  MARKETS_EMPTY: 'Not in a market yet. A market holds the partner hypotheses a partner can match.',
  ADD_TO_MARKET: 'Add to a market',
  PICK_MARKET: 'Pick a market',
  ADD: 'Add',
  NO_MARKET_FOR_TYPE: (type: string) => `No other market for ${type} yet.`,
  GO_TO_MARKETS: 'Go to Markets',
  MARKET_ADDED: 'Market added',
  MARKET_LOADING: 'Loading the market…',
  MARKET_READ_FAILED: 'Couldn’t load this market. Check your connection, then reload the page.',
  HYPOTHESIS_NOT_LINKED: (why: string) => `The partner hypothesis was added to the market, but not linked here: ${why} Pick it in the list.`,
  UNKNOWN_MARKET: 'A market we can’t find',
  /** The Markets screen (Recruitment's, "candidate" is "partner"). */
  MARKETS_PAGE_TITLE: 'Your markets',
  MARKETS_PAGE_SUBTITLE: 'One market is one country or region and one partner type.',
  COPY_FROM_ANOTHER_MARKET: 'Copy from another market',
  NEW_MARKET: 'New market',
  MARKETS_EMPTY_TITLE: 'No markets yet',
  MARKETS_EMPTY_TEXT: 'Start with one country or region and one partner type. Four short steps, each with an example.',
  CREATE_FIRST_MARKET: 'Create your first market',
  SHOW_ARCHIVED: 'Show archived',
  HIDE_ARCHIVED: 'Hide archived',
  ARCHIVED_MARKETS: 'Archived markets',
  NO_ARCHIVED_MARKETS: 'No archived markets.',
  ARCHIVE: 'Archive',
  UNARCHIVE: 'Unarchive',
  ARCHIVE_NAMED: (name: string) => `Archive ${name}`,
  UNARCHIVE_NAMED: (name: string) => `Unarchive ${name}`,
  ARCHIVE_TITLE: (name: string) => `Archive ${name}?`,
  ARCHIVE_TEXT: 'It leaves your markets. Its spreadsheet stays in your Google Drive.',
  PARTNERS_PER_STEP: 'Partners per step',
  SIGNED_COLUMN: 'Signed',
  CLOSED_COUNT: (count: number) => `${count} closed`,
  COUNTS_UNAVAILABLE: 'The partner counts can’t be shown right now.',
  ACTION_FAILED: 'Couldn’t reach the server. Check your connection and try again.',
  /** The new market flow. */
  NEW_MARKET_STEP_OF: (step: number, total: number) => `New market · Step ${step} of ${total}`,
  STEPS_LABEL: 'Steps',
  STEP_MARKET: 'Market',
  STEP_WHY: 'Why partners',
  STEP_MUST_HAVES: 'Must-haves',
  STEP_FIRST_PARTNERS: 'First partners',
  TITLE_MARKET: 'Which market, and what will partners sell there?',
  TITLE_WHY: 'Why does the partner route work here?',
  TITLE_MUST_HAVES: 'What must a partner have, and how does this market buy?',
  TITLE_FIRST_PARTNERS: 'Which companies come to mind first?',
  FIELD_MARKET_NAME: 'Market',
  HINT_MARKET_NAME: 'A country or region',
  PLACEHOLDER_MARKET_NAME: 'e.g. Austria',
  FIELD_OUR_PRODUCT: 'Our product',
  HINT_OUR_PRODUCT: 'What partners will sell or deliver in this market',
  FIELD_TARGET_CUSTOMERS: 'Our target customers',
  HINT_TARGET_CUSTOMERS: 'Who buys it. Partners are scored on how many of these they reach.',
  FIELD_WHY_ROUTE: 'Why the partner route works',
  HINT_WHY_ROUTE: 'Why partners beat selling directly here: relationships, local trust, language, deal sizes.',
  FIELD_MUST_HAVES: 'Must-haves',
  HINT_MUST_HAVES: 'One per line. Keep it short, so it filters.',
  HOW_MARKET_BUYS: 'How the market buys',
  HOW_MARKET_BUYS_QUESTION: 'Do partners wait for a customer, or build the capability first?',
  HOW_MARKET_BUYS_NOTE: 'How the market buys: note',
  BASELINE_MUST_HAVES: ['Sells into our target customers', 'Has solutions engineers', 'Reaches the right buyers'],
  HOW_BUYS_HELP: {
    customer_first: 'Partners commit only once an end customer is attached.',
    capability_first: 'Partners build the capability first and find customers second.',
    unknown: 'Not clear yet. The first calls will tell.',
  },
  FIRST_PARTNERS: 'First partners',
  REMOVE_NAMED: (name: string) => `Remove ${name}`,
  PLACEHOLDER_WEBSITE: 'e.g. alpenblick-it.example',
  SEARCH_WITH_AI: 'Search with AI',
  COPIED: 'Copied',
  SEARCH_WITH_AI_TEXT: 'Or search with AI: copy a prompt built from your answers into ChatGPT, Claude or Gemini. Import the results once the market is created.',
  COPY_BLOCKED: 'Your browser didn’t let us copy. Select the prompt below and copy it yourself.',
  SEARCH_PROMPT: 'Search prompt',
  SELECT_ALL: 'Select all',
  FIRST_PARTNERS_LIMIT: (max: number) => `Add up to ${max} here. Import more once the market is created.`,
  COMPANY_NEEDED: 'Add the company name.',
  ALREADY_IN_LIST: 'This company is already in the list',
  EXAMPLE: 'Example',
  BACK: 'Back',
  SKIP: 'Skip',
  NEXT: 'Next',
  CREATE_MARKET: 'Create market',
  CREATING: 'Creating…',
  CREATE_FAILED: 'Something went wrong creating your market. Your answers are still here. Try again.',
  FIRST_PARTNERS_NOT_ADDED: (count: number) =>
    count === 1 ? '1 first partner wasn’t added. Add it on the Pipeline tab.' : `${count} first partners weren’t added. Add them on the Pipeline tab.`,
  DISMISS: 'Dismiss',
  /** Copy from another market. */
  COPY_PAGE_TITLE: 'Copy from another market',
  COPY_PAGE_TEXT: 'Copies the market fields, value points, partner hypotheses and exclusions. Partners, people, calls and changes stay behind. Every copied item is marked “check again”.',
  COPY_NO_MARKET: 'There’s no market to copy yet.',
  FIELD_COPY_FROM: 'Copy from',
  FIELD_NEW_MARKET: 'New market',
  PLACEHOLDER_NEW_MARKET: 'e.g. Switzerland',
  COPY_MARKET: 'Copy market',
  COPYING: 'Copying…',
  COPY_FAILED: 'Something went wrong copying the market. Try again.',
  CHANNEL: 'Channel',
  SERVICE: 'Service',
  NO_HYPOTHESIS_YET: 'No partner hypothesis picked yet.',
  PEOPLE_TITLE,
  PEOPLE_TEXT: 'Who you talk to: a contact, the sponsor who backs the partnership, and the sellers who will sell it.',
  PEOPLE_EMPTY: 'No people yet. Add the sponsor and the sellers you meet on the calls.',
  ACTIVE_SELLERS: (count: number) => `${count} active ${count === 1 ? 'seller' : 'sellers'}`,
  FIELD_NAME: 'Name',
  FIELD_TITLE: 'Title',
  FIELD_EMAIL: 'Email',
  FIELD_ROLE: 'Role',
  ACTIVE_SELLER: 'Active seller',
  ADD_PERSON: 'Add person',
  NEW_PERSON: 'New person',
  PERSON_ADDED: 'Person added',
  PERSON_UPDATED: 'Person updated',
  PERSON_DELETED: 'Person deleted',
  DELETE_NAMED: (name: string) => `Delete ${name}`,
  DESK_TITLE: 'Desk check',
  DESK_TEXT: 'Score what you can see from outside, before any call. Commitment is usually still empty.',
  DESK_EMPTY: 'Score at least one C for a recommendation.',
  DESK_UPDATED: 'Desk check updated',
  RECOMMENDATION: 'Recommendation:',
  EVIDENCE_PLACEHOLDER: 'Evidence, in a line',
  EVIDENCE_FOR: (c: string) => `Evidence for ${c}`,
  NOT_SCORED: 'Not scored yet',
  CLEAR: 'Clear',
  CALLS_TITLE: 'Calls',
  CALLS_TEXT: 'What you learned on each call. A discovery call is for learning, not for selling.',
  CALLS_EMPTY: 'No calls yet. Log the discovery call here, or paste the notes from Granola.',
  /** Under a call: who changed it last, as the sheet's "Updated by" says ("Desk Agent for Ruth", or a person's name). */
  CALL_LAST_UPDATED_BY: (name: string) => `Last updated by ${name}.`,
  LOG_CALL: 'Log a call',
  CALL_LOGGED: 'Call logged',
  CALL_UPDATED: 'Call updated',
  CALL_DELETED: 'Call deleted',
  DELETE_CALL: (date: string) => `Delete the call of ${date}`,
  OTHER_NOTES: 'Other notes',
  NOTES: 'Notes',
  ANYTHING_ELSE: 'Anything else',
  MOVE_OFFER: (company: string) => `Call logged. Move ${company} to Discovery call?`,
  MOVE_TO_DISCOVERY_CALL: 'Move to Discovery call',
  KEEP_IN_RESEARCHED: 'Keep in Researched',
  NEW_CALL: 'New call',
  FIELD_DATE: 'Date',
  FIELD_KIND: 'Kind',
  OPEN_CALL_GUIDE: 'Open call guide',
  OTHER_NOTES_PLACEHOLDER: 'Anything outside the six topics',
  FOLLOW_UP_PLACEHOLDER: 'What you learned, and what happens next',
  SAVE_CALL: 'Save call',
  PASTE_NOTES: 'Paste notes from Granola',
  PASTE_HELP: 'Text under the six topic headings goes into their boxes, the rest into Other notes. You check it before saving.',
  SORT_INTO_TOPICS: 'Sort into topics',
  SORTED: 'Sorted into the boxes below. Check them, then save the call.',
  NO_HEADINGS_HINT: 'Ask your note-taker to summarize under the six topics.',
  HYPOTHESIS_TITLE: 'Partner hypothesis',
  HYPOTHESIS_TEXT: 'Why this partnership works for both sides. It grows before, during and after your calls.',
  LINKED_HYPOTHESIS: 'Linked partner hypothesis',
  NO_HYPOTHESIS: 'No partner hypothesis',
  DELETED_HYPOTHESIS: 'A deleted partner hypothesis',
  WRITE_FROM_CALL: 'Write one from this call',
  LOG_CALL_FIRST: 'For each market above, link one of its partner hypotheses, or write one on that market’s Partner hypotheses tab. Once you log a call, you can also write one from it here.',
  HYPOTHESIS_NOT_ADDED: 'The partner hypothesis wasn’t added. Try again.',
  EDIT_HYPOTHESIS: 'Edit partner hypothesis',
  HYPOTHESIS_WRITTEN: 'Partner hypothesis written',
  HYPOTHESIS_LINKED: 'Partner hypothesis linked',
  HYPOTHESIS_UNLINKED: 'Partner hypothesis unlinked',
  HYPOTHESIS_NEEDS_MARKET: 'Partner hypotheses live in a market, and this partner is in none yet.',
  ADD_TO_MARKET_ON_OVERVIEW: 'Add it to a market on the Overview tab',
  QUALIFICATION_TITLE: 'Qualification',
  QUALIFICATION_TEXT: 'Score the four Cs again with what you learned on the call. The same levels as the desk check.',
  CONFIRMED_EMPTY: 'Score all four Cs for a recommendation.',
  CONFIRMED_UPDATED: 'Confirmed check updated',
  QUALIFICATION_UPDATED: 'Qualification updated',
  QUALIFICATION_NOT_ADDED: 'The qualification wasn’t added. Try again.',
  QUESTIONS_TITLE: 'Recruitment questions',
  OPTIONAL: '(optional)',
  Q1_OVERLAP: 'How many of their customers are also your target customers?',
  Q2_DEAL_FIT: 'Do deal size and sales cycle fit?',
  Q3_SELLERS: 'How many named sellers will be active?',
  Q4_MAP_AGREED: 'Will they agree to a Mutual Action Plan?',
  COUNTED_FROM_PEOPLE: ' · counted from People',
  CASO: 'CASO',
  NOTE: 'Note',
  NOTE_ON: (label: string) => `Note on ${label}`,
  MAP_TITLE: 'Mutual Action Plan',
  MAP_TEXT: 'Agree the Mutual Action Plan with the partner before you sign the agreement.',
  MAP_QUESTION: 'Is the Mutual Action Plan filled in and agreed with the partner?',
  YES: 'Yes',
  NO: 'No',
  MAP_UPDATED: 'Mutual Action Plan updated',
  /** Why an agent's MAP change is refused (packages/core/src/maps/access.ts). New with the MAP module. */
  MAP_AGENT_READ_ONLY: 'This agent can only read this MAP',
  MAP_AGENT_PROPOSES: 'This agent can only propose changes to this MAP',
  MAP_AGENT_NO_HORIZON: 'Only a person can start the next horizon',
  MAP_AGENT_NO_DELETE: 'Only a person can delete items',
  /**
   * The MAP screens (plan 8, task 5): the Mutual Action Plan area on a partner type's tab, the Plans page, the guided
   * first MAP and the Partners list's MAP health. The MAP app's words, with PartnerStandard Desk's names; the new ones are on the Copy review.
   */
  NAV_PLANS: 'Mutual Action Plans',
  PLANS_SUBTITLE: 'Every Mutual Action Plan. The ones that need attention come first.',
  PLANS_EMPTY_TITLE: 'No MAPs yet',
  PLANS_EMPTY_TEXT: 'Agree a MAP as early as possible, ideally before the agreement is signed. Start one on a partner’s page, from the MAP step on.',
  PLANS_LIST: 'Your MAPs',
  PLANS_LOADING: 'Your MAPs, loading',
  PLANS_PROBLEMS: 'We couldn’t read these MAPs',
  START_MAP: 'Start the MAP',
  START_MAP_NOW: 'Start the MAP now',
  OPEN_MAP: 'Open the MAP',
  MAP_AREA_LOADING: 'Reading the MAP…',
  MAP_AREA_EMPTY: 'No MAP yet for this partner type.',
  /** The area of a MAP that couldn't be read: what Partners last kept of it, and why. */
  MAP_AREA_KEPT: 'From the last time the MAP was read:',
  MAP_PROCEED_OFFER: (company: string) => `${company} is at MAP now. Start the MAP?`,
  MAP_NEXT_MILESTONE: 'Next milestone',
  MAP_NONE_SET: 'None set',
  MAP_OVERDUE: 'Overdue',
  MAP_LAST_ACTIVITY: 'Last activity',
  MAP_NONE_YET: 'None yet',
  MAP_NOT_SIGNED: 'Not signed',
  /** In place of the health of a MAP with no activity and no milestone yet: it has no health (owner, 2026-10-31). */
  MAP_NOTHING_PLANNED: 'Nothing planned yet',
  MAP_BEFORE_SIGNING_LABEL: 'Before signing',
  MAP_ENDED_WITHOUT_SIGNING: 'Ended without signing',
  MAP_HORIZON_STARTS_IN: (horizon: number, days: number) => `Horizon ${horizon} · Starts in ${days === 1 ? '1 day' : `${days} days`}`,
  MAP_HORIZON_ENDED: (days: number) => `Horizon ended ${days === 1 ? '1 day' : `${days} days`} ago`,
  MAP_HORIZON_DAY: (horizon: number, day: number, total: number) => `Horizon ${horizon} · Day ${day} of ${total}`,
  MAP_HORIZON_DAYS_LEFT: (horizon: number, days: number) => `Horizon ${horizon} · ${days === 1 ? '1 day' : `${days} days`} left`,
  MAP_TODAY: 'Today',
  MAP_TOMORROW: 'Tomorrow',
  MAP_YESTERDAY: 'Yesterday',
  MAP_IN_DAYS: (days: number) => `In ${days} days`,
  MAP_DAYS_AGO: (days: number) => `${days} days ago`,
  MAP_BACK_TO: (company: string) => `Back to ${company}`,
  MAP_BACK_TO_PLANS: 'Back to Mutual Action Plans',
  /** Mark signed, when the partner type has a MAP and the signing moves its dates (spec 5.3, the MAP app's words). */
  SIGN_MOVE_MAP_DATES: (days: number) => {
    const n = Math.abs(days) === 1 ? '1 day' : `${Math.abs(days)} days`;
    return days > 0
      ? `Move the dates of the MAP’s open activities and milestones by ${n} so the agreed schedule keeps its timing`
      : `Move the dates of the MAP’s open activities and milestones ${n} earlier so the agreed schedule keeps its timing`;
  },
  MAP_DATES_NOT_MOVED: 'The signing is saved, but the MAP’s open dates didn’t move. Open the MAP to move them.',
  /**
   * The MAP page and the present view (plan 8, task 6): the MAP app's plan page, with PartnerStandard Desk's names; the
   * new ones are on the Copy review.
   */
  MAP_PRESENT: 'Present',
  MAP_LOADING: 'Loading the MAP',
  MAP_OPEN_SHEET: 'Open sheet',
  MAP_START_NEXT_HORIZON: 'Start next horizon',
  MAP_PLAN_HORIZON: 'Plan horizon',
  MAP_BEFORE_SIGNING_LINE: 'Before signing · horizon 1 starts when the agreement is signed',
  MAP_ONBOARDING_LENGTH: 'Onboarding length',
  MAP_ONBOARDING_PLANNED: (days: number) => `${days}-day onboarding planned`,
  MAP_ENDED_AS: (closed: string) => `Ended without signing: ${closed}`,
  MAP_TRY_THIS: (step: string) => `Try this: ${step}.`,
  MAP_REASON_STALLED: (days: number) => `No progress for ${days === 1 ? '1 day' : `${days} days`}`,
  MAP_REASON_OVERDUE: (title: string, days: number) => `“${title}” is ${days === 1 ? '1 day' : `${days} days`} overdue`,
  MAP_REASON_MISSED: (name: string) => `Milestone “${name}” was missed`,
  MAP_REASON_TRIGGERED: (condition: string) => `Exit trigger reached: ${condition}`,
  MAP_REASON_WATCH: (condition: string) => `Exit trigger on watch: ${condition}`,
  MAP_AN_ACTIVITY: 'An activity',
  MAP_A_MILESTONE: 'A milestone',
  MAP_AN_EXIT_TRIGGER: 'an exit trigger',
  MAP_SHEET_ISSUES: 'Some of this MAP’s sheet needs attention',
  /** "Add your company name in Settings so both sides see it.", with Settings as a link. */
  MAP_COMPANY_HINT: ['Add your company name in', 'so both sides see it.'],
  /** The MAP page, when moving the open dates at signing failed (spec 5.3, ruling R4). */
  /** Delete a MAP (spec 8): on the MAP page, and where a MAP can't be read (the MAP page, Plans, the partner's MAP area). */
  MAP_DELETE: 'Delete MAP',
  MAP_DELETE_NAMED: (name: string) => `Delete the MAP with ${name}`,
  MAP_DELETE_TITLE: (name: string) => `Delete the MAP with ${name}?`,
  MAP_DELETE_TEXT: 'Its file goes to the trash in your Google Drive. You can restore it from there. Every link to it stops working, and you can start a new MAP for this partner type.',
  MAP_DATES_MOVE_FAILED: 'The MAP’s open dates didn’t move when the agreement was signed.',
  MAP_MOVE_OPEN_DATES: (days: number) => {
    const n = Math.abs(days) === 1 ? '1 day' : `${Math.abs(days)} days`;
    return days > 0 ? `Move open dates by ${n}` : `Move open dates ${n} earlier`;
  },
  /** Saving each change in the background (the MAP app's editor). */
  MAP_LATEST_VERSION: (message: string) => `${message}. You’re now seeing the latest version.`,
  MAP_EMPTY: 'empty',
  MAP_ENTER_TO_ADD: 'Enter to add · Esc to close',
  /** The undo toast after a change on the MAP page. */
  MAP_CHANGED: {
    activityAdded: 'Activity added', activityRenamed: 'Activity renamed', ownerChanged: 'Owner changed', dueDateChanged: 'Due date changed',
    categoryChanged: 'Category changed', sideChanged: 'Side changed', milestoneChanged: 'Milestone changed', noteSaved: 'Note saved',
    activityDeleted: 'Activity deleted', objectiveAdded: 'Objective added', objectiveUpdated: 'Objective updated', objectiveDeleted: 'Objective deleted',
    personAdded: 'Person added', nameChanged: 'Name changed', jobTitleChanged: 'Job title changed', emailChanged: 'Email changed',
    roleChanged: 'Role changed', personRemoved: 'Person removed', milestoneAdded: 'Milestone added', milestoneRenamed: 'Milestone renamed',
    targetDateChanged: 'Target date changed', criteriaChanged: 'Criteria changed', milestoneReopened: 'Milestone reopened',
    milestoneAchieved: 'Milestone achieved', milestoneDeleted: 'Milestone deleted', exitTriggerAdded: 'Exit trigger added',
    exitTriggerUpdated: 'Exit trigger updated', exitTriggerDeleted: 'Exit trigger deleted', onboardingLengthChanged: 'Onboarding length changed',
  },
  MAP_MARKED: (status: string) => `Marked ${status.toLowerCase()}`,
  MAP_EXIT_SET_TO: (status: string) => `Exit trigger set to ${status}`,
  /** Start next horizon (MAP 3.3): a person's decision on the MAP page; its stage is the partner record's. */
  MAP_HORIZON_DIALOG_TEXT: (horizon: number) =>
    `Horizon ${horizon} starts today. People, objectives and activities stay as they are; finished activities remain as the record.`,
  MAP_LENGTH: 'Length',
  MAP_ADD_HORIZON_MILESTONES: 'Add milestones for this horizon',
  MAP_HAS_THESE_MILESTONES: 'This MAP already has these milestones.',
  MAP_START_HORIZON: 'Start horizon',
  MAP_OBJECTIVES: 'Objectives',
  MAP_OBJECTIVES_TEXT: 'What success looks like for each side. Write each one so the other side would sign it.',
  MAP_START_FROM_EXAMPLE: 'Start from an example:',
  MAP_NO_OBJECTIVES: 'No objectives yet.',
  MAP_ADD_OBJECTIVE: 'Add objective',
  MAP_OBJECTIVE_PLACEHOLDER: 'For example: Five certified sellers by day 60',
  MAP_OBJECTIVE: 'Objective',
  MAP_SUCCESS_MEASURE: 'Success measure',
  MAP_SUCCESS_PLACEHOLDER: 'How will we measure it?',
  MAP_DELETE_OBJECTIVE: 'Delete objective',
  MAP_ACTIVITIES: 'Activities',
  MAP_ACTIVITIES_TEXT: 'Concrete commitments, each with one owner and a date.',
  MAP_FILTER_ACTIVITIES: 'Filter activities',
  MAP_SIDE: 'Side',
  MAP_ALL_SIDES: 'All sides',
  MAP_OWNER: 'Owner',
  MAP_ANYONE: 'Anyone',
  MAP_NO_OWNER: 'No owner',
  MAP_STATUS: 'Status',
  MAP_ANY_STATUS: 'Any status',
  MAP_OPEN: 'Open',
  MAP_NO_MATCH: 'No activities match these filters.',
  MAP_CLEAR_FILTERS: 'Clear filters',
  MAP_SUGGESTED_FOR: (typePhrase: string, stage: string) => `Suggested for ${typePhrase} in ${stage}:`,
  REVIEW_ERR_CANT_CLOSE: 'This review can’t be closed now.',
  REVIEW_ERR_ALREADY_HELD: 'This review is already held.',
  REVIEW_ERR_NEEDS_TITLE: 'Add what will be done.',
  REVIEW_ERR_TITLE_LONG: 'Keep what will be done to 300 characters or fewer.',
  REVIEW_ERR_HELD_NO_COMMITMENT: 'This review was held already. Add new work to the MAP.',
  REVIEW_ERR_NEEDS_SIDE: 'Choose whose it is.',
  REVIEW_ERR_NEEDS_DUE: 'Add a due date.',
  REVIEW_ERR_OWNER_GONE: 'This owner is no longer on the plan.',
  REVIEW_ERR_HELD_FUTURE: 'The review can’t be in the future.',
  REVIEW_ERR_HELD_BEFORE_START: 'The review can’t be before this horizon started.',
  REVIEW_ERR_HORIZON_LENGTH: 'Choose 30, 60, 90, 120 or 180 days.',
  /** A review asked for when none can be held: before signing, after the exit or once the recruitment ended (Review Focus 3). */
  REVIEW_NOT_NOW: 'No review can be held now.',
  // The review page (reviews spec 5.2 to 5.5, task 8).
  REVIEW_TITLE: 'Review',
  REVIEW_PRESENT_TITLE: 'Present the review',
  REVIEW_HEADER: (partnership: string, horizon: number) => `Review · ${partnership} · horizon ${horizon}`,
  REVIEW_ON: (date: string) => `Review on ${date}`,
  REVIEW_HELD_ON: (date: string) => `Held on ${date}`,
  REVIEW_DATE: 'Review date',
  REVIEW_DATE_CHANGED: 'Review date changed',
  REVIEW_START_PREP: 'Start the prep',
  REVIEW_PREP_TEXT: 'The prep fills itself from the MAP, the business case and the last review. Nothing is written until you start it.',
  REVIEW_PREP_STARTED: 'Prep started',
  REVIEW_HELD: 'Held',
  REVIEW_HELD_NOTE: 'This review is held. Notes, reasons and numbers can still be fixed. Commitments are edited in the MAP now.',
  REVIEW_GO_TO: 'Go to the review',
  REVIEW_BACK_TO_REVIEW: 'Back to the review',
  REVIEW_AREA_RESULTS: 'Last quarter’s results',
  REVIEW_AREA_HYPOTHESIS: 'Is the partner hypothesis still valid?',
  REVIEW_AREA_NEXT: 'Next quarter',
  REVIEW_QUESTION_LABEL: 'A question for this review',
  // The section Deals (the joint pipeline, part 2). A deal's stage is the deal's own, never a partner's.
  REVIEW_AREA_DEALS: 'Deals',
  REVIEW_DEALS_TEXT: 'The deals you work on together, by name. A stage or a next step changed here is saved on the deal.',
  REVIEW_DEALS_KEPT_TEXT: 'As they stood when the review was closed.',
  REVIEW_DEALS_OPEN: 'Open deals',
  REVIEW_DEALS_CLOSED: 'Won or lost since the last review',
  REVIEW_DEALS_NONE_CLOSED: 'None won or lost since the last review.',
  REVIEW_DEALS_NEW: 'New',
  REVIEW_DEALS_MOVED_FROM: (stage: string) => `Moved from ${stage}`,
  REVIEW_DEAL_WON_ON: (day: string) => `Won on ${day}`,
  REVIEW_DEAL_LOST_ON: (day: string) => `Lost on ${day}`,
  // [builder's call] Names no cause: a held review without lines may have had nothing to list, been held before lines were
  // kept, or closed while the Deals file couldn't be read, and a later read can't tell them apart. Costs if wrong: the owner rewords it.
  REVIEW_DEALS_NOT_KEPT: 'No deals were listed at this review.',
  REVIEW_DEALS_UNAVAILABLE: 'The deals can’t be shown right now. The rest of the review works as usual.',
  // The sellers of a channel review's prep (operating models, task 5). Whole sentences here, never assembled in markup.
  REVIEW_SELLERS_TITLE: (company: string, count: number) => `Sellers at ${company} · ${count} named`,
  /**
   * A seller's line on a channel review, in two parts so the screen sets the name apart: the name, then the rest from
   * " · " on (final review C8). What they did is each of the four below that applies, in this order, or that nothing did.
   */
  REVIEW_SELLER_LINE: (name: string, active: boolean, did: SellerDidWords): { name: string; rest: string } => {
    const done = [
      ...(did.registered > 0 ? [COPY.REVIEW_SELLER_REGISTERED(did.registered)] : []),
      ...(did.open.length > 0 ? [COPY.REVIEW_SELLER_OPEN(did.open.length, did.open)] : []),
      ...(did.won.length > 0 ? [COPY.REVIEW_SELLER_WON(did.won.length, did.won[0]!)] : []),
      ...(did.lost.length > 0 ? [COPY.REVIEW_SELLER_LOST(did.lost.length, did.lost[0]!)] : []),
    ];
    const rest = [...(active ? ['Active seller'] : []), done.length > 0 ? done.join(', ') : COPY.REVIEW_SELLER_NOTHING];
    return { name, rest: ` · ${rest.join(' · ')}` };
  },
  REVIEW_SELLER_REGISTERED: (n: number) => `registered ${n} ${n === 1 ? 'deal' : 'deals'}`,
  REVIEW_SELLER_OPEN: (n: number, stages: readonly string[]) => `owns ${n} open ${n === 1 ? 'deal' : 'deals'} (${stages.join(', ')})`,
  REVIEW_SELLER_WON: (n: number, day: string) => (n === 1 ? `owns 1 deal won on ${day}` : `owns ${n} deals won, the last on ${day}`),
  REVIEW_SELLER_LOST: (n: number, day: string) => (n === 1 ? `owns 1 deal lost on ${day}` : `owns ${n} deals lost, the last on ${day}`),
  REVIEW_SELLER_NOTHING: 'no deal in this period',
  REVIEW_SELLERS_CHANGE: 'Change on People',
  REVIEW_SELLERS_NONE: 'No sellers named in People yet.',
  REVIEW_SELLERS_UNAVAILABLE: 'The deals can’t be read right now, so what each seller did can’t be shown.',
  REVIEW_SELLERS_HELP: 'Tick Active seller in People for each seller who took a selling step in this period, then use the number.',
  REVIEW_AREA_BLOCKERS: 'Enablement and blockers',
  REVIEW_AREA_RELATIONSHIP: 'The relationship',
  REVIEW_FIRST_ACTIVATION: 'The first review closes onboarding. Start with activation: training done, first customer engagement, first deal.',
  REVIEW_WORK: 'Activities this horizon',
  REVIEW_NO_WORK: 'No activities were due in this horizon.',
  REVIEW_DONE: 'Done',
  REVIEW_NOT_DONE: 'Not done',
  REVIEW_WHY_NOT_DONE: (title: string) => `Why ${title} isn’t done`,
  REVIEW_ADD_REASON: 'Add a reason',
  REVIEW_MILESTONES: 'Milestones',
  REVIEW_NO_MILESTONES: 'No milestones.',
  REVIEW_MAP_HEALTH: 'MAP health',
  REVIEW_SCORECARD: 'Scorecard',
  REVIEW_NUMBER: 'Number',
  REVIEW_ACTUAL: 'Actual',
  REVIEW_TARGET: 'Target',
  REVIEW_OF_TARGET: 'Of target',
  REVIEW_ACTUAL_OF: (name: string) => `${name}: actual`,
  REVIEW_TARGET_OF: (name: string) => `${name}: target`,
  REVIEW_NEXT_TARGET_OF: (name: string) => `${name}: next target`,
  REVIEW_SOURCE_OF: (name: string) => `${name}: source`,
  REVIEW_NOTE_OF: (name: string) => `${name}: note`,
  REVIEW_NO_SOURCE: 'No source',
  REVIEW_USE_VALUE: (value: string) => `Use ${value}`,
  /** The deals won row's hint: what the deals list holds for the horizon, and how many of those the partner brought. */
  REVIEW_DEALS_HINT: (won: number, wonByPartner: number) => {
    if (won === 0) return 'None on the deals list';
    const by = wonByPartner === 0 ? 'none brought by the partner'
      : wonByPartner === won ? (won === 1 ? 'brought by the partner' : 'all brought by the partner')
        : `${wonByPartner} brought by the partner`;
    return `${won} on the deals list, ${by}`;
  },
  REVIEW_NOT_A_NUMBER: 'Type a number, like 12000 or 12.5.',
  /** A percent number of a review (Customer satisfaction with delivery, Integration uptime) above 100 (final review A2). */
  REVIEW_PERCENT_MAX: 'Use a number from 0 to 100.',
  REVIEW_NO_CASE: 'No business case',
  REVIEW_NO_CASE_TEXT: 'There are no targets from a business case. Type them yourself.',
  REVIEW_CASE: 'Business case for the targets',
  REVIEW_MAP_DONE: 'MAP: activities done',
  REVIEW_MAP_DONE_VALUE: (done: number, total: number) => `${done} of ${total}`,
  /**
   * The scorecard numbers every partner type has, by their names on screen. A category's own numbers, its category number
   * among them, are named by its operating model (packages/method, operating-models.ts).
   */
  REVIEW_NUMBER_LABELS: {
    dealsWon: 'Deals won', weBill: 'We bill', partnerEarns: 'The partner earns', openDeals: 'Open deals', openValue: 'Open deals value',
    categoryNumber: 'Number by partner category', recommend: 'Would recommend us (0 to 10)',
  },
  /** A review number of another partner category, or the category number for Other (an agent's or a stale page's). */
  REVIEW_NUMBER_NOT_FOR_TYPE: 'This number isn’t on the scorecard of this partner type.',
  REVIEW_SOURCE_LABELS: { assumption: 'A guess', finance: 'Finance', sales: 'Sales', partner: 'The partner', other: 'Other' },
  REVIEW_CASE_AGAINST_ACTUAL: 'Case against actual',
  REVIEW_SINCE_SIGNING: 'Since signing',
  REVIEW_FORECAST: 'Business case',
  REVIEW_HELD_REVIEW: 'Review',
  REVIEW_HYPOTHESES_INCOMPLETE: 'Some partner hypotheses couldn’t be loaded right now. Their questions are still here.',
  REVIEW_WHY_IT_FITS: 'Why it fits',
  REVIEW_FROM_MARKET: (market: string) => `Partner hypothesis, market ${market}`,
  REVIEW_ANSWER_LABELS: { holds: 'Holds', changed: 'Changed', doesnt_hold: 'Doesn’t hold' },
  REVIEW_ANSWER_OF: (question: string) => `Answer for ${question}`,
  REVIEW_EDIT_ON_MARKET: 'Change it on its market',
  REVIEW_TARGETS_NEXT: 'Targets for the next horizon',
  REVIEW_TARGETS_NEXT_TEXT: 'The next review checks them.',
  REVIEW_COMMITMENTS: 'Commitments',
  REVIEW_COMMITMENTS_TEXT: 'Each one becomes an activity in the MAP when the review is closed.',
  REVIEW_NO_COMMITMENTS: 'No commitments yet.',
  REVIEW_COMMITMENT: 'Commitment',
  REVIEW_ADD_COMMITMENT: 'Add commitment',
  REVIEW_COMMITMENT_PLACEHOLDER: 'What will be done?',
  REVIEW_DELETE_COMMITMENT: 'Delete commitment',
  REVIEW_IN_MAP: 'Now in the MAP',
  REVIEW_SIDE_OF: (title: string) => `Side of ${title}`,
  REVIEW_MILESTONE_OF: (title: string) => `Milestone of ${title}`,
  REVIEW_NO_MILESTONE: 'No milestone',
  REVIEW_PICK_SIDE: 'Choose a side',
  REVIEW_BLOCKERS: 'Blockers',
  REVIEW_BLOCKERS_TEXT: 'Name each one: what stands in the way, and whose it is.',
  REVIEW_NO_BLOCKERS: 'No blockers named.',
  REVIEW_BLOCKER: 'Blocker',
  REVIEW_ADD_BLOCKER: 'Add blocker',
  REVIEW_BLOCKER_PLACEHOLDER: 'What stands in the way?',
  REVIEW_DELETE_BLOCKER: 'Delete blocker',
  REVIEW_MAKE_COMMITMENT: 'Make it a commitment',
  REVIEW_RECOMMEND: 'Would recommend us (0 to 10)',
  REVIEW_RELATIONSHIP_NOTE: 'How the relationship is going',
  REVIEW_DECISIONS: 'Decisions',
  REVIEW_DECISIONS_PLACEHOLDER: 'Anything else you agreed',
  REVIEW_NEXT_HORIZON: (days: number) => `Next horizon: ${days} days`,
  REVIEW_NEXT_HORIZON_LENGTH: 'Next horizon length',
  REVIEW_CLOSE: 'Close the review',
  REVIEW_CLOSE_TEXT: 'Closing the review does this, in one step:',
  /** `dealLines`: false while the section Deals says the deals can't be shown, so no step says they are kept. */
  REVIEW_CLOSE_STEPS: (horizon: number, days: number, dealLines: boolean) => [
    'The review is marked held on the date below.',
    `Horizon ${horizon} starts that day and runs ${days} days.`,
    'Each commitment becomes an activity in the MAP, not started.',
    ...(dealLines ? ['The deal lines are kept as they stand now.'] : []),
    'The next review is set to the last day of the new horizon.',
    'The scorecard, the targets and everything typed are kept as they are.',
  ],
  REVIEW_CLOSE_STAGE: 'The partnership’s stage doesn’t change.',
  REVIEW_HELD_ON_LABEL: 'Held on',
  REVIEW_CLOSING: 'Closing…',
  REVIEW_UNSAVED: 'Some changes weren’t saved. Check them, then close again.',
  REVIEW_CLOSED: (horizon: number) => `Review closed. Horizon ${horizon} has started.`,
  REVIEW_CLOSED_NO_DEALS: 'The Deals file couldn’t be read, so this review kept no deal lines.',
  REVIEW_SUGGEST_GROWTH: (partner: string) => `Onboarding is done. Move ${partner} to Growth?`,
  // The summary for the partner (reviews spec 5.6, task 11): the Send summary dialog, its email and the summary page.
  REVIEW_SUMMARY_SEND: 'Send summary',
  // What stays with you is only ours; the deals are said as they are (pre-flight 18): the summary lists none, and a person
  // with Review summaries and See all shared deals sees the review's lines on their own page, below it.
  REVIEW_SUMMARY_SEND_TEXT: 'Each person gets a link to a one-page summary: what was done, the commitments, the blockers and the next review. '
    + 'The partner hypothesis, the decisions and the relationship note stay with you. The summary itself lists no deals. '
    + `A person with ${PARTNER_ACCESS_LABELS.reviewSummaries} and ${PARTNER_ACCESS_LABELS.sharedDeals} sees the review’s deal lines below it, on their own page.`,
  REVIEW_SUMMARY_TO: 'Send to',
  REVIEW_SUMMARY_NO_PEOPLE: 'Nobody on the partner’s side has an email yet. Add one to People in the MAP.',
  REVIEW_SUMMARY_INCLUDE_SCORECARD: 'Include the scorecard',
  REVIEW_SUMMARY_INCLUDE_SCORECARD_TEXT: 'Its numbers and the recommend score. Leave it off to keep them internal.',
  REVIEW_SUMMARY_NEW_LINK: 'Sending again makes a new link and turns the earlier one off.',
  REVIEW_SUMMARY_SENDING: 'Sending…',
  REVIEW_SUMMARY_SENT_ON: (date: string) => `Summary sent on ${date}`,
  /** Next to "Summary sent on": the names the review's row in the MAP sheet keeps (owner, 2026-11-01). */
  REVIEW_SUMMARY_SENT_TO: (names: string) => `Sent to ${names}`,
  REVIEW_SUMMARY_SENT: (count: number) => `Summary sent to ${count === 1 ? '1 person' : `${count} people`}.`,
  REVIEW_SUMMARY_SENT_SOME: (sent: number, total: number) => `Summary sent to ${sent} of ${total} people. Send it again to reach the others.`,
  REVIEW_SUMMARY_NOT_SENT: 'The summary couldn’t be sent. Try again.',
  REVIEW_SUMMARY_NO_MAIL: 'Email isn’t set up, so the summary can’t be sent yet.',
  REVIEW_SUMMARY_TURN_OFF: 'Turn off the link',
  REVIEW_SUMMARY_TURNED_OFF: 'The summary link is off. Send the summary again for a new one.',
  REVIEW_SUMMARY_NOT_HELD: 'Close the review before you send its summary.',
  REVIEW_SUMMARY_PICK_PEOPLE: 'Choose people on the partner’s side with an email.',
  REVIEW_SUMMARY_MAIL_SUBJECT: (owner: string, date: string) => `${owner} sent you the summary of your review on ${date}`,
  REVIEW_SUMMARY_MAIL_HI: (name: string) => `Hi ${name},`,
  REVIEW_SUMMARY_MAIL_BODY: (sender: string, date: string) =>
    `${sender} sent you the summary of the review held on ${date}: what was done, what you agreed and who does what next. No account needed.`,
  REVIEW_SUMMARY_MAIL_SENDER: (owner: string, company: string | null) => (company ? `${owner} from ${company}` : owner),
  REVIEW_SUMMARY_MAIL_BUTTON: 'Open the summary',
  REVIEW_SUMMARY_MAIL_PRIVATE: 'Anyone with this link can read the summary, so please don’t forward it. You can print it or save it as a PDF from the page.',
  REVIEW_SUMMARY_MAIL_NOTE: (owner: string) => `Sent by PartnerStandard Desk for ${owner}. Reply to this email to reach them.`,
  // The personal link's email (partner access): sent to a person at a partner, on behalf of who gave them their page.
  PARTNER_LINK_MAIL_SUBJECT: (from: string) => `${from} shared a page with you`,
  PARTNER_LINK_MAIL_HI: (name: string) => `Hi ${name},`,
  /**
   * [builder's call] (decision 16) The email no longer promises registering: it says only that the page shows what the
   * sender shares, since the ticks differ per person. Costs if wrong: the email names the ticks.
   */
  PARTNER_LINK_MAIL_BODY: (sender: string, company: string | null) =>
    `${company ? `${sender} at ${company}` : sender} gave you your own page in PartnerStandard Desk. It shows what they share with you. No account needed.`,
  PARTNER_LINK_MAIL_BUTTON: 'Open your page',
  PARTNER_LINK_MAIL_PRIVATE: (address: string) =>
    `This link is just for you, so please don’t forward it. It stops working after 90 days without use. Then open ${address} and ask for a new one.`,
  /** With a reply-to: replies reach the sender. */
  PARTNER_LINK_MAIL_NOTE_REPLY: (sender: string) => `Sent by PartnerStandard Desk for ${sender}. Reply to this email to reach them.`,
  /** Without a reply-to. */
  PARTNER_LINK_MAIL_NOTE: (sender: string) => `Sent by PartnerStandard Desk for ${sender}.`,
  // "A registration came in", to the company's people. It only opens the Deals page.
  REGISTRATION_IN_MAIL_SUBJECT: (person: string, partner: string, customer: string) => `${person} at ${partner} registered a deal: ${customer}`,
  REGISTRATION_IN_MAIL_BODY: (person: string, partner: string, customer: string, answerBy: string) =>
    `${person} at ${partner} registered a deal with ${customer}. You promised to answer by ${answerBy}.`,
  REGISTRATION_IN_MAIL_BUTTON: 'Open Deals',
  REGISTRATION_IN_MAIL_NOTE: 'Sent by PartnerStandard Desk. You accept or decline in PartnerStandard Desk, not by email.',
  // The answer, to the person who registered. It only opens their page.
  REGISTRATION_ACCEPTED_MAIL_SUBJECT: (customer: string) => `Your registration of ${customer} was accepted`,
  REGISTRATION_DECLINED_MAIL_SUBJECT: (customer: string) => `Your registration of ${customer} was declined`,
  REGISTRATION_ACCEPTED_MAIL_BODY: (by: string, customer: string, until: string) => `${by} accepted your registration of ${customer}. It is protected until ${until}.`,
  REGISTRATION_DECLINED_MAIL_BODY: (by: string, customer: string, reason: string) => `${by} declined your registration of ${customer}. The reason: ${reason}.`,
  REGISTRATION_DECLINED_MAIL_NOTE: (note: string) => `They added: ${note}`,
  REGISTRATION_ANSWER_MAIL_BUTTON: 'Open your page',
  /** With a reply-to: replies reach who answered. */
  REGISTRATION_ANSWER_MAIL_NOTE_REPLY: (by: string) => `Sent by PartnerStandard Desk for ${by}. Reply to this email to reach them.`,
  /** Without a reply-to. */
  REGISTRATION_ANSWER_MAIL_NOTE: (by: string) => `Sent by PartnerStandard Desk for ${by}.`,
  SUMMARY_TITLE: 'Review summary',
  SUMMARY_HEADING: (partner: string, ours: string) => (ours ? `${partner} and ${ours}` : partner),
  SUMMARY_DONE: 'Done last horizon',
  SUMMARY_NOTHING_DONE: 'Nothing was marked done.',
  SUMMARY_NOT_DONE: 'Not done yet',
  SUMMARY_ALL_DONE: 'Everything was done.',
  SUMMARY_WHY: 'Why',
  SUMMARY_NO_NEXT_REVIEW: 'No next review is planned.',
  SUMMARY_UNAVAILABLE: 'This summary can’t be shown right now.',
  NAV_REVIEWS: 'Business reviews',
  REVIEWS_SUBTITLE: 'Every partner review. The ones coming up come first, then the ones held.',
  REVIEWS_EMPTY: 'No reviews yet. A review comes up 21 days before a MAP’s horizon ends.',
  REVIEWS_COMING: 'Coming up',
  REVIEWS_PREP: 'Prep started',
  REVIEWS_LATER: 'Later',
  REVIEWS_HELD: 'Held',
  REVIEWS_PROBLEMS: 'We couldn’t open these MAPs',
  REVIEWS_CANT_OPEN: 'Couldn’t open this MAP',
  REVIEWS_HORIZON: (horizon: number) => `Horizon ${horizon}`,
  // This week (reviews spec 4.1, task 10).
  NAV_THIS_WEEK: 'This week',
  WEEK_SUBTITLE: 'What needs you across your partners, Monday to Sunday.',
  WEEK_REVIEWS: 'Business reviews coming up',
  WEEK_REVIEWS_EMPTY: 'No reviews in the next three weeks.',
  WEEK_NEED: 'Partnerships that need you',
  WEEK_NEED_EMPTY: 'No partnership needs you right now.',
  WEEK_DUE: 'Activities due',
  WEEK_DUE_EMPTY: 'Nothing is due this week.',
  WEEK_WAITING: 'Recruitment waiting',
  WEEK_WAITING_EMPTY: 'No partner in Recruitment is waiting for you.',
  WEEK_SHOW_ALL: 'Show all',
  WEEK_SHOW_FEWER: 'Show fewer',
  WEEK_PREP_NOT_STARTED: 'Not started',
  WEEK_OVERDUE_DAYS: (days: number) => `${days === 1 ? '1 day' : `${days} days`} overdue`,
  WEEK_SUMMARY_UNSENT: 'The summary isn’t sent yet',
  WEEK_MARK_DONE: 'Mark done',
  WEEK_MARK_DONE_FOR: (title: string) => `Mark done: ${title}`,
  WEEK_DUE_ON: (date: string) => `Due ${date}`,
  WEEK_REASON_OVERDUE_ANY: (days: number) => `An activity is ${days === 1 ? '1 day' : `${days} days`} overdue`,
  WEEK_REASON_MISSED: 'A milestone was missed',
  WEEK_REASON_CHANGED: (from: string, to: string) => `Health went from ${from} to ${to} since last Monday`,
  WEEK_WAITING_STALLED: (days: number | null) => (days === null ? 'No step has moved in a while' : `No step has moved for ${days === 1 ? '1 day' : `${days} days`}`),
  WEEK_WAITING_MAP_NOT_AGREED: 'The MAP isn’t agreed yet',
  // The paper partnership watch: signed partners with no activity for 90 days (This week, Partners filter, Overview check).
  WEEK_QUIET: 'No activity for 90 days',
  WEEK_QUIET_TEXT: 'Signed partners with no MAP change, no deal and no business review in 90 days. Pick one step for each.',
  WEEK_QUIET_SIGNED: (date: string) => `Signed ${date}.`,
  WEEK_QUIET_MAP: (date: string) => `MAP last changed ${date}.`,
  WEEK_QUIET_NO_MAP: 'No MAP yet.',
  WEEK_QUIET_DEAL: (date: string) => `Last deal ${date}.`,
  WEEK_QUIET_NO_DEALS: 'No deals.',
  WEEK_QUIET_REVIEW: (date: string) => `Last review ${date}.`,
  WEEK_QUIET_NO_REVIEW: 'No review yet.',
  WEEK_QUIET_ADD_STEP: 'Add a step to the plan',
  WEEK_QUIET_SCHEDULE: 'Schedule a business review',
  WEEK_QUIET_EXIT: 'Start the exit',
  WEEK_QUIET_START_MAP: 'Start the MAP',
  // What a screen reader says for each button and link, with the company (as WEEK_MARK_DONE_FOR names its activity).
  WEEK_QUIET_ADD_STEP_FOR: (company: string) => `Add a step to the plan for ${company}`,
  WEEK_QUIET_SCHEDULE_FOR: (company: string) => `Schedule a business review for ${company}`,
  WEEK_QUIET_EXIT_FOR: (company: string) => `Start the exit for ${company}`,
  WEEK_QUIET_START_MAP_FOR: (company: string) => `Start the MAP for ${company}`,
  WEEK_QUIET_STEP_HINT: 'People at the partner who can open the MAP see this step.',
  WEEK_QUIET_EXIT_QUESTION: (type: string, company: string) => `Move ${type} at ${company} to Exit?`,
  WEEK_QUIET_EXIT_TEXT: 'People at the partner can then only read the MAP, and can no longer register deals. You mark it exited on the partner once the exit is done.',
  FILTER_NO_ACTIVITY: 'No activity for 90 days',
  OVERVIEW_CHECK_QUIET: (n: number) => `${n} ${n === 1 ? 'partner' : 'partners'} with no activity for 90 days`,
  OVERVIEW_CHECK_QUIET_TODO: 'Pick one step for each on This week.',
  STAGE_MOVES_HINT: 'Move one stage at a time, or to Exit from any stage.',
  REVIEWS_OVERDUE_SINCE: (date: string) => `Was due ${date}`,
  REVIEW_AREA_TITLE: 'Business reviews',
  REVIEW_AREA_TEXT: 'The review at the end of each horizon, and how the results compare with the business case.',
  REVIEW_AREA_LOADING: 'Reading the reviews…',
  REVIEW_AREA_NEEDS_MAP: 'A review needs a MAP. Start the MAP first.',
  REVIEW_NEXT_REVIEW: 'Next review',
  REVIEW_AREA_HELD_TITLE: 'Held reviews',
  REVIEW_AREA_NO_HELD: 'No review has been held yet.',
  REVIEW_AREA_HELD_LINE: (horizon: number, date: string) => `Horizon ${horizon}, held on ${date}`,
  REVIEW_AREA_OPEN: 'Open the review',
  REVIEW_AREA_HYPOTHESIS_ANSWERS: 'Partner hypothesis',
  REVIEW_TO_DATE: (deals: string, dealsCase: string, billed: string, billedCase: string) =>
    `Since signing: ${deals} of ${dealsCase} deals won, ${billed} billed of ${billedCase} in the business case.`,
  REVIEW_CHART_LABEL: 'What we billed against the target, review by review',
  REVIEW_CHART_BILLED: 'We billed',
  REVIEW_CHART_TARGET: 'Target',
  MAP_REVIEW_COMING_PREP: 'Business review coming up:',
  MAP_PREPARE_REVIEW: 'Prepare the review',
  MAP_REVIEW_COMING: 'Business review coming up: present the plan from',
  MAP_REVIEW_SUGGESTED: 'Suggested for the review at the end of this horizon:',
  MAP_UNSCHEDULED: 'Unscheduled',
  MAP_DONE_COUNT: (done: number, total: number) => `${done}/${total} done`,
  MAP_NO_ACTIVITIES: 'No activities yet.',
  MAP_ADD_ACTIVITY: 'Add activity',
  MAP_ACTIVITY_PLACEHOLDER: 'What will be done, by whom?',
  MAP_SIDE_FOR_NEW: 'Side for the new activity',
  MAP_ACTIVITY: 'Activity',
  MAP_UNTITLED: 'untitled activity',
  MAP_UNKNOWN_PERSON: 'Unknown person',
  MAP_DUE_DATE: 'Due date',
  MAP_NO_DATE: 'No date',
  MAP_DAYS_OVERDUE: (days: number) => `${days === 1 ? '1 day' : `${days} days`} overdue`,
  MAP_SHOW_DETAILS: 'Show details',
  MAP_HIDE_DETAILS: 'Hide details',
  MAP_CATEGORY: 'Category',
  MAP_MILESTONE: 'Milestone',
  MAP_NOTE: 'Note',
  MAP_ADD_NOTE: 'Add a note',
  MAP_COMPLETED_ON: (date: string) => `Completed ${date}.`,
  MAP_LAST_UPDATED_BY: (name: string) => `Last updated by ${name}.`,
  MAP_DELETE_ACTIVITY: 'Delete activity',
  MAP_STATUS_IS: (status: string) => `Status: ${status}`,
  MAP_STATUS_CHANGE: (status: string, next: string) => `Status: ${status}. Change to ${next}`,
  MAP_ALL_STATUSES: 'All statuses',
  MAP_PEOPLE_PANEL: 'People, milestones and exit triggers',
  MAP_PEOPLE: 'People',
  MAP_PEOPLE_TEXT: 'Named commitments on both sides, including an executive sponsor.',
  MAP_NOBODY_YET: 'Nobody named yet.',
  MAP_SUGGESTED_ROLES: (roles: string) => `Suggested: ${roles}`,
  MAP_ADD_PERSON: 'Add person',
  MAP_NAME: 'Name',
  MAP_JOB_TITLE: 'Job title',
  MAP_EMAIL: 'Email',
  MAP_ADD_EMAIL: 'Add email',
  MAP_EMAIL_NEEDED: 'Needed to share the MAP and send reminders',
  MAP_ROLE_OF: (name: string) => `Role of ${name}`,
  MAP_MILESTONES_TEXT: 'Check-in points that show the plan is working.',
  MAP_NO_MILESTONES: 'No milestones yet.',
  MAP_TARGET_DATE: 'Target date',
  MAP_CRITERIA: 'Criteria',
  MAP_CRITERIA_PLACEHOLDER: 'What must be true?',
  MAP_ACHIEVED_ON: (date: string) => `Achieved ${date}`,
  MAP_REOPEN: 'Reopen',
  MAP_MARK_ACHIEVED: 'Mark achieved',
  MAP_DELETE_MILESTONE: (name: string) => `Delete milestone ${name}`,
  MAP_MILESTONE_STATUS: { achieved: 'Achieved', missed: 'Missed', upcoming: 'Upcoming' },
  MAP_EXIT_TEXT: 'Agreed upfront: when would either side stop? It makes the hard conversation easy later.',
  MAP_NO_EXIT_TRIGGERS: 'No exit triggers agreed yet.',
  MAP_EXIT_TRIGGER: 'Exit trigger',
  MAP_EXIT_STATUS_IS: (status: string) => `Exit trigger status: ${status}`,
  MAP_EXIT_STATUS_CHANGE: (status: string, next: string) => `Exit trigger status: ${status}. Change to ${next}`,
  MAP_DELETE_EXIT_TRIGGER: 'Delete exit trigger',
  /** The present view (MAP 3.5): the browser's print, A4 and Letter. */
  MAP_BACK_TO_MAP: 'Back to the MAP',
  MAP_PRINT: 'Print or save as PDF',
  MAP_AND: 'and',
  MAP_HORIZON_N: (horizon: number) => `Horizon ${horizon}`,
  MAP_NO_OBJECTIVES_AGREED: 'No objectives agreed yet.',
  MAP_MEASURED_BY: (measure: string) => `Measured by: ${measure}`,
  MAP_MILESTONES_AND_ACTIVITIES: 'Milestones and activities',
  MAP_DUE: 'Due',
  MAP_NONE_AGREED: 'None agreed yet.',
  /** Remove a partner type with a MAP, or a new Partners file with MAPs (spec 5.6). */
  REMOVE_TYPE_ITEMS: (company: string, typeLabel: string, cases: number, maps: number, deals = 0) => {
    const parts = [
      ...(cases > 0 ? [cases === 1 ? '1 business case' : `${cases} business cases`] : []),
      ...(maps > 0 ? [maps === 1 ? 'a MAP' : `${maps} MAPs`] : []),
      ...(deals > 0 ? [deals === 1 ? '1 deal' : `${deals} deals`] : []),
    ];
    const list = parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join(' and ');
    return `${company} has ${list} as ${typeWithArticle(typeLabel)}.`;
  },
  /** Removing a partner type that has deals: they are rows, not files, so they go with it and nothing asks. */
  DEALS_REMOVED_WITH_TYPE: (deals: number) => (deals === 1 ? 'The deal is removed with it.' : 'The deals are removed with it.'),
  ITEMS_WHAT_HAPPENS: (cases: number, maps: number) => {
    const parts = [
      ...(cases > 0 ? [cases === 1 ? 'the case' : 'the cases'] : []),
      ...(maps > 0 ? [maps === 1 ? 'the MAP' : 'the MAPs'] : []),
    ];
    return `What happens to ${parts.join(' and ')}?`;
  },
  ITEMS_LINKS_OFF: (files: number) => (files === 1 ? 'Either way, its links stop working.' : 'Either way, their links stop working.'),
  NEW_PARTNERS_ITEMS_TEXT: (cases: number, maps: number) => {
    const parts = [
      ...(cases > 0 ? [cases === 1 ? '1 business case' : `${cases} business cases`] : []),
      ...(maps > 0 ? [maps === 1 ? '1 MAP' : `${maps} MAPs`] : []),
    ];
    const one = cases + maps === 1;
    return `You have ${parts.join(' and ')}. The new file starts with no partners, so ${one ? 'it has' : 'they have'} no partner type to belong to.`;
  },
  /** The guided first MAP (MAP 3.1): the MAP app's steps, with the partner step filled from Partners. */
  GUIDED_STEPS_LABEL: 'Steps',
  GUIDED_STEP_OF: (step: number, total: number) => `Step ${step} of ${total}`,
  GUIDED_STEP_NAMES: { partner: 'Partner', objectives: 'Objectives', people: 'People', activities: 'Activities', milestones: 'Milestones & exits' },
  GUIDED_LEARN_MORE: 'Learn more',
  GUIDED_BACK: 'Back',
  GUIDED_SKIP: 'Skip',
  GUIDED_NEXT: 'Next',
  GUIDED_SAVE: 'Save the MAP',
  GUIDED_SAVING: 'Saving…',
  GUIDED_SAVING_TITLE: 'Saving your MAP…',
  GUIDED_SAVING_TEXT: 'Keep this page open; it opens your MAP when it’s ready.',
  GUIDED_FAILED: 'Something went wrong saving your MAP. Your answers are still here. Try again.',
  GUIDED_PARTNER: 'Partner',
  GUIDED_PARTNER_TYPE: 'Partner type',
  GUIDED_STAGE: 'Stage',
  GUIDED_FROM_RECORD: 'These come from the partner’s record in Partners. Change them on the partner’s page.',
  GUIDED_HORIZON: 'Horizon',
  GUIDED_HORIZON_AT_SIGNING: 'Onboarding horizon (starts at signing)',
  GUIDED_HORIZON_DAYS: (days: number, recommended: boolean) => `${days} days${recommended ? ' (recommended)' : ''}`,
  GUIDED_ADD: 'Add',
  GUIDED_REMOVE: (text: string) => `Remove ${text}`,
  GUIDED_OBJECTIVES_OF: (side: string) => `${side} objectives`,
  GUIDED_ADD_OUR_OBJECTIVE: 'Add our objective',
  GUIDED_ADD_THEIR_OBJECTIVE: 'Add their objective',
  GUIDED_OBJECTIVE_PLACEHOLDER: 'Write it so the other side would sign it',
  GUIDED_EXAMPLES: 'Examples:',
  /** The partner's side of the objectives step: what its business cases name "Beyond the money" (spec 5.2). */
  GUIDED_FROM_CASE: 'From the business case, beyond the money. One click adds it:',
  GUIDED_ADD_COLLEAGUE: 'Add a colleague',
  GUIDED_ADD_CONTACT: 'Add a partner contact',
  GUIDED_FULL_NAME: 'Full name',
  GUIDED_ROLE: 'Role',
  GUIDED_SUGGESTED_ROLES: 'Suggested roles:',
  GUIDED_FROM_CONTACTS: (company: string) => `From ${company}’s contacts. One click adds them:`,
  GUIDED_SUGGESTED_FOR: (typePhrase: string, stage: string) => `Suggested for ${typePhrase} in ${stage}. One click adds it:`,
  GUIDED_ADD_ACTIVITY: 'Add your own activity',
  GUIDED_ACTIVITY_PLACEHOLDER: 'What will be done?',
  GUIDED_SIDE: 'Side',
  GUIDED_JOINT: 'Joint',
  GUIDED_OWNER_OF: (title: string) => `Owner of ${title}`,
  GUIDED_NO_OWNER: 'No owner yet',
  GUIDED_DUE_OF: (title: string) => `Due date of ${title}`,
  GUIDED_MILESTONES: 'Milestones',
  GUIDED_SUGGESTED_CHECK_INS: 'Suggested check-ins:',
  GUIDED_ADD_MILESTONE: 'Add milestone',
  GUIDED_MILESTONE_PLACEHOLDER: 'For example: Day 45: First deal registered',
  GUIDED_TARGET_OF: (name: string) => `Target date of ${name}`,
  GUIDED_EXIT_TRIGGERS: 'Exit triggers',
  GUIDED_COMMON_TRIGGERS: 'Common exit triggers:',
  GUIDED_ADD_TRIGGER: 'Add exit trigger',
  GUIDED_TRIGGER_PLACEHOLDER: 'For example: No qualified opportunity in 90 days',
  /** The Partners list's MAP health (spec 5.7). */
  COLUMN_MAP_HEALTH: 'MAP health',
  FILTER_MAP_HEALTH: 'MAP health',
  ALL_MAP_HEALTH: 'Any MAP health',
  NO_MAP: 'No MAP',
  SORT_BY_MAP_HEALTH: 'Sort by MAP health',
  MAP_NEXT_ON: (date: string) => `Next milestone ${date}`,
  /**
   * The market page. The Recruitment app's market page words, with "partner" for "candidate", and new ones of its
   * own.
   */
  MARKET_LABEL: 'Market',
  ITEMS_TO_CHECK: (count: number) => `${count} ${count === 1 ? 'item' : 'items'} to check again`,
  SAVED: 'Saved',
  SAVING: 'Saving…',
  /** Read by screen readers while a page loads (src/ui/loading.tsx). */
  LOADING: 'Loading…',
  NOT_SAVED: 'Not saved',
  OPEN_IN_SHEETS: 'Open in Google Sheets',
  EXCLUSIONS: 'Exclusions',
  MARKET_SECTIONS: 'Market sections',
  TAB_PIPELINE: 'Pipeline',
  TAB_MARKET_HYPOTHESIS: 'Market hypothesis',
  TAB_VALUE: 'Value proposition',
  TAB_HYPOTHESES: 'Partner hypotheses',
  TAB_CHANGES: 'Changes',
  MARKET_LOADING_PAGE: 'Loading market',
  MARKET_NOT_FOUND: 'Market not found',
  MARKET_NOT_FOUND_TEXT: 'This market doesn’t exist or isn’t yours.',
  BACK_TO_MARKETS: 'Back to your markets',
  MARKET_ERROR_TITLE: 'Something went wrong loading this market',
  MARKET_ERROR_TEXT: 'Your market is safe in its sheet. Try again in a moment.',
  TRY_AGAIN: 'Try again',
  PROBLEM_FILE_GONE: 'We can’t reach this market’s file',
  PROBLEM_STRUCTURE: 'This market’s spreadsheet has a problem',
  PROBLEM_AUTH: 'Reconnect your Google account',
  PROBLEM_UNAVAILABLE: 'Google Sheets isn’t responding',
  PROBLEM_OTHER: 'This market can’t be opened right now',
  PROBLEM_WAIT: 'Wait a moment, then reload this page.',
  /** The Partners file can't be read (Partners and a partner's page). */
  PARTNERS_PROBLEM_GONE: 'Your partners file is missing',
  PARTNERS_PROBLEM_GONE_TEXT:
    'We can’t find your partners file. It may have been moved to the trash. If you restore it from the trash in Google Drive, reload this page. Or start a new partners file.',
  PARTNERS_PROBLEM_STRUCTURE: 'Your partners file has a problem',
  PARTNERS_PROBLEM_OTHER: 'Your partners can’t be opened right now',
  /** The Partners file is gone, seen from Markets, a new market or a market: Partners is where to fix it. */
  PARTNERS_FILE_GONE_LINE: 'Your partners file is missing. On Partners you can restore it or start a new one.',
  /** The Partners file was made by an earlier test version, seen from Markets, a new market or a market. */
  PARTNERS_FILE_OLD_LINE: 'Your Partners file was made by an earlier test version of PartnerStandard Desk. On Partners you can start a new one.',
  GO_TO_PARTNERS: 'Go to Partners',
  START_NEW_PARTNERS_FILE: 'Start a new Partners file',
  /** Under the heading for a Partners file made by an earlier test version (SHEET_COPY.ISSUES.OLD_VERSION). */
  OLD_PARTNERS_FILE_TEXT: 'Start a new Partners file to keep working. The old file goes to the trash in your Google Drive, where you can still open it.',
  STARTING_NEW_PARTNERS_FILE: 'Starting…',
  /** Call guide page. */
  CALL_GUIDE_TITLE: 'Discovery call guide',
  CALL_GUIDE_INTRO_2:
    'Take notes with Granola or Google Meet, and ask the note-taker for a summary under these six headings. Paste it into the call on the partner’s page: each topic lands in its own box.',
  CALL_GUIDE_LEARN: 'What to learn:',
  CALL_GUIDE_QUESTIONS: 'Suggested questions',
  CALL_GUIDE_NOTES: 'Notes:',
  PRINT: 'Print',
  /** Settings. */
  SETTINGS_TITLE: 'Settings',
  SETTINGS_INTRO: 'Your company, your timezone and emails, and your account. Where your work is stored, your CRM and your assistants are on Integrations.',
  SETTINGS_COMPANY: 'Company',
  SETTINGS_COMPANY_FIELD: 'Company name',
  SETTINGS_COMPANY_HINT: (name: string) => `The search prompts name your company as “${name}”.`,
  SETTINGS_COMPANY_HINT_EMPTY: 'Add it so the search prompts can name your company.',
  SETTINGS_SAVED: 'Saved.',
  SETTINGS_STORAGE_TEXT: (email: string) =>
    `Your partners and markets are spreadsheets in your Google Drive, in the folder PartnerStandard / PartnerStandard Desk, reached through the Google account ${email}.`,
  SETTINGS_STORAGE_TEST: 'Test account: your partners and markets live in the server’s memory, so there’s nothing to connect.',
  SETTINGS_RECONNECT_NOTE: 'Reconnect when the app says it lost access to your Drive. Google asks for your permission again.',
  SETTINGS_ALSO_SIGNS_OUT: 'This also signs you out of the other PartnerStandard tools.',
  SETTINGS_DELETE: 'Delete account',
  SETTINGS_DELETE_TEXT:
    'This deletes your account, your company name, your list of files, your CRM connection with its key, your API keys, connected agents and webhooks, and signs you out. '
    + 'Every link you shared stops working. Your spreadsheets stay in your Google Drive, and nothing in the CRM changes. This can’t be undone.',
  SETTINGS_DELETE_LABEL: 'Type DELETE to confirm',
  SETTINGS_DELETE_BUTTON: 'Delete my account',
  SETTINGS_DELETE_TYPE: 'Type DELETE to confirm.',
  // A company server's members and invites (plan 15, task 6).
  MEMBERS_TITLE: 'Members',
  MEMBERS_HINT: 'Everyone here sees and works on the same partners. Admins add and remove people.',
  MEMBERS_YOU: 'you',
  MEMBERS_ROLE_LABEL: 'Role',
  MEMBERS_ROLES: { admin: 'Admin', partnerManager: 'Partner manager', viewer: 'Viewer' } as Record<'admin' | 'partnerManager' | 'viewer', string>,
  MEMBERS_ROLE_TEXT: {
    admin: 'Everything, plus members, invites and the company’s settings.',
    partnerManager: 'All partner work, and their own agents, keys and webhooks.',
    viewer: 'Reads everything and changes nothing.',
  } as Record<'admin' | 'partnerManager' | 'viewer', string>,
  MEMBERS_REMOVE: 'Remove',
  MEMBERS_REMOVE_TITLE: (name: string) => `Remove ${name}?`,
  MEMBERS_REMOVE_TEXT: 'They are signed out at once, and their agents, API keys and webhooks stop. Their name stays on what they changed.',
  MEMBERS_LAST_ADMIN: 'The company needs at least one admin. Make someone else an admin first.',
  MEMBER_GONE: 'This person is no longer a member. Reload the page.',
  MEMBERS_ROLE_SAVED: (name: string, role: string) => `${name}’s role is now ${role}.`,
  INVITE_TITLE: 'Invite someone',
  INVITE_EMAIL_LABEL: 'Email',
  INVITE_SEND: 'Send invite',
  INVITE_SENT: (email: string) => `${email} is invited for 7 days. The invite email is on its way.`,
  INVITE_NOT_SENT: (email: string) => `${email} is invited, but the invite email couldn’t be sent. They can ask for a link on the sign-in page.`,
  INVITE_NO_MAIL: 'Invites go out by email, and this server has no mail settings yet. The address can still ask for a link on the sign-in page once mail is set up.',
  INVITE_EMAIL_BAD: 'Enter one email address.',
  INVITE_ALREADY_MEMBER: 'This person is already a member. Change their role above instead.',
  INVITE_GONE: 'This invite is no longer open. Reload the page.',
  INVITES_OPEN: 'Open invites',
  INVITES_NONE: 'No open invites.',
  INVITE_UNTIL: (date: string) => `until ${date}`,
  INVITE_CANCEL: 'Cancel invite',
  // A company server's trash (plan 16).
  TRASH_TITLE: 'Trash',
  TRASH_HINT: 'What people deleted stays here. Bring it back with Restore. Its old links stay off: send new ones.',
  TRASH_NONE: 'Nothing in the trash.',
  TRASH_KIND: { businessCase: 'Business case', map: 'MAP', program: 'Program' } as Record<'businessCase' | 'map' | 'program', string>,
  TRASH_DELETED_ON: (date: string) => `deleted ${date}`,
  TRASH_RESTORE: 'Restore',
  TRASH_RESTORED: (name: string) => `${name} is back.`,
  TRASH_GONE: 'This is no longer in the trash. Reload the page.',
  TRASH_UNREADABLE: 'This file can’t be read, so it can’t come back.',
  TRASH_UNREADABLE_NAME: 'A file that can’t be read',
  TRASH_TAKEN: 'This is back already. Reload the page.',
  TRASH_CANT_CHECK: 'Partners can’t be read right now, so this can’t be checked. Try again in a moment.',
  // A company server's version and the update notice, for its admins (plan 17).
  VERSION_TITLE: 'Version',
  VERSION_RUNNING: (version: string) => `This server runs PartnerStandard Desk ${version}.`,
  UPDATE_AVAILABLE: (version: string) => `Update available: ${version}.`,
  UPDATE_WHATS_NEW: 'What’s new',
  UPDATE_HOW: 'How to update',
  VIEWER_LINE: 'You’re a viewer: you can read everything here, and change nothing. An admin can change your role.',
  VIEWER_READ_ONLY: 'You’re a viewer, so you can’t change this. An admin can change your role.',
  SETTINGS_ADMIN_ONLY: 'Only an admin changes this.',
  /** A company server's last admin (plan 15): the company always keeps one. */
  DELETE_ACCOUNT_LAST_ADMIN: 'You are the company’s last admin. Make someone else an admin first, then delete your account.',
  SETTINGS_WRONG: 'Something went wrong. Try again.',
  NEEDS_ATTENTION_TITLE: 'Some of this market’s sheet needs attention',
  NEEDS_ATTENTION_TEXT: 'The app leaves these rows alone. Fix them in the sheet, then reload this page.',
  ISSUE_WHERE: (tab: string, row: number) => `${tab} tab, row ${row}`,
  ISSUE_MISSING_ROW: (tab: string) => `${tab} tab: a row is missing`,
  NEEDS_ATTENTION_HINT: (messages: string) => `Needs attention: ${messages}`,
  DANGLING_VALUE_POINT: 'A value point it uses was deleted',
  DANGLING_CALL: 'The call it names was deleted',
  CHECK_AGAIN: 'Check again',
  CHECKED: 'Checked',
  CHECKED_NAMED: (what: string) => `Checked: ${what}`,
  MARKED_CHECKED: 'Marked as checked',
  /** The Pipeline tab. */
  PIPELINE_TEXT: 'Every partner in this market, by step. Open one to check it, call it and qualify it.',
  FIND_WITH_AI: 'Find partners with AI',
  IMPORT_AI_RESULTS: 'Import AI results',
  SHOW_CLOSED: 'Show closed',
  CLOSED_HIDDEN: (count: number) => `${count} closed hidden`,
  FILTER_HYPOTHESIS: 'Partner hypothesis',
  ALL_HYPOTHESES: 'All partner hypotheses',
  NO_HYPOTHESIS_FILTER: 'No hypothesis',
  UNTITLED_HYPOTHESIS: 'Untitled hypothesis',
  NEW_PARTNER: 'New partner',
  PIPELINE_EMPTY: 'No partners yet. Add the companies you know, or find more with the search prompt on the Market hypothesis tab.',
  MAP_AGREED: 'MAP agreed',
  WAITING_ON_MAP: 'Waiting on MAP',
  /** The Market hypothesis tab. */
  MARKET_HYPOTHESIS_TEXT: 'Which market, and why partners will sell here. Calls with partners test it.',
  MARKET_OR_PARTNER_HYPOTHESIS: 'Market or partner hypothesis?',
  STATEMENT_HINT: 'In [market], companies of kind [X] will [resell / implement] [product] because [reason].',
  EXPECTED_PARTNERS_PLACEHOLDER: 'How many partners do you expect to find?',
  WHOLE_NUMBER: 'Use a whole number, or leave it empty',
  STATUS_TITLE: 'Status',
  STATUS_TEXT: 'Where the market hypothesis stands after the calls so far.',
  STATUS_HINT: 'Validated once the calls back the market hypothesis; invalidated when they don’t.',
  FIND_WITH_AI_TEXT:
    'A prompt built from this market hypothesis, for ChatGPT, Claude or Gemini. It lists your partners of this type so they are left out. Import the answer on the Pipeline tab.',
  MARKET_HYPOTHESIS_UPDATED: 'Market hypothesis updated',
  STATUS_CHANGED: 'Status changed',
  /** The Market fields' names on screen: the sheet's, with "partners" for "candidates". */
  MARKET_FIELD_LABELS: {
    marketName: 'Market',
    partnerType: 'Partner type',
    ourProduct: 'Our product',
    ourTargetCustomers: 'Our target customers',
    whyPartnerRoute: 'Why the partner route works',
    mustHaves: 'Must-haves',
    howMarketBuys: 'How the market buys',
    howMarketBuysNote: 'How the market buys: note',
    statement: 'Statement',
    expectedCandidates: 'Expected partners',
    status: 'Status',
    statusNote: 'Status note',
  },
  /** The Value proposition tab. */
  VALUE_TEXT: 'What partners get from selling your product. Each point starts as an assumption; calls confirm it or drop it.',
  VALUE_LEARN_MORE: 'Partner value proposition',
  VALUE_KIND_HELP: {
    margin_or_fees: 'What partners earn on each sale: margin, referral or service fees.',
    services_revenue: 'Work they can bill around your product: rollout, support, managed services.',
    portfolio: 'How your product completes what they already sell.',
    non_financial: 'Other gains: happier customers, fewer support calls, a new skill.',
  },
  VALUE_POINT: 'Value point',
  VALUE_STATE: 'State',
  EVIDENCE: 'Evidence',
  VALUE_EVIDENCE_PLACEHOLDER: 'Evidence: which calls confirmed it?',
  DELETE_VALUE_POINT: 'Delete value point',
  NO_VALUE_POINTS: 'No value points yet.',
  ADD_VALUE_POINT: 'Add value point',
  NEW_VALUE_POINT: 'New value point',
  VALUE_POINT_PLACEHOLDER: 'e.g. A monthly fee they can bill',
  ENTER_TO_ADD: 'Enter to add · Esc to close',
  VALUE_POINT_ADDED: 'Value point added',
  VALUE_POINT_UPDATED: 'Value point updated',
  VALUE_POINT_DELETED: 'Value point deleted',
  /** The Partner hypotheses tab and the hypothesis editor. */
  HYPOTHESES_TEXT:
    'Who to look for, and why the partnership works for both sides. It grows before, during and after your calls, and is the profile for finding more companies like them.',
  HYPOTHESES_EMPTY: 'No partner hypotheses yet. Write one from a partner’s discovery call, or add one here.',
  THEIR_SIDE: 'Their side',
  OUR_SIDE: 'Our side',
  VALUE_POINTS: 'Value points',
  COMPANIES_LIKE: 'Companies like this one',
  LINKED_PARTNERS: 'Linked partners',
  NOT_WRITTEN: 'Not written yet.',
  EVIDENCE_LINE: (text: string) => `Evidence: ${text}`,
  NO_EVIDENCE: 'No evidence yet: an assumption to test with the partner.',
  NONE_PICKED: 'None picked yet.',
  NO_LINKED_PARTNERS: 'None yet. Link partners on their page.',
  ADD_HYPOTHESIS: 'Add hypothesis',
  NEW_HYPOTHESIS: 'New partner hypothesis',
  HYPOTHESIS_NAME_PLACEHOLDER: 'A short name, e.g. Mid-size IT security resellers',
  EDIT: 'Edit',
  EDIT_NAMED: (name: string) => `Edit ${name}`,
  HYPOTHESIS_ADDED: 'Partner hypothesis added',
  HYPOTHESIS_UPDATED: 'Partner hypothesis updated',
  HYPOTHESIS_EDITOR: 'Partner hypothesis editor',
  STATUS: 'Status',
  EVIDENCE_WHICH_CALL: 'Evidence: which call backs it up?',
  EVIDENCE_FOR_SIDE: (side: 'their' | 'our') => `Evidence for ${side} side`,
  VALUE_POINTS_MATTER: 'Value points that matter most',
  UP_TO_FOUR: 'Up to four, from the Value proposition tab.',
  NO_VALUE_POINTS_YET: 'No value points yet. Add them on the Value proposition tab.',
  DELETED_VALUE_POINT: 'A deleted value point',
  PICK_FEWER: 'Pick the three or four that matter most',
  LOOKALIKE_PLACEHOLDER: 'What the companies to look for have in common: business model, customers, size, region, how they sell.',
  CALL_NOTES: 'Call notes',
  USE_AS_EVIDENCE_FOR: 'Use as evidence for',
  USE_AS_EVIDENCE: 'Use as evidence',
  USE_AS_EVIDENCE_NAMED: (title: string) => `Use as evidence: ${title}`,
  NO_CALL_NOTES: 'No call notes yet. Log a call on the partner’s page.',
  HYPOTHESIS_GONE: 'This partner hypothesis isn’t in the market any more.',
  DONE: 'Done',
  /** The Changes tab and the change-log offer. */
  CHANGES_TEXT:
    'How your thinking moved, newest first. After a call, editing the market hypothesis, a value point or a partner hypothesis asks what changed and why.',
  CHANGES_EMPTY: 'No changes logged yet.',
  SHOW: 'Show',
  ALL: 'All',
  CHANGE_FILTERS: { market: 'Market hypothesis', value_point: 'Value points', hypothesis: 'Partner hypotheses' },
  NO_CHANGES_ABOUT: (what: string) => `No changes about ${what} yet.`,
  WHAT_CHANGED: 'What changed',
  AFTER_THE_CALL: (call: string) => `After the call: ${call}`,
  DELETE_CHANGE: 'Delete change',
  CHANGE_UPDATED: 'Change updated',
  CHANGE_DELETED: 'Change deleted',
  SINCE_DELETED: 'Since deleted',
  DELETED_PARTNER: 'A deleted partner',
  CHANGE_LOG_TITLE: 'What changed and why?',
  CHANGE_LOG_ABOUT: 'About',
  CHANGE_LOG_TEXT: 'A line for the Changes tab, so you can see later how the thinking moved.',
  CHANGE_LOG_PLACEHOLDER: 'e.g. Partners want monthly fees, not a one-off margin',
  FIELD_CALL: 'Call',
  NO_CALL: 'No call',
  SAVE: 'Save',
  CHANGE_LOGGED: 'Change logged',
  /** The Exclusions panel. */
  EXCLUSIONS_TEXT: 'Companies to leave out of this market’s searches and imports. Partners already in this market are left out anyway.',
  ADD_COMPANY: 'Add company',
  IMPORT_FROM_MARKET: 'Import from another market',
  NEW_EXCLUSION: 'New exclusion',
  EXCLUSION_REASON_PLACEHOLDER: 'e.g. Existing partner',
  IMPORT_EXCLUSIONS_TEXT: 'Adds that market’s Exclusions, reasons included. Companies already here are skipped.',
  IMPORT: 'Import',
  IMPORTING: 'Importing…',
  EXCLUSIONS_IMPORTED: (added: number, already: number) =>
    `${added} ${added === 1 ? 'company' : 'companies'} added, ${already} already there`,
  NOTHING_IMPORTED: 'Nothing was added. Try importing again.',
  PARTLY_IMPORTED: (added: number, total: number) => `${added} of ${total} added. The rest weren’t added. Try importing them again.`,
  NO_EXCLUSIONS: 'No companies excluded yet.',
  EXCLUSION_ADDED: 'Exclusion added',
  EXCLUSION_REMOVED: 'Exclusion removed',
  /**
   * The search prompt and *Import AI results*. The Recruitment app's words, with "partner" for "candidate".
   */
  COPY_SEARCH_PROMPT: 'Copy search prompt',
  DOWNLOAD: 'Download',
  HYPOTHESIS_SEARCH_TEXT: 'Find companies like these with AI. The prompt includes the linked partners as examples.',
  IMPORT_AI_TEXT: 'Paste the table your AI assistant returned for the search prompt, or upload it as a CSV file. You choose what to add.',
  RESULTS_FOR: 'Results for',
  RESULTS_FOR_MARKET: 'Market hypothesis',
  PASTE_TABLE: 'Paste the AI’s table',
  PASTE_TABLE_PLACEHOLDER: '| Company | Website | Country | … |',
  UPLOAD_CSV: 'Or upload a .csv file',
  SHOW_PREVIEW: 'Show preview',
  FILE_TOO_BIG: 'This file is larger than 2 MB. Upload a smaller file, or paste the table instead.',
  FILE_UNREADABLE: 'We couldn’t read this file. Paste the table instead.',
  PREVIEW: 'Preview',
  IMPORT_ROW: (company: string) => `Import ${company}`,
  TICKED: (ticked: number, rows: number) => `${ticked} of ${rows} ticked.`,
  NO_NAME_LEFT_OUT: (count: number) => `${count} ${count === 1 ? 'row' : 'rows'} without a company name left out.`,
  ROW_IN_TABLE: 'already in this table',
  ROW_IN_MARKET: 'already in this market',
  ROW_EXISTING: 'already a partner: adds this market',
  /** A partner of this type who is already signed. `typeLabel` is the partner type's label. The row starts unticked. */
  ROW_ALREADY_SIGNED: (typeLabel: string) => `Already a signed ${typeNoun(typeLabel)}`,
  /** A closed partner of this type. No date: a section keeps no closed date. `how` is Not now or No. */
  ROW_CLOSED: (company: string, typeLabel: string, how: string) =>
    `You closed ${company} as ${typeWithArticle(typeLabel)} (${how}).`,
  /** The company already has another partner type. Both type labels are as PARTNER_TYPE_LABELS has them. */
  ROW_OTHER_TYPE: (company: string, existingType: string, addedType: string) =>
    `${company} is already your ${typeNoun(existingType)}. This adds ${company} as ${typeWithArticle(addedType)}.`,
  /** A first partner of the new market that is already a signed partner of its type: it is not added there. */
  FIRST_PARTNER_ALREADY_SIGNED: (typeLabel: string) => `Already a signed ${typeNoun(typeLabel)}. It won’t be added here.`,
  ROW_EXCLUDED: (reason: string) => (reason ? `excluded: ${reason}` : 'excluded'),
  /** The import's button: what it does, as new partners and as this market added to partners the book has. */
  ADD_IMPORTED: (added: number, linked: number) => {
    const partners = `${added} ${added === 1 ? 'partner' : 'partners'}`;
    if (linked === 0) return `Add ${partners}`;
    if (added === 0) return `Add this market to ${linked} ${linked === 1 ? 'partner' : 'partners'}`;
    return `Add ${partners} and add this market to ${linked}`;
  },
  ADDING_KEEP_OPEN: 'Adding… Keep this page open.',
  IMPORT_NOTHING_TICKED: 'Tick at least one row to add.',
  IMPORT_TOO_MANY: 'That is more than one import can add. Untick some rows and add these, then import the rest.',
  IMPORTED: (added: number, linked: number) => {
    const partners = `${added} ${added === 1 ? 'partner' : 'partners'} added`;
    const market = `this market added to ${linked} ${linked === 1 ? 'partner' : 'partners'}`;
    if (linked === 0) return partners;
    if (added === 0) return market.charAt(0).toUpperCase() + market.slice(1);
    return `${partners}, and ${market}`;
  },
  IMPORT_REFUSED: 'Nothing was added.',
  IMPORT_REFUSED_AT: (company: string) => `Nothing was added: ${company} couldn’t be added.`,
  IMPORT_OUTCOME_UNKNOWN: 'Some of this import may be in the market. Reload the page and check it before you import again.',
  RELOAD: 'Reload',
  /** The sidebar's Programs group and link, and the Programs page's title. */
  NAV_PROGRAMS: 'Programs',
  NAV_COMPANY_FACTS: 'Company facts',
  NAV_ADD_PROGRAM: 'Add a program',
  /** Strategy's Operating models (plan operating-models, Task 6): the sidebar link, the list's and a model's page. */
  NAV_OPERATING_MODELS: 'Operating models',
  OPERATING_MODELS_SUBTITLE: 'How each kind of partner works with you, from PartnerStandard’s method. Each plan and review of a partner starts from its model.',
  OPERATING_MODEL_NAME: (title: string) => `${title} operating model`,
  OPERATING_MODEL_TOP: (shortName: string) =>
    `This is PartnerStandard’s operating model for ${shortName}s. Each plan and review of a ${shortName.toLowerCase()} starts from it. You change a plan or a review on the partner.`,
  OM_ALL: 'All operating models',
  OM_TYPES: 'Partner types',
  OM_PURPOSE: 'What it is for',
  OM_WHO: 'Who does what',
  OM_OUR_SIDE: 'Our side',
  OM_PARTNER_SIDE: 'The partner’s side',
  OM_STARTERS: 'The starter plan',
  OM_STARTERS_TEXT: 'Suggested on the partner’s MAP, by stage. One click adds one. Expansion and Exit use the starters every partner gets.',
  OM_MILESTONES: 'First milestones',
  OM_SCORECARD_TEXT: 'Shown first in each review of these partners, before the deal and money numbers every review has.',
  OM_SHARE: 'Worked out from the two numbers. Not typed.',
  OM_REVIEW_ASKS: 'What the review asks',
  OM_DEAL_FLOW: 'Who leads each deal stage',
  OM_DEAL_FLOW_TEXT: 'You agree it with each partner on its Deals.',
  /** A program step's line under its heading: the program's partners follow the model of their category. */
  PROGRAM_FOLLOWS_MODEL: (title: string) => `Partners in this program follow the ${title} operating model.`,
  /** A partner's Markets card, for a type no market can have (technology, data, integration, marketing and Other). */
  MARKETS_FOR_CHANNEL_SERVICE: 'Markets are for channel and service partners.',
  /** Business cases (plan 7, spec 5.1, 5.5, 6): the sidebar group and link, and the Business cases page's title. */
  NAV_BUSINESS_CASES: 'Business cases',
  /** A partner type named the way a case's header and card name it: "Acme as reseller", "Acme as OEM partner". */
  PARTNER_AS_TYPE: (company: string, typeLabel: string) => `${company} as ${typeNoun(typeLabel)}`,
  CASES_PAGE_SUBTITLE: 'What a partner earns with you and what you get, over five years. One case for each idea you talk through.',
  CASES_EMPTY_TITLE: 'No business cases yet',
  CASES_EMPTY_TEXT:
    'A business case shows on one page what a partner earns with you and what you get from it over five years. Make one before you agree terms, and share the partner’s side with them.',
  NEW_CASE: 'New case',
  NEW_CASE_TEXT: 'Pick the partner and its type. The case starts from Company facts and the program of that type.',
  NEW_CASE_NO_PARTNERS: 'Add a partner first. A case is for one partner type.',
  FIELD_CASE_PARTNER: 'Partner',
  FIELD_CASE_PROGRAM: 'Program',
  NEW_CASE_ACTION: 'Make the case',
  NEW_CASE_MAKING: 'Making…',
  /** The filter on the Business cases page. */
  CASES_FILTER: 'Partner type',
  CASES_FILTER_ALL: 'All partner types',
  /** The Business case area on a partner type's tab. */
  CASE_AREA_TITLE: 'Business case',
  CASE_AREA_TEXT: 'What the partner earns and what you get, over five years. A case keeps its numbers until you update it.',
  CASE_AREA_EMPTY: 'No case yet for this partner type.',
  CASE_AREA_LOADING: 'Loading the cases',
  /** The deals a partner type works on with us, on its page (the deals list's spec). */
  DEALS_AREA_TITLE: 'Deals we work on together',
  DEALS_AREA_EMPTY: 'No deals yet. Add the first one you work on together.',
  /** Under the section's title: the people of this company whose personal link opens See all shared deals now. */
  DEALS_SEEN_BY: (names: string[]) => {
    if (names.length === 0) return '';
    if (names.length === 1) return `${names[0]} can see this list on their own page.`;
    const listed = `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `${listed} can see this list on their own pages.`;
  },
  /** Beside DEALS_SEEN_BY: where the company changes it (the People section, the Access button). */
  DEALS_SEEN_WHERE: `You change this under ${PEOPLE_TITLE}, with ${CHANGE_PEOPLE_BUTTON} and ${ACCESS_BUTTON}.`,
  /** The Deals file can't be found (a partner's page and Deals): the way back is a new, empty list. */
  DEALS_PROBLEM_GONE: 'Your deals file is missing',
  DEALS_PROBLEM_GONE_TEXT:
    'We can’t find your deals file. It may have been moved to the trash. If you restore it from the trash in Google Drive, reload this page. Or start a new deals file: the list then starts empty.',
  START_NEW_DEALS_FILE: 'Start a new Deals file',
  STARTING_NEW_DEALS_FILE: 'Starting…',
  DEALS_AREA_LOADING: 'Loading the deals',
  ADD_DEAL: 'Add deal',
  DEAL_FIELD_CUSTOMER: 'Customer',
  DEAL_FIELD_WEBSITE: 'Customer website',
  DEAL_FIELD_NAME: 'Deal',
  DEAL_FIELD_VALUE: 'Value',
  DEAL_FIELD_STATUS: 'Status',
  /** The row's one control for where a deal stands: its four stages, then Won and Lost. */
  DEAL_FIELD_STAGE: 'Stage',
  /** Beside an open deal's stage; the day is "3 Dec 2026". */
  DEAL_STAGE_SINCE: (day: string) => `since ${day}`,
  DEAL_LAST_UPDATED_BY: (name: string) => `Last updated by ${name}.`,
  DEAL_FIELD_CLOSED_ON: 'Closed on',
  DEAL_FIELD_BROUGHT_BY: 'Brought by',
  DEAL_FIELD_OUR_OWNER: 'Our owner',
  DEAL_FIELD_PARTNER_OWNER: 'Partner’s owner',
  DEAL_FIELD_NEXT_STEP: 'Next step',
  /**
   * The deal-flow agreement atop a partner's Deals section (operating models, point 12): its title, the help line under its
   * four stages, a stage nobody is set for, the line when none is, Edit's name, and each of its four choices' names.
   */
  DEAL_FLOW_TITLE: (partner: string) => `How we work deals with ${partner}`,
  DEAL_FLOW_TEXT: 'Who leads each stage of a deal with this partner. Closing goes with Negotiation. A deal handled differently is changed on its row.',
  DEAL_FLOW_NOT_SET: 'Not set',
  DEAL_FLOW_NONE: 'Nothing agreed yet.',
  DEAL_FLOW_EDIT: 'Edit the deal flow',
  DEAL_FLOW_STAGE: (stage: string) => `Who leads ${stage}`,
  /** An open deal's own field for the agreement's lead of its stage: "As agreed (…)" first, then the three leads. */
  DEAL_FIELD_LEAD: 'Who leads this stage',
  DEAL_LEAD_AS_AGREED: (lead: string | null) => (lead ? `As agreed (${lead})` : 'As agreed (not set)'),
  /** Beside a deal's lead that differs from the agreement's for its stage, and after it where it is read. */
  DEAL_LEAD_CHANGED: 'changed for this deal',
  DEAL_LEAD_SHOWN: (lead: string, changed: boolean) => (changed ? `${lead} · ${COPY.DEAL_LEAD_CHANGED}` : lead),
  /** A card's last line on the Deals board: "since 3 Dec · Together"; `since` is the day. */
  DEAL_CARD_SINCE_LEAD: (since: string, lead: string) => `${COPY.DEAL_STAGE_SINCE(since)} · ${lead}`,
  /** Partner's owner when it names nobody, or someone no longer among the partner's people. */
  DEAL_NOBODY: 'Nobody',
  DEAL_REMOVE_TITLE: 'Remove this deal?',
  DEAL_REMOVE_TEXT: 'A lost deal is better set to Lost, so it stays on the list.',
  /**
   * Remove on a deal from the connected CRM asks every time what happens there (the owner, 2026-11-29): neither answer
   * is picked for the person. `deal`: its name, else its customer.
   */
  REMOVE_CRM_TITLE: (deal: string) => `Remove ${deal} from PartnerStandard Desk?`,
  /** Only for a deal Desk added to the CRM (a made row of the CRM tab has its id). */
  REMOVE_CRM_MADE: (crm: string) => `PartnerStandard Desk added this deal to ${crm}.`,
  REMOVE_CRM_TRASH: (crm: string, bin: string) => `Deleting moves it to ${crm}’s ${bin}.`,
  REMOVE_CRM_DELETE: (crm: string) => `Also delete it in ${crm}`,
  REMOVE_CRM_KEEP: (crm: string) => `Keep it in ${crm}, without a partner`,
  /** The Deals page, every deal of every partner (the deals list's spec). */
  NAV_DEALS: 'Deals',
  DEALS_SUBTITLE: 'The deals you work on together with your partners. Open ones come first.',
  DEALS_CRM_NOTE: 'If you also keep these deals in a CRM, this list is a second record until the two are joined through the API or a connection.',
  DEALS_EMPTY: 'No deals yet. You add a deal on a partner, under Deals we work on together.',
  DEALS_FILTER: 'Show deals',
  DEALS_LIST: 'Deals',
  /** [builder's call] The line for a filter with no deals. Costs if wrong: one copy line to reword. */
  DEALS_FILTER_EMPTY: (status: string) => `No ${status.toLowerCase()} deals.`,
  DEALS_REMOVED_PARTNER: 'Removed partner',
  /** Answering a registration on the Deals page (Accept, Decline), the list of the declined ones and the answer view. */
  REGISTRATIONS_WAITING: 'Waiting for your answer',
  DEALS_FILTER_DECLINED: 'Declined',
  /** [builder's call] The line for the Declined filter with nothing in it. Costs if wrong: one copy line to reword. */
  REGISTRATIONS_DECLINED_EMPTY: 'No declined registrations.',
  REGISTERED_BY: (name: string, date: string) => `Registered by ${name} on ${date}`,
  REGISTERED_BY_GONE: (date: string) => `Registered on ${date} by someone no longer in People`,
  REGISTRATION_WORK: (text: string) => `What they have done so far: ${text}`,
  REGISTRATION_ACCEPT: 'Accept',
  REGISTRATION_DECLINE: 'Decline',
  REGISTRATION_ANSWER_TITLE: (customer: string) => `Registration of ${customer}`,
  REGISTRATION_SAME_CUSTOMER: 'Other deals and registrations with this customer',
  REGISTRATION_NO_SAME_CUSTOMER: 'No other deal or registration with this customer.',
  /** One line of that list: what the claim is, before its state. */
  REGISTRATION_KIND_DEAL: 'Deal',
  REGISTRATION_KIND_REGISTRATION: 'Registration',
  REGISTRATION_RULE: (rule: string) => `Your rule: ${rule}`,
  REGISTRATION_PIPELINE: 'PartnerStandard Desk can’t see your own sales pipeline. Check it for this customer before you accept, until a CRM is connected.',
  REGISTRATION_REASON_LABEL: 'Reason',
  REGISTRATION_NOTE_LABEL: 'Add a line (optional)',
  REGISTRATION_ACCEPTED: (customer: string, until: string) => `Accepted. ${customer} is on the list, protected until ${until}.`,
  /** The accepted registration came back without its protection date (never expected). */
  REGISTRATION_ACCEPTED_PLAIN: 'Accepted.',
  REGISTRATION_DECLINED: (name: string) => `Declined. ${name} sees the reason.`,
  /** The person who registered is no longer in People: nobody is told. */
  REGISTRATION_DECLINED_GONE: 'Declined.',
  DECLINED_ON: (date: string) => `Declined on ${date}`,
  REGISTRATION_NO_MAIL: (name: string) => `Email isn’t set up, so ${name} sees your answer only on their page.`,
  /**
   * The answer while a CRM is connected (part 2): in place of REGISTRATION_PIPELINE, what the CRM has at the customer's
   * website (its open deals, each with its partner), then how the accept gets there: a new deal, or a link to one.
   */
  REGISTRATION_CRM_TITLE: (crm: string) => `In ${crm}`,
  /** No website, or a free mail one: nothing is looked up. */
  REGISTRATION_CRM_NO_WEBSITE: (crm: string) => `This registration has no company website to look up in ${crm}.`,
  REGISTRATION_CRM_NONE: (crm: string) => `${crm} has no company with this website.`,
  REGISTRATION_CRM_NO_DEALS: (crm: string, company: string) => `${company} is in ${crm}, with no open deal.`,
  /** A CRM deal's partner, as one of its lines says it; the earlier deals' rows say it the same way. */
  REGISTRATION_CRM_NO_PARTNER: 'No partner yet',
  REGISTRATION_CRM_THIS: 'Names this partner',
  REGISTRATION_CRM_ON_LIST: 'Already on your list',
  REGISTRATION_CRM_OTHER: (partner: string) => `Names ${partner} as partner, so it can’t be linked here.`,
  REGISTRATION_ACCEPT_HOW: 'When you accept',
  REGISTRATION_CRM_CREATE: (crm: string) => `Create the deal in ${crm}`,
  REGISTRATION_CRM_CREATE_HINT: (crm: string) =>
    `At the stage matched to Registered. The customer and the partner are added to ${crm} when they aren’t there yet.`,
  REGISTRATION_CRM_LINK: (crm: string, deal: string) => `Link to ${deal} in ${crm}`,
  /** Rows of a file the deals screens can't read, in the look of the market's and the MAP's notes. */
  DEALS_SHEET_ISSUES: 'Some of the Deals sheet needs attention',
  PARTNERS_SHEET_ISSUES: 'Some of the Partners sheet needs attention',
  /** Paste a table of deals (the deals list's spec): the button, the dialog and what it says. */
  DEALS_PASTE: 'Paste a table',
  DEALS_IMPORT_TITLE: 'Paste a table of deals',
  DEALS_IMPORT_HELP: 'One row per deal. The first row names the columns: Customer, Customer website, Deal, Value, Status, Closed on, Brought by, Our owner, Next step. Only Customer is needed. A won or lost deal also needs a date in Closed on.',
  DEALS_IMPORT_NO_COLUMNS: 'We couldn’t find the columns. The first row has to name them, and one of them has to be Customer.',
  DEALS_IMPORT_PASTE: 'Paste the table',
  DEALS_IMPORT_PLACEHOLDER: 'Customer, Deal, Value, Status',
  DEALS_IMPORT_NEW: 'New',
  DEALS_IMPORT_SAME: 'Already on the list',
  /** [builder's call] The partner import's "already in this table" is a fragment after a name: a deal row gets a sentence. */
  DEAL_IMPORT_TWICE: 'The same deal is in this table twice.',
  DEALS_IMPORT_ADD: (count: number) => `Add ${count} ${count === 1 ? 'deal' : 'deals'}`,
  DEALS_IMPORT_TOO_MANY_ROWS: (max: number) => `More than ${max} rows. Paste fewer at a time.`,
  DEALS_IMPORTED: (count: number) => `${count} ${count === 1 ? 'deal' : 'deals'} added.`,
  CASE_MADE: (date: string) => `Made ${date}`,
  CASE_MADE_IN_STAGE: (date: string, stage: string) => `Made ${date}, in ${stage}`,
  CASE_NUMBERS: (partner: string, earns: string, net: string) => `Over five years: ${partner} earns ${earns}, and your net value is ${net}.`,
  CASE_NUMBERS_UNAVAILABLE: 'The numbers can’t be shown right now.',
  /** A case's card on the Business cases page. */
  CASE_GO_TO_PARTNER: (company: string) => `Go to ${company}`,
  CASE_COPY: 'Copy',
  /** A copied case's title (owner, 2026-10-30), cut to 80 characters; the person can rename it. */
  CASE_COPY_OF: (title: string) => `Copy of ${title}`,
  CASE_COPY_NAMED: (title: string, heading: string) => `Copy ${title}, ${heading}`,
  CASE_DELETE: 'Delete case',
  CASE_DELETE_NAMED: (title: string, heading: string) => `Delete ${title}, ${heading}`,
  CASE_DELETE_TITLE: (title: string) => `Delete ${title}?`,
  CASE_DELETE_TEXT: (title: string) =>
    `${title} goes to the trash in your Google Drive. You can restore it from there. Its share link stops working.`,
  /** The case page's way back to its partner. */
  CASE_BACK_TO: (company: string) => `Back to ${company}`,
  CASE_BACK_TO_CASES: 'Back to Business cases',
  /** Removing a partner type that has business cases (spec 5.5): the count, then the two choices. */
  REMOVE_TYPE_CASES: (company: string, typeLabel: string, count: number) =>
    `${company} has ${count === 1 ? '1 business case' : `${count} business cases`} as ${typeWithArticle(typeLabel)}.`,
  CLOSE_KEEPS_EVERYTHING: 'To stop working with a partner, close it or exit it. That keeps everything.',
  /** The company's last partner type, with cases: no undo, since the cases don't come back with it. */
  REMOVE_LAST_TYPE_CASES_TEXT: (company: string) => `This is ${company}’s only partner type, so ${company} and its contacts are removed from Partners too.`,
  CASES_WHAT_HAPPENS: (count: number) => (count === 1 ? 'What happens to the case?' : 'What happens to the cases?'),
  /** The two choices name the file: "the file" for one, "the files" for more (owner, 2026-10-31). `files` counts every file. */
  CASES_TRASH: (files: number) => (files === 1 ? 'Move the file to the Drive trash' : 'Move the files to the Drive trash'),
  CASES_TRASH_HINT: (files: number) => (files === 1 ? 'You can restore the file from there.' : 'You can restore the files from there.'),
  CASES_KEEP: (files: number) => (files === 1 ? 'Keep the file in Drive' : 'Keep the files in Drive'),
  CASES_KEEP_HINT: (files: number) => (files === 1 ? 'PartnerStandard Desk no longer shows the file.' : 'PartnerStandard Desk no longer shows the files.'),
  CASES_LINKS_OFF: (cases: number) => (cases === 1 ? 'Either way, its share link stops working.' : 'Either way, their share links stop working.'),
  /** Start a new Partners file while the company has business cases. */
  NEW_PARTNERS_CASES_TITLE: 'Start a new Partners file?',
  NEW_PARTNERS_CASES_TEXT: (count: number) =>
    `You have ${count === 1 ? '1 business case' : `${count} business cases`}. The new file starts with no partners, so ${count === 1 ? 'the case has' : 'the cases have'} no partner type to belong to.`,
  /**
   * The case page (plan 7, task 6): its tabs' titles, the header's title, the term notes, what changed since, and
   * Update from Company facts and program. The case screens' other words are the Business Case app's, in
   * apps/web/src/cases.
   */
  CASE_OFFER_TAB_TITLE: 'Offer',
  CASE_PARTNER_TAB_TITLE: 'Partner case',
  CASE_OURS_TAB_TITLE: 'Our case',
  /**
   * The Share tab's browser title, which names the PDF the browser saves: the partner's one-pager (also on the
   * partner's page behind the link) and ours. The Business Case app added the partner's name.
   */
  CASE_SHARE_TITLE: 'Business case',
  CASE_SHARE_OURS_TITLE: 'Our case, internal',
  CASE_TITLE_LABEL: 'Title',
  CASE_LOADING: 'Loading the case',
  /** What a case could not take from its program (spec 5.2), on its offer tab. `pref` is the program's name for Preferred. */
  CASE_NOTE_FLAT_FEE: 'The program pays a flat fee for each new customer. A case pays a share of what the customer pays instead, so its rates start at 0%. Set them here.',
  CASE_NOTE_CONTRACT_YEARS: 'The program pays its commission once, on several years of the contract. The case pays it on the first year only. Raise the first-year rate here if you need to.',
  CASE_NOTE_BARS: (pref: string) =>
    `The program’s performance bars aren’t in the case. The rule for becoming ${pref} starts from the first bar counted in deals or revenue, if there is one. Check it here.`,
  CASE_NOTE_PREF_REQ: (pref: string) =>
    `The program asks more of a ${pref} partner than deals or revenue, such as certified people or a business review. The case can’t count that. Pick “From a set year” if that fits better.`,
  /** Fixed by the spec (5.2). */
  CASE_NOTE_NO_PROGRAM: 'No program for this partner type yet. Add one, or fill in the terms here.',
  CASE_NOTE_NO_PROGRAM_TYPE: 'Programs don’t cover this partner type. Pick what it does and fill in the terms here.',
  /** The offer tab, when Company facts or the case's program changed after the case was filled (spec 5.4). */
  CASE_FACTS_CHANGED: (date: string) => `Company facts changed on ${date}, after this case was filled.`,
  CASE_PROGRAM_CHANGED: (date: string) => `Its program changed on ${date}, after this case was filled.`,
  CASE_CHANGED_KEEPS: 'The case keeps its numbers until you update it.',
  /** Update from Company facts and program (spec 5.4): it asks first and names what changes. */
  CASE_UPDATE: 'Update from Company facts and program',
  CASE_UPDATE_TITLE: 'Update from Company facts and program?',
  CASE_UPDATE_TEXT:
    'Fills these in again from Company facts and the program: the currency, customers who renew, the portfolio, what the partner type does, its rates, the level names, the higher level’s conditions and Starts as. Deals, costs and everything in Our case stay.',
  CASE_UPDATE_ACTION: 'Update',
  CASE_UPDATING: 'Updating…',
  /** After an Update: which program it used, or that there is none (Review Focus 1). */
  CASE_UPDATED_FROM: (program: string) => `Updated from Company facts and ${program}.`,
  CASE_UPDATED_NO_PROGRAM: 'Updated from Company facts. There is no program for this partner type.',
  CASE_UPDATED_PROGRAM: 'its program',
  /**
   * Program Designer's screens, words unchanged unless the owner's copy review changed them.
   */
  UNSAVED_CHANGES: 'Unsaved changes',
  LOADING_LATEST: 'Loading the latest…',
  SOMETHING_WRONG: 'Something went wrong. Try again.',
  NOT_SAVED_BECAUSE: (problem: string) => `Not saved: ${problem}`,
  /** A whole-record save refused because the file changed since the screen read it (in the app or by hand in the sheet). */
  CHANGED_SOMEWHERE_ELSE: 'This was changed somewhere else. Reload to see the latest.',
  NOT_KNOWN: 'not known',
  FACTS_TITLE: 'Company facts',
  FACTS_SUBTITLE: 'Shared by all programs of this company',
  FACTS_LOADING: 'Loading Company facts',
  FACTS_COMPANY: 'The company',
  FACTS_COMPANY_HINT: 'Facts that are the same for every partner type.',
  FACTS_NAME: 'Name',
  /** The company name lives in Settings (spec 3): Company facts shows it and links there. */
  FACTS_NAME_IN_SETTINGS: 'Change it in Settings',
  FACTS_CURRENCY: 'Currency',
  FACTS_CUSTOMER: 'A typical customer',
  FACTS_CUSTOMER_HINT: 'Used to work out what partners earn and what a partner customer costs you.',
  FACTS_YEARLY: 'Pays every year',
  FACTS_ONCE: 'Pays once',
  FACTS_ONCE_CAPTION: 'Setup, onboarding, license',
  FACTS_RENEW: 'Customers who renew',
  FACTS_RENEW_UNIT: '% a year',
  /** "A typical customer brings you €79,712 over five years: €6,000 once, then €18,000 a year while they stay." */
  FACTS_CUSTOMER_NOTE: (value: string, once: string, yearly: string) =>
    `A typical customer brings you ${value} over five years: ${once} once, then ${yearly} a year while they stay.`,
  FACTS_DIRECT: 'What selling direct costs you',
  FACTS_DIRECT_HINT: 'Your own sales and marketing compared with your revenue, renewals included. Leave it empty if you don’t know; the cost check still runs.',
  FACTS_SPEND: 'Sales and marketing, last year',
  FACTS_SPEND_CAPTION: 'People, campaigns, events and tools',
  FACTS_REVENUE: 'Revenue, last year',
  /** "Selling direct costs you €0.40 of every €1 you bring in." */
  FACTS_DIRECT_NOTE: (ratio: string, one: string) => `Selling direct costs you ${ratio} of every ${one} you bring in.`,
  FACTS_DIRECT_UNKNOWN: 'Fill in both to compare partners with selling direct.',
  /** Money and the Program Sheet when Company facts has no typical customer yet (Program Designer's words; Review Focus 4). */
  PROGRAM_CUSTOMER_UNKNOWN: 'Fill in what a typical customer pays under Company facts to see what partners cost you.',
  /** Money and the Program Sheet when Company facts has no sales and marketing or revenue (Review Focus 4). */
  PROGRAM_DIRECT_UNKNOWN: 'Company facts has no sales and marketing or revenue for last year. Fill in both to compare partners with selling direct.',
  FACTS_DEALS: 'Deal registration',
  FACTS_DEALS_HINT: 'The same for every program, because partners of different types can chase the same customer. Filled in with PartnerStandard’s recommended defaults.',
  FACTS_PROTECT: 'A registered deal is protected',
  FACTS_EXTEND: 'Extension while working on it',
  FACTS_EXTEND_CAPTION: 'Once, with proof of activity',
  FACTS_ANSWER: 'You answer within',
  UNIT_DAYS: 'days',
  UNIT_HOURS: 'hours',
  FACTS_CONFLICT: 'When two register the same customer',
  FACTS_CONFLICT_FIRST: 'First to register wins, with proof of work',
  FACTS_CONFLICT_CASE: 'You decide, case by case',
  FACTS_PAID_IN_FULL: 'Partner paid in full if your own team closes the deal',
  FACTS_TURN_DOWN: 'Published reasons to turn a registration down: the customer is already known to you, required details are missing, or another partner is further along with this customer.',
  FACTS_HANDOVER_CARD: 'The customer and the handover',
  FACTS_HANDOVER_CARD_HINT: 'What partners and your sales team can rely on.',
  FACTS_OURS: 'Our figures',
  FACTS_OURS_HINT: 'Internal. A new case copies these. They never reach a partner.',
  FACTS_OURS_COSTS: 'Your costs',
  FACTS_OURS_COSTS_HINT: 'Your own cost lines that every new case starts with, such as partner manager time.',
  FACTS_OWNER: 'Who keeps the customer',
  FACTS_OWNER_HINT: 'Who invoices follows from each program’s partner type; this is what you add to it.',
  FACTS_OWNER_PLACEHOLDER: 'For example: partner-sourced customers stay with the partner for renewals.',
  FACTS_HANDOVER: 'Handover to your sales team',
  /** Company facts can't be read: the heading over the store's message. */
  FACTS_PROBLEM_GONE: 'We can’t reach your Company facts file',
  FACTS_PROBLEM_STRUCTURE: 'Your Company facts spreadsheet has a problem',
  FACTS_PROBLEM_OTHER: 'Company facts can’t be opened right now',
  UNIT_YEARS: 'years',
  /**
   * A program's screens (Program Designer's words): Add a program, the five steps, Program Sheet and Public page.
   * PartnerStandard Desk's own words are marked "(new)" on the Copy review.
   */
  PROG_PAGE_TITLE: 'Program',
  PROG_ADD_HINT: 'Pick the partner type. You can run several programs for the same type, for example one per region or market segment.',
  PROG_HAVE: (n: number) => (n === 1 ? 'You have one already.' : `You have ${n} already.`),
  /** "New Reseller program". */
  PROG_NEW_OF_TYPE: (type: string) => `New ${type} program`,
  PROG_START_TITLE: 'How do you want to start?',
  PROG_START_HINT: 'Starting from a copy saves typing. You change only what differs.',
  PROG_START_FRESH: 'Start fresh',
  PROG_START_FRESH_NOTE: (plural: string) => `The usual starting answers for ${plural}.`,
  PROG_COPY_OF: (label: string) => `Copy your ${label} program`,
  /** A copy of a program another one shares its label with: by its title, which ends in its name ("… Program"). */
  PROG_COPY_OF_NAMED: (title: string) => `Copy your ${title}`,
  PROG_COPY_NOTE: 'All answers copied: reasons to join, benefits, levels and money.',
  PROG_STEP_WHY: 'Why join',
  PROG_STEP_BASICS: 'Basics',
  PROG_STEP_MONEY: 'Money',
  PROG_SHEET_TITLE: 'Program Sheet',
  PROG_PUBLIC_TITLE: 'Public page',
  /** The row of a program's screens, for screen readers (new). */
  PROG_SCREENS: 'Program steps',
  PROG_STEPS_FOOTER: 'Steps',
  /** "Reseller · DACH program". */
  PROG_CRUMB: (label: string) => `${label} program`,
  /** "Reseller · DACH program · step 3 of 5". */
  PROG_STEP_OF: (crumb: string, n: number, total: number) => `${crumb} · step ${n} of ${total}`,
  PROG_NEXT_TO: (name: string) => `Next: ${name}`,
  PROG_WHY_TITLE: 'Why partners join, besides money',
  PROG_WHY_HINT: 'Three to five reasons a partner would join even without a commission. Write them from the partner’s side. They open the Program Sheet and the public page.',
  PROG_REASON: (i: number) => `Reason ${i + 1}`,
  PROG_REMOVE_REASON: (i: number) => `Remove reason ${i + 1}`,
  PROG_ADD_REASON: 'Add a reason',
  PROG_REASON_PLACEHOLDER: 'For example: leads from us in your region',
  PROG_NO_REASON: 'Add at least one reason. Partners stay for what the partnership does for their business, not for the commission alone.',
  PROG_BASICS_PROGRAM: 'The program',
  PROG_BASICS_PROGRAM_HINT: 'The top of your Program Sheet.',
  PROG_NAME: 'Program name',
  PROG_LEAD: 'Program lead',
  PROG_LEAD_PLACEHOLDER: 'Name and role',
  PROG_FOCUS: 'Focus',
  PROG_FOCUS_PLACEHOLDER: 'For example: DACH, or mid-market',
  PROG_FOCUS_HINT: 'A region or market segment, if this program covers only part of your market.',
  PROG_PURPOSE: 'Why this program',
  PROG_PURPOSE_HINT: 'What you want from these partners, and what they want from you.',
  PROG_GOALS: 'What you want to achieve with this partner type',
  PROG_GOALS_PLACEHOLDER: 'For example: reach a market your own sales team cannot reach.',
  PROG_DESCRIPTION: 'Description for partners',
  PROG_DESCRIPTION_PLACEHOLDER: 'Who it is for and why it is worth their time.',
  PROG_AUDIENCE: 'Who it is for',
  PROG_IPP: 'Ideal partner',
  PROG_IPP_PLACEHOLDER: 'Size, focus, sellers, customers.',
  PROG_ICP: 'Ideal customer',
  PROG_ICP_PLACEHOLDER: 'The customers these partners bring.',
  PROG_RUNNING: 'Running it',
  PROG_KPIS: 'How you measure the program',
  PROG_KPIS_PLACEHOLDER: 'For example: new customers per partner, share of active partners.',
  PROG_ENABLEMENT: 'Training and material',
  PROG_ENABLEMENT_PLACEHOLDER: 'Training, certification, playbook, demo.',
  PROG_TOOLS: 'Tools',
  PROG_TOOLS_PLACEHOLDER: 'CRM, partner portal.',
  PROG_DELETE: 'Delete program',
  PROG_COPY: 'Copy',
  PROG_COPY_NAMED: (title: string) => `Copy ${title}`,
  PROG_DELETE_NAMED: (title: string) => `Delete ${title}`,
  PROG_MARKETS_UNAVAILABLE: 'The markets that feed it can’t be shown right now.',
  PROGRAMS_PAGE_SUBTITLE: 'What you offer the partners of each type, and who is in each program.',
  PROGRAMS_EMPTY_TITLE: 'No programs yet',
  PROGRAMS_EMPTY_TEXT: 'A program is what you offer partners of one type: reasons to join, its levels and the money.',
  PROGRAMS_EMPTY_ACTION: 'Add your first program',
  PROG_DELETE_HINT: 'Moves the program to the trash.',
  PROG_THIS_PROGRAM: 'This program',
  PROG_DELETE_TITLE: (name: string) => `Delete ${name}?`,
  PROG_DELETE_TEXT: (name: string) => `${name} goes to the trash in your Google Drive. You can restore it from there.`,
  PROG_START_LEVEL: 'The starting level',
  PROG_START_LEVEL_HINT: 'Every partner who signs starts here.',
  PROG_LEVEL_NAME: 'Name of the level',
  PROG_JOIN: 'What it takes to join',
  PROG_JOIN_HINT: 'Checked once, when the partner signs.',
  PROG_REQUIREMENT: (i: number) => `Requirement ${i + 1}`,
  PROG_REMOVE_REQUIREMENT: (i: number) => `Remove requirement ${i + 1}`,
  PROG_ADD_REQUIREMENT: 'Add a requirement',
  /** "What Registered partners get". */
  PROG_LEVEL_GETS: (level: string) => `What ${level} partners get`,
  /** `pref`: the Preferred level's name, or null when the program has no Preferred level. */
  PROG_REG_BENEFITS_HINT: (pref: string | null) => `Margin and commission are set in step 5.${pref ? ` ${pref} partners get all of this too.` : ''}`,
  PROG_OWN_BENEFIT: 'Your own benefit',
  PROG_REMOVE_OWN: (name: string) => `Remove ${name || 'your own benefit'}`,
  PROG_ADD_OWN: '+ Add your own',
  PROG_PREF_OFF_TITLE: (pref: string) => `${pref} level`,
  PROG_AFFILIATE_ONE_LEVEL: 'Affiliate programs usually have one level: commission only.',
  PROG_ADD_LEVEL: (pref: string) => `Add a ${pref} level`,
  PROG_PREF_LEVEL: 'The level partners earn',
  PROG_PREF_LEVEL_HINT: (reg: string) => `One level above ${reg}. Partners earn it with this year’s results and keep it by meeting the bar every year.`,
  PROG_REMOVE_LEVEL: 'Remove this level',
  PROG_PREF_BENEFITS_HINT: (reg: string) => `On top of everything ${reg} partners get. The difference has to be felt.`,
  PROG_NO_CASH: 'This program pays no cash.',
  /** "Higher margin: 25% margin off your suggested price, every year → 30% ...". */
  PROG_HIGHER: (word: string, from: string, to: string) => `Higher ${word || 'pay'}: ${from} → ${to}`,
  PROG_CHANGE: 'Change',
  PROG_PREF_TODO: (pref: string) => `What ${pref} partners have to do`,
  PROG_PREF_TODO_HINT: 'Measured on the current year, never on past results.',
  PROG_FOR_EVERY: (pref: string) => `For every ${pref} partner`,
  PROG_BAR_FOR: (plural: string) => `Performance bar for ${plural}`,
  PROG_BAR_MEASURE: 'What you measure',
  PROG_BAR_AT_LEAST: 'At least',
  PROG_BAR_UNIT: 'Unit',
  PROG_REMOVE_MEASURE: (i: number) => `Remove measure ${i + 1}`,
  PROG_ADD_MEASURE: 'Add a measure',
  PROG_A_YEAR: 'a year',
  PROG_KEEPING: 'Keeping it',
  PROG_KEEPING_HINT: 'Checked every year against the same published criteria.',
  PROG_NOTICE: 'Notice before moving a partner down',
  PROG_PLAN: 'Improvement plan with milestones first',
  PROG_ROLLOUT: 'Rolling it out',
  PROG_ROLLOUT_HINT: 'Test it with a few of your best partners before you publish it.',
  PROG_PILOTS: 'Pilot partners',
  PROG_PILOTS_PLACEHOLDER: 'Two or three of your best partners',
  PROG_PUBLISH: 'Publish the criteria on',
  PROG_TEMPLATES: 'Free templates:',
  PROG_CERTIFICATE: 'certificate',
  PROG_BADGE: 'badge',
  PROG_LEVEL_CHECK: 'Can partners feel the difference?',
  PROG_PAID_HOW: 'How partners are paid',
  PROG_PAID_AS: 'Paid as',
  PROG_COMMISSION: 'Commission',
  PROG_REVENUE_SHARE: 'Revenue share',
  PROG_PATTERN_ONEOFF: 'One-off, nothing on renewals',
  PROG_PATTERN_LIFETIME: 'When the customer signs, plus every renewal',
  PROG_PAID_ON: 'Paid on',
  PROG_BASE_YEAR: 'The first year',
  PROG_BASE_CONTRACT: 'The whole first contract',
  PROG_CONTRACT_RUNS: 'First contract runs',
  PROG_REWARDS: 'Rewards instead of cash',
  PROG_MARGIN_NOTE: 'Many resellers buy at a wholesale price and set their own resale price. The gap to your suggested price shows roughly what they keep.',
  PROG_RATES_LABEL: 'Rates per level',
  PROG_PER_NEW_CUSTOMER: 'Per new customer',
  PROG_PAID_WHEN: 'When partners are paid',
  PROG_PAID_WHEN_HINT: 'Partners stay motivated when payment is quick and predictable.',
  PROG_PAID: 'Paid',
  PROG_PAYOUT_CUSTOMER: 'After the customer pays you',
  PROG_PAYOUT_MONTH: 'Monthly, for the month before',
  PROG_PAYOUT_QUARTER: 'Quarterly, for the quarter before',
  PROG_WITHIN: 'Within',
  PROG_RUN_COSTS: 'What the program costs to run',
  PROG_RUN_COSTS_HINT: 'Spread across the customers you expect from it, so the cost check counts it.',
  PROG_RUN_MANAGER: 'Partner manager time',
  PROG_RUN_FUNDS: 'Funds for partner marketing',
  PROG_RUN_TRAINING: 'Training, material and tools',
  PROG_RUN_DEALS: 'New customers you expect from it',
  PROG_GLANCE_TITLE: 'At a glance',
  /** `one`: one unit of the currency, "€1". */
  PROG_GLANCE_HINT: (one: string) => `What partners cost you for every ${one} a customer brings in, compared with selling direct. Over five years, renewals included.`,
  PROG_GLANCE_PER_CUSTOMER: 'Per typical customer',
  PROG_GLANCE_EARN: 'What partners earn over five years',
  PROG_GLANCE_RUNNING: 'Running costs per customer',
  PROG_GLANCE_COST: 'A customer through partners costs you',
  PROG_GLANCE_VALUE: 'What a customer brings you over five years',
  PROG_GLANCE_RATIO: (one: string) => `Partners cost you, per ${one} brought in`,
  PROG_GLANCE_DIRECT: 'Selling direct costs you',
  PROG_SHEET_STORED: 'Saved as a Google Sheet in PartnerStandard / PartnerStandard Desk.',
  PROG_DOWNLOAD_PDF: 'Download PDF',
  PROG_REWRITE_FAILED: 'Couldn’t update your Program Sheet in Google Sheets. It will try again.',
  PROG_SHEET_WHY: 'Why partners join',
  PROG_SHEET_GOALS: 'Program goals',
  PROG_SHEET_LEVELS: 'Levels',
  PROG_SHEET_RULES: 'Rules of engagement',
  PROG_SHEET_KPIS: 'How you measure it',
  PROG_SHEET_ROLLOUT: 'Rollout',
  PROG_PUBLIC_HINT: 'A first draft from your answers. Edit it on your website.',
  PROG_COPY_TEXT: 'Copy text',
  PROG_COPY_BLOCKED: 'Your browser didn’t let us copy. Select the text below and copy it.',
  /** Unreadable rows of a program's sheet, shown in the card they belong to (new). */
  PROG_ISSUES_TITLE: 'Some rows of this program’s sheet need attention',
  PROG_ISSUES_TEXT: 'The app leaves these rows alone. Fix them in the sheet, then reload this page.',
  /** A program that can't be read (new). */
  PROG_PROBLEM_STRUCTURE: 'This program’s spreadsheet has a problem',
  PROG_PROBLEM_OTHER: 'This program can’t be opened right now',
  PROG_GO_TO_FACTS: 'Go to Company facts',
  PROG_GO_TO_PROGRAMS: 'Go to Programs',
  /** Two programs with the same type and focus: the crumb and the Programs page add the name (Program Designer's rule). */
  PROG_UNTITLED: 'Untitled',

  // The links between markets, partners and programs (plan 6, task 7; new).
  /** A market's field: the program the partners from this market join. */
  FEEDS_PROGRAM: 'Feeds program',
  FEEDS_PROGRAM_HINT: 'The program partners from this market join when they sign.',
  FEEDS_CHANGED: 'Feeds program changed',
  NO_PROGRAM: 'No program',
  /** A program a market or a partner points to that isn't there any more (deleted, or its file gone). */
  PROGRAM_GONE: 'A deleted program',
  PROGRAM_GONE_NOTE: 'That program is gone. Pick another one, or No program.',
  NO_PROGRAM_OF_TYPE: (type: string) => `You have no ${type} program yet.`,
  OPEN_PROGRAM: 'Open program',
  /** The partner page: the program a partner type is in, and its level there. */
  PROGRAM_TITLE: 'Program',
  PROGRAM_TEXT: 'The program this partner is in, and its level there.',
  FIELD_PROGRAM: 'Program',
  FIELD_LEVEL: 'Level',
  /** A partner at Preferred whose program has no Preferred level any more (a hand edit). */
  LEVEL_GONE: 'A level this program doesn’t have',
  PROGRAM_CHANGED: 'Program changed',
  LEVEL_CHANGED: 'Level changed',
  LEVEL_DOWN_TITLE: (company: string, reg: string) => `Move ${company} to ${reg}?`,
  LEVEL_DOWN_TEXT: (pref: string, reg: string) => `${reg} is the starting level. The partner no longer gets what ${pref} partners get.`,
  LEVEL_DOWN_ACTION: (reg: string) => `Move to ${reg}`,
  PROGRAM_CHANGE_TITLE: (company: string) => `Change ${company}’s program?`,
  PROGRAM_CHANGE_TEXT: (pref: string) => `The partner is at ${pref} now. In another program it starts again at the starting level.`,
  PROGRAM_CHANGE_ACTION: 'Change program',
  /** The same question when the partner at Preferred leaves for No program. */
  PROGRAM_LEAVE_TEXT: (pref: string) => `The partner is at ${pref} now and leaves the program. If it joins one again, it starts at the starting level.`,
  /** The sign dialog proposes a program. */
  SIGN_PROGRAM_HINT: 'The partner joins at the starting level. You can change this later.',
  SIGN_PROGRAM_FROM: (market: string) => `Proposed because ${market} feeds it.`,
  /** The Partners list. */
  COLUMN_PROGRAM: 'Program',
  FILTER_PROGRAM: 'Program',
  ALL_PROGRAMS: 'All programs',
  /** A program's page: its partners per level and the markets that feed it. */
  PROG_MEMBERS: 'Partners and markets',
  PROG_LEVEL_COUNT: (level: string, count: number) => `${level}: ${count}`,
  PROG_FED_BY: 'Fed by',
  PROG_NO_MARKETS: 'No market feeds this program yet.',
  PROG_MEMBERS_FAILED: 'We couldn’t read the partners and markets of this program. Reload to try again.',
  /** Add a program: Start from a market. */
  PROG_FROM_MARKET: (market: string) => `Start from ${market}`,
  PROG_FROM_MARKET_NOTE: 'Ideal partner, ideal customer, reasons to join and focus come from this market. The market then feeds the program.',
  PROG_FROM_MARKET_LOADING: 'Looking for markets with a hypothesis that holds…',
  /** MAP emails (task 8): Settings, the MAP's Notifications, the email pages. The MAP app's words, PartnerStandard Desk's names. */
  SETTINGS_TIME_ZONE: 'Timezone',
  SETTINGS_TIME_ZONE_FIELD: 'Timezone',
  SETTINGS_TIME_ZONE_HINT: 'Reminders and digests go out at 8:00 in this timezone, and your MAPs count “today” in it.',
  SETTINGS_TIME_ZONE_SAVE: 'Save timezone',
  SETTINGS_TIME_ZONE_INVALID: 'Pick a timezone from the list.',
  SETTINGS_EMAILS: 'Emails',
  SETTINGS_EMAILS_TEXT: (email: string) =>
    `Emails to ${email}, across all your MAPs. Turning one off here works like its unsubscribe link. Each MAP’s own settings are under Notifications on the MAP.`,
  SETTINGS_EMAILS_RECONNECT: 'Reconnect emails always go out: they tell you when PartnerStandard Desk lost access to your Google Drive.',
  SETTINGS_EMAILS_OFF: 'Email isn’t set up here, so nothing is sent. Your choices are kept for when it is.',
  /** An email's button, opened: one POST button (the MAP app's /n/a page). */
  MAP_ACTION_TITLE: 'Update an activity',
  MAP_ACTION_HEADING: {
    done: (title: string) => `Mark “${title}” done?`,
    in_progress: (title: string) => `Mark “${title}” in progress?`,
    update: (title: string) => `Update “${title}”`,
  },
  MAP_ACTION_BUTTON: { done: 'Mark done', in_progress: 'Mark in progress', update: 'Save update' },
  MAP_ACTION_NOW: (partner: string, status: string) => `${partner} · now ${status}`,
  MAP_ACTION_STATUS: 'Status',
  MAP_ACTION_NOTE: 'Note (optional)',
  MAP_ACTION_MADE_BY: (name: string) => `The MAP will show this change as made by ${name}.`,
  MAP_ACTION_DONE: (title: string, status: string) => `Done: “${title}” is now ${status}.`,
  MAP_ACTION_FAILED: {
    invalid: 'This link no longer works. Use the buttons in a newer reminder, or ask the MAP’s owner.',
    gone: 'This activity isn’t in the MAP any more.',
    reconnect: 'The MAP’s owner needs to reconnect their account. Try again later.',
    unavailable: 'The MAP can’t be reached right now. Try again in a few minutes.',
    limited: 'Too many requests. Try again later.',
    refused: 'You can’t change this activity from here. Ask the MAP’s owner.',
    bad_input: 'Choose a status, and keep the note under 2,000 characters.',
    removed: 'This button no longer works: your access to this MAP was removed after this email was sent. Nothing was changed.',
  },
  MAP_ACTION_NOTICE: {
    invalid: {
      title: 'This link no longer works',
      message: 'It may have expired, or the activity was given to someone else. Use the buttons in a newer reminder, or ask the MAP’s owner.',
    },
    gone: { title: 'This activity isn’t in the MAP any more', message: 'It was removed, or the MAP was deleted. Nothing was changed.' },
    reconnect: { title: 'This MAP can’t be updated right now', message: 'The MAP’s owner needs to reconnect their account. Try again later.' },
    unavailable: { title: 'This MAP can’t be reached right now', message: 'Nothing was changed. Try again in a few minutes.' },
    refused: { title: 'You can’t change this activity from here', message: 'Ask the MAP’s owner. Nothing was changed.' },
    removed: {
      title: 'This button no longer works',
      message: 'Your access to this MAP was removed after this email was sent. If you got a new link, use the buttons in a newer reminder. Nothing was changed.',
    },
  },
  /** An email's unsubscribe link, opened: one POST button. */
  MAP_UNSUBSCRIBE_TITLE: 'Unsubscribe',
  MAP_UNSUBSCRIBE_HEADING: (label: string) => `Unsubscribe from ${label}?`,
  MAP_UNSUBSCRIBE_TEXT: (label: string) => `You’ll stop getting ${label} at this address. Other emails from PartnerStandard Desk aren’t affected.`,
  MAP_UNSUBSCRIBE_BUTTON: 'Unsubscribe',
  MAP_UNSUBSCRIBED: 'You’re unsubscribed',
  MAP_UNSUBSCRIBED_TEXT: (label: string) => `You won’t get ${label} at this address any more. Other emails from PartnerStandard Desk aren’t affected.`,
  MAP_UNSUBSCRIBE_GONE: 'This link doesn’t work any more.',
  MAP_UNSUBSCRIBE_INVALID: 'This link doesn’t work',
  MAP_UNSUBSCRIBE_INVALID_TEXT: 'Use the unsubscribe link in your latest email from PartnerStandard Desk.',
  MAP_EMAIL_WRONG: 'Something went wrong. Try again.',
  MAP_LINK_SENT_TO: (email: string) => `Link sent to ${email}.`,
  MAP_LINK_NOT_SENT: 'The email couldn’t be sent. Try again, or copy the link and send it yourself.',
  /** The emails' lines (the MAP app's notification-service.ts): a reminder's due line, the digest's, a partner alert's. */
  MAP_NUDGE_DUE: (days: number, dueOn: string) => `Due ${days === 1 ? 'tomorrow' : `in ${days} days`} (${dueOn})`,
  MAP_NUDGE_OVERDUE: (days: number, dueOn: string) => `${days === 1 ? '1 day' : `${days} days`} overdue (was due ${dueOn})`,
  MAP_DIGEST_DUE: (title: string, dueOn: string) => `${title} (due ${dueOn})`,
  MAP_DIGEST_OVERDUE: (title: string, days: number) => `${title} (${days === 1 ? '1 day' : `${days} days`} overdue)`,
  /** A partner alert names who changed the MAP; this when their name is no longer in People. */
  MAP_ALERT_SOMEONE: 'Someone with a link',
  /** The MAP page's Notifications (the MAP app's per-plan settings). */
  MAP_NOTIFY: 'Notifications',
  MAP_NOTIFY_TEXT: 'Emails about this MAP. Everyone can unsubscribe from each kind.',
  MAP_NOTIFY_LOADING: 'Loading the settings…',
  MAP_NOTIFY_LOAD_FAILED: 'Something went wrong loading the settings. Try again.',
  MAP_NOTIFY_REMIND: 'Remind activity owners',
  MAP_NOTIFY_REMIND_HINT: 'Before an activity is due, and weekly while it’s overdue. Only people with an email address get reminders.',
  MAP_NOTIFY_DAYS_BEFORE: (days: number) => `${days} ${days === 1 ? 'day' : 'days'} before`,
  MAP_NOTIFY_ALERTS: 'Partner activity alerts',
  MAP_NOTIFY_ALERTS_HINT: 'An email to you when someone changes the MAP through their link.',
  MAP_NOTIFY_ALERT_CHOICES: { instant: 'Instant (within about 30 minutes)', daily: 'Once a day', off: 'Off' },
  MAP_NOTIFY_PARTNER_DIGEST: 'Send partners a weekly copy',
  MAP_NOTIFY_PARTNER_DIGEST_HINT: 'Partner contacts with an email get this MAP’s Monday summary.',
  MAP_NOTIFY_WHEN: (zone: string) => `Emails go out at 8:00 your time (${zone.replaceAll('_', ' ')}). Change it in Settings.`,
  MAP_NOTIFY_NO_MAIL: 'Email isn’t set up yet, so nothing is sent. Your settings are kept for when it is.',
  MAP_NOTIFY_SAVED: 'Notification settings saved.',
  /** An agent's proposals (agent proposals design, 2026-11-04): why one can't be made or accepted, and how it was answered. */
  PROPOSAL_NO_EXIT: 'Only a person moves a partner into Exit.',
  /** To an agent whose 4C proposal names no letter. */
  PROPOSAL_NO_LETTER: 'Propose at least one letter.',
  PROPOSAL_ALREADY_SO: 'It is like this already.',
  PROPOSAL_MARKET_ARCHIVED: 'This market is archived.',
  PROPOSAL_ACCEPTED: 'Accepted',
  PROPOSAL_ACCEPTED_SOME: (n: number, of: number) => `Accepted ${n} of ${of}`,
  PROPOSAL_REJECTED: 'Rejected',
  PROPOSAL_EXPIRED: 'Expired: not answered within 30 days.',
  /** The answer an agent passes on once its proposal is made (spec 6.1). `person`: the person's display name. */
  PROPOSAL_MADE: (person: string) => `Proposed. It waits for ${person} in PartnerStandard Desk.`,
  /** To an agent withdrawing a proposal the person accepted or rejected (spec 6.3). */
  PROPOSAL_ANSWERED_ALREADY: (person: string) => `${person} already answered this proposal.`,
  /** The same, for the person who answered: on their own screen. */
  PROPOSAL_YOU_ANSWERED: 'You already answered this proposal.',
  /** To an agent withdrawing a proposal that a newer one of its own replaced. */
  PROPOSAL_REPLACED_ALREADY: 'A newer proposal of yours replaced this one.',
  /** To the person answering a proposal the agent withdrew since the page was opened. `agent`: always COPY.DESK_AGENT. */
  PROPOSAL_WITHDRAWN_BY: (agent: string) => `${agent} took this proposal back.`,
  /** To the person answering a proposal a newer one of the same agent replaced since the page was opened. */
  PROPOSAL_REPLACED_BY: (agent: string) => `${agent} sent a newer proposal instead.`,
  /** A proposal's card (spec 10.1): its top line, its rows, the agent's reason and the answers. `agent`: always COPY.DESK_AGENT. */
  PROPOSAL_BY: (agent: string) => `${agent} proposes`,
  PROPOSAL_BY_OFF: (agent: string) => `${agent} (turned off) proposes`,
  PROPOSAL_MADE_TODAY: 'today',
  PROPOSAL_MADE_YESTERDAY: 'yesterday',
  PROPOSAL_MADE_DAYS_AGO: (days: number) => `${days} days ago`,
  /** `day`: the expiry's date in the owner's timezone, e.g. "4 Dec 2026". */
  PROPOSAL_EXPIRES_ON: (day: string) => `Expires on ${day}`,
  PROPOSAL_WHY: 'Why',
  PROPOSAL_NOW: 'Now',
  PROPOSAL_PROPOSED: 'Proposed',
  /** A row's value now when the target has none: a score not given, a partner not signed. */
  PROPOSAL_NOW_EMPTY: 'Not set',
  PROPOSAL_ACCEPT: 'Accept',
  PROPOSAL_ACCEPT_SOME: 'Accept some',
  PROPOSAL_REJECT: 'Reject',
  PROPOSAL_REJECT_ASK: 'Why not? (optional)',
  PROPOSAL_CHANGED_SINCE: (agent: string) => `This changed since ${agent} proposed it.`,
  /** "Accept some" on a 4C card: what the ticks mean, and why Accept can't be pressed with none ticked. */
  PROPOSAL_TICK_HINT: 'Tick what you accept. The rest is rejected.',
  PROPOSAL_TICK_ONE: 'Tick at least one, or reject the proposal.',
  /** An accept refused because the partner changed after the page was opened: the card is read again. */
  PROPOSAL_PARTNER_CHANGED: 'This partner changed since you opened the page. Look at the proposal again.',
  /** A new partners proposal (spec 10.1): what it is, and the button that opens the import preview filled with it. */
  PROPOSAL_COMPANIES: (n: number, market: string) => `${n === 1 ? '1 company' : `${n} companies`} for ${market}`,
  PROPOSAL_REVIEW_COMPANIES: 'Review the companies',
  /**
   * A deals proposal (design "What partnerships bring, from your CRM", 2026-11-30): its card on the partner's Deals tab and
   * its line on This week, and the button that opens the paste's preview filled with its deals. `agent`: COPY.DESK_AGENT,
   * or PROPOSAL_AGENT_OFF of it.
   */
  PROPOSAL_DEALS: (agent: string, n: number) => `${agent} proposes ${n === 1 ? '1 deal' : `${n} deals`}`,
  PROPOSAL_REVIEW_DEALS: 'Review the deals',
  /** A deals proposal's agent turned off since, as PROPOSAL_BY_OFF names it. */
  PROPOSAL_AGENT_OFF: (agent: string) => `${agent} (turned off)`,
  /** To an agent proposing deals while Twenty or HubSpot is connected, and on its card. `crm`: the CRM's name (`CRM_NAMES`). */
  PROPOSAL_DEALS_IN_CRM: (crm: string) => `${crm} fills the deals, so an agent can’t propose them.`,
  /** A card whose target holds what it proposes already (on every page; a market's rows may have failed after it, spec 7.3). */
  PROPOSAL_ALREADY: 'Already as proposed.',
  /** An accept refused because the market or hypothesis changed after the page was opened: the page reads again. */
  PROPOSAL_MARKET_CHANGED: 'This market changed since you opened the page. Look at the proposal again.',
  /** This week's block of waiting proposals (spec 10.2), and the link to the page where one sits. */
  WEEK_PROPOSALS: 'Proposals',
  PROPOSAL_SHOW: 'Show',
  /** This week's list of registrations that wait for the company's answer: shown only when one waits. */
  WEEK_REGISTRATIONS: 'Registrations waiting for your answer',
  /** A line of that list: the time the company promised to answer by, in the owner's time zone ... */
  WEEK_ANSWER_BY: (when: string) => `Answer by ${when}`,
  /** ... and once that time has passed. */
  WEEK_ANSWER_LATE: (when: string) => `Answer was due ${when}`,
  /** The waiting count beside This week in the sidebar (proposals and registrations together), as a screen reader says it. */
  NAV_ANSWERS_WAITING: (n: number) => `${n} ${n === 1 ? 'waits' : 'wait'} for your answer`,
} as const;

/**
 * The CRM didn't answer, in its own words, chosen by its kind for the commands and the screens alike (fix wave S8):
 * Twenty at its address; HubSpot, which has no address to type (Ruling 25). A screen tells this apart from a CRM that
 * answered too slowly.
 */
export const crmUnreachable = (kind: keyof typeof CRM_NAMES): string => (kind === 'hubspot' ? COPY.HUBSPOT_UNREACHABLE : COPY.CRM_UNREACHABLE(CRM_NAMES[kind]));

/** Text as a store or a screen reads it: the type of a COPY text, a fixed string (or a function's) widened to any string. */
type Text<T> = T extends string ? string : T extends (...args: infer A) => string ? (...args: A) => string : T;
/** COPY as a screen uses it on either edition. */
export type Copy = { readonly [K in keyof typeof COPY]: Text<(typeof COPY)[K]> };

/**
 * Self-hosted (plan 13, task 12): the texts that speak of Google Drive or Google Sheets, as a company server says them,
 * where the work is in the company's own database. Every other text is the same on both editions.
 */
export const DATABASE_COPY = {
  INTEGRATION_GOOGLE_SIGN_IN_TEXT: 'Sign in with your Google account.',
  INTEGRATION_GOOGLE_SIGN_IN_INTRO: 'Your company turned on Google sign-in for this server. There is nothing to set up.',
  CASE_NOT_LISTED: 'This case is no longer in PartnerStandard Desk. If it went to the trash, an admin can restore it later.',
  MAP_NOT_LISTED: 'This MAP is no longer in PartnerStandard Desk. If it went to the trash, an admin can restore it later.',
  SIGN_IN_TEXT: 'Your partner work lives in your company’s own database, on its own server.',
  LANDING_STORAGE: 'Your work stays in your company’s own database.',
  ACCOUNT_DELETED: 'Your account is deleted. Your company’s partner work is still in its database.',
  ARCHIVE_TEXT: 'It leaves your markets. Its file stays in the database.',
  MAP_DELETE_TEXT: 'Its file goes to the trash, where an admin can restore it later. Every link to it stops working, and you can start a new MAP for this partner type.',
  PROBLEM_UNAVAILABLE: 'The database isn’t answering',
  PARTNERS_PROBLEM_GONE_TEXT: 'We can’t find your partners file. It may have been moved to the trash. Or start a new partners file.',
  DEALS_PROBLEM_GONE_TEXT: 'We can’t find your deals file. It may have been moved to the trash. Or start a new deals file: the list then starts empty.',
  OLD_PARTNERS_FILE_TEXT: 'Start a new Partners file to keep working. The old file goes to the trash and stays in the database.',
  SETTINGS_STORAGE_TEXT: (email: string) => `Your partners, markets and plans are in your company’s own database, on this server. You sign in as ${email}.`,
  SETTINGS_DELETE_TEXT: 'This deletes your account with your API keys, connected agents and webhooks, and signs you out. '
    + 'Your company’s partner work stays in its database with its CRM connection, and every link shared from it keeps working. This can’t be undone.',
  CASE_DELETE_TEXT: (title: string) => `${title} goes to the trash, where an admin can restore it later. Its share link stops working.`,
  PROG_DELETE_TEXT: (name: string) => `${name} goes to the trash, where an admin can restore it later.`,
  PROG_SHEET_STORED: 'Saved in your company’s database. Download it as a spreadsheet when you need a file.',
  PROG_REWRITE_FAILED: 'Couldn’t update your Program Sheet. It will try again.',
  /** A company server's landing page: sign in by email link, on the sign-in page (plan 14). */
  LANDING_START: 'Sign in',
  /** Editing a read-only page on a company server, after a sign-out (plan 14). */
  SAVE_READ_ONLY: 'Sign in again to keep editing.',
  /** Turning an agent off on a company server: there is no Google sign-in to keep (final review). */
  AGENT_TURN_OFF_TEXT: 'It stops at once. To use it again, connect it again in the app.',
  /** A save answered "signed out": a company server has no Google to reconnect. */
  RECONNECT_TITLE: 'Sign in again to keep working.',
  /** The file link on a company server: the file as a spreadsheet, downloaded. */
  OPEN_IN_SHEETS: 'Download as a spreadsheet',
  MAP_OPEN_SHEET: 'Download',
  CASES_TRASH: (files: number) => (files === 1 ? 'Move the file to the trash' : 'Move the files to the trash'),
  CASES_TRASH_HINT: (files: number) => (files === 1 ? 'It can come back from the trash only with its partner type.' : 'They can come back from the trash only with their partner type.'),
  /** Only one answer on a company server, so no "either way". */
  ITEMS_LINKS_OFF: (files: number) => (files === 1 ? 'Its links stop working.' : 'Their links stop working.'),
  CASES_LINKS_OFF: (cases: number) => (cases === 1 ? 'Its share link stops working.' : 'Their share links stop working.'),
} satisfies Partial<Copy>;

/**
 * The tools that work through the person's own AI assistant (Integrations page, design issue 31). `skill` is the name of a
 * Desk skill in `AGENT_SKILLS` (@partner-desk/method), which holds what the assistant does; the rest is the page's words.
 */
export const INTEGRATION_TOOLS = [
  {
    id: 'granola', name: 'Granola', skill: 'map-after-meeting',
    text: 'Update a partner’s Mutual Action Plan from your meeting notes.',
    intro: 'Your assistant reads your Granola notes and shows what they change in the partner’s MAP. It changes the plan after your yes.',
    step: 'Add Granola to the same assistant.',
    prompt: 'Update the MAP with Tallis Cloud from my Granola notes of today’s call.',
    leaves: 'Nothing goes to Granola. Your assistant reads your notes there and sends Desk only the changes you said yes to.',
  },
  {
    id: 'orbit', name: 'Orbit', skill: 'find-partners-with-orbit',
    text: 'Find the partners you’re missing in a market, and add the ones you pick.',
    intro: 'Your assistant asks Orbit which companies you’re missing and proposes the ones you pick. Each proposal waits for you in Desk.',
    step: 'Add Orbit to the same assistant.',
    prompt: 'Which partners am I missing in Germany? Ask Orbit.',
    leaves: 'Orbit gets company names and websites only.',
  },
  {
    id: 'web-search', name: 'Web search', skill: 'desk-check',
    text: 'Research a new partner on the web and score the four Cs.',
    intro: 'Your assistant researches the company on the web and suggests its four C scores, each with its sources.',
    step: 'Turn on web search in your assistant.',
    prompt: 'Do a desk check on Brightwater.',
    leaves: 'Your assistant searches for the company’s name and website.',
  },
  {
    id: 'another-crm', name: 'Another CRM', skill: 'bring-in-deals',
    text: 'Bring in deals with partners from Salesforce, Pipedrive or Zoho.',
    intro: 'Your assistant reads the deals in your CRM and proposes the new ones in Desk. You add the ones you want.',
    step: 'Add your CRM to the same assistant.',
    prompt: 'Bring in the deals with partners from Pipedrive that changed last week.',
    leaves: 'Nothing goes to the CRM. Your assistant only reads it.',
  },
] as const;

/** COPY with the company server's texts, made once. */
const DATABASE_WORDS: Copy = { ...COPY, ...DATABASE_COPY };

/** The texts for where a person's work lives: the company server's for the database, COPY as it is everywhere else. */
export function copyFor(storage: 'google' | 'memory' | 'database'): Copy {
  return storage === 'database' ? DATABASE_WORDS : COPY;
}

/**
 * Words in the Google Sheets PartnerStandard Desk makes: tab names, column headers, the Start here tab, and what a read says
 * about a cell or tab it can't use. Issue texts name the column, never what the cell holds.
 */
export const SHEET_COPY = {
  TABS: {
    start: 'Start here',
    accounts: 'Accounts',
    partners: 'Partners',
    marketLinks: 'Market links',
    people: 'People',
    calls: 'Calls',
    qualification: 'Qualification',
    market: 'Market',
    valuePoints: 'Value proposition',
    hypotheses: 'Partner hypotheses',
    exclusions: 'Exclusions',
    changes: 'Changes',
    /** In the Partners file: what agents proposed and the person's answers (format version 5). */
    proposals: 'Proposals',
    /** The Deals file: one row per deal, of every partner. */
    deals: 'Deals',
    /** The Deals file: what people at the partners registered, and the answers. */
    registrations: 'Registrations',
    /** The Deals file (format version 3): one row per partner type, who leads each stage of its deals. */
    dealFlow: 'Deal flow',
    /** The Deals file (format version 4): what a connected CRM's stages and companies mean in PartnerStandard Desk. */
    crm: 'CRM',
  },
  HEADERS: {
    id: 'ID',
    company: 'Company',
    website: 'Website',
    country: 'Country',
    vertical: 'Vertical',
    subVertical: 'Sub-vertical',
    targetCustomerType: 'Target customer type',
    partnerType: 'Partner type',
    stage: 'Stage',
    step: 'Step',
    closed: 'Closed',
    closedReason: 'Closed reason',
    source: 'Source',
    sourceDetail: 'Source detail',
    whyItFits: 'Why it fits',
    desk: (c: string) => `Desk: ${c}`,
    confirmed: (c: string) => `Confirmed: ${c}`,
    mapFilled: 'MAP filled in',
    mapLink: 'MAP link',
    signedDate: 'Signed date',
    exitedDate: 'Exited date',
    exitReason: 'Exit reason',
    /** On the Partners tab: the program a partner type is in (the program's id), and its level there. */
    program: 'Program',
    level: 'Level',
    /** On the Partners tab: a copy of what each partner type's MAP computes, kept up to date by PartnerStandard Desk. */
    mapHealth: 'MAP health',
    mapNextMilestone: 'Next milestone',
    comments: 'Comments',
    updated: 'Updated',
    updatedBy: 'Updated by',
    partner: 'Partner',
    /** On the Partners and People tabs: the company (the row on the Accounts tab) a row belongs to. */
    partnerAccount: 'Partner account',
    market: 'Market',
    hypothesis: 'Partner hypothesis',
    name: 'Name',
    title: 'Title',
    email: 'Email',
    role: 'Role',
    activeSeller: 'Active seller',
    date: 'Date',
    kind: 'Kind',
    notes: 'Notes',
    deskNote: (c: string) => `Desk note: ${c}`,
    confirmedNote: (c: string) => `Confirmed note: ${c}`,
    q1Overlap: 'Q1: Customer overlap',
    q2DealFit: 'Q2: Deal fit',
    q4MapAgreed: 'Q4: MAP agreed',
    caso: (letter: string) => `CASO: ${letter}`,
    casoNote: (letter: string) => `CASO: ${letter} note`,
    valuePoint: 'Value point',
    state: 'State',
    evidence: 'Evidence',
    checkAgain: 'Check again',
    theirSide: 'Their side',
    theirEvidence: 'Their evidence',
    ourSide: 'Our side',
    ourEvidence: 'Our evidence',
    valuePoints: 'Value points',
    lookalike: 'Companies like this one',
    status: 'Status',
    reason: 'Reason',
    about: 'About',
    aboutId: 'About ID',
    what: 'What changed and why',
    call: 'Call',
    // The Deals tab. Its other columns use ID, Partner, Status, Stage, Updated and Updated by.
    customer: 'Customer',
    customerWebsite: 'Customer website',
    deal: 'Deal',
    value: 'Value',
    /** On the Deals tab (format version 2): the day an open deal got to its Stage. */
    stageSince: 'In this stage since',
    closedOn: 'Closed on',
    broughtBy: 'Brought by',
    ourOwner: 'Our owner',
    /**
     * A person on the People tab of the Partners file, by their ID. [builder's call] A typographic apostrophe, as in the
     * other headers ("How we’ll know"); a header is found ignoring punctuation, so a typed ' reads too.
     */
    partnerOwner: 'Partner’s owner',
    nextStep: 'Next step',
    /** On the Deals tab (format version 3): who leads the deal's current stage, as a change from the agreement; empty: as agreed. */
    dealLead: 'Who leads',
    /** On the Deals tab (format version 4): the deal's ID in the connected CRM; empty for a deal that did not come from it. */
    crmId: 'CRM ID',
    /** On the CRM tab (format version 4): the CRM's name for the stage, company or pick, and what it means here. */
    crmName: 'CRM name',
    crmDesk: 'Desk',
  },
  /** The Market tab: one row per field, as field, value and "Check again". */
  INFO_HEADER: ['Field', 'Value', 'Check again'],
  INFO_FIELDS: {
    marketName: 'Market',
    partnerType: 'Partner type',
    /** The program the market's partners join (the program's id). */
    feedsProgramId: 'Feeds program',
    ourProduct: 'Our product',
    ourTargetCustomers: 'Our target customers',
    whyPartnerRoute: 'Why the partner route works',
    mustHaves: 'Must-haves',
    howMarketBuys: 'How the market buys',
    howMarketBuysNote: 'How the market buys: note',
    statement: 'Statement',
    expectedCandidates: 'Expected partners',
    status: 'Status',
    statusNote: 'Status note',
    copiedFrom: 'Copied from',
    updatedAt: 'Updated',
    updatedBy: 'Updated by',
  },
  /** Labels a Market tab row had before; a sheet that still shows one reads as the field it was. */
  FORMER_INFO_FIELDS: {
    expectedCandidates: ['Expected candidates'],
  },
  START_HERE: {
    title: 'PartnerStandard Desk',
    openPartners: 'Open your partners in PartnerStandard Desk:',
    openMarket: 'Open this market in PartnerStandard Desk:',
    database: 'This file is part of PartnerStandard Desk’s database. Work in PartnerStandard Desk, not here.',
    adminOnly: 'Please don’t edit, move or delete this file by hand. If you are an admin and must change it:',
    keepIds: '• Keep the ID column and the header rows as they are.',
    accounts: '• Each company has one row on the Accounts tab, and one row on the Partners tab for each partner type.',
    partnerLists: '• Use the dropdowns for Stage, Step, Closed and the other lists.',
    marketLists: '• Use the dropdowns for Status, Kind, State and the other lists.',
    scores: '• Score each C with 0, 1, 2 or 3, or leave it empty.',
    dates: '• Write dates as YYYY-MM-DD, for example 2026-10-21.',
    mapColumns: '• MAP health and Next milestone come from each partner type’s MAP. PartnerStandard Desk writes over them.',
    proposals: '• The Proposals tab holds what your agents proposed and your answers. PartnerStandard Desk writes it.',
    openDeals: 'Open your deals in PartnerStandard Desk:',
    // [builder's call] The Deals file's lines below say what a row is, which lists it has and how to write Value.
    deals: '• Each row is one deal you work on with a partner. Partner and Partner’s owner hold IDs from your Partners file.',
    // Who leads named with the other lists (final review B6): its column on Deals has one, as the Deal flow tab's stages do.
    dealLists: '• Use the dropdowns for Status, Stage, Brought by and Who leads.',
    dealValue: '• Write Value as a plain number, like 12000, or leave it empty.',
    // [builder's call] A bullet, as the lines above it have, before the line about dates.
    registrations: '• Registrations: the deals people at your partners registered with you, and your answers. An accepted one is also a row on Deals.',
    // [builder's call] After the Registrations line, as the tab comes after that tab, and before the line about dates.
    dealFlow: '• Deal flow: who leads each stage of a partner’s deals. Who leads on Deals is a change for one deal, for the stage it is at.',
    // [builder's call] After the Deal flow line, the last tab of the file before the line about dates.
    crm: '• CRM: how the stages and companies of a connected CRM match yours. PartnerStandard Desk writes it. CRM ID on Deals is the deal’s ID in the CRM.',
  },
  /**
   * The Partners file's Proposals tab (format version 5): one row per item of an agent's proposal. Its other columns use
   * HEADERS (ID, Kind, Partner account, Partner, Market, Partner hypothesis, About, Status, Updated, Updated by).
   */
  PROPOSALS: {
    HEADERS: {
      proposalId: 'Proposal ID',
      what: 'What',
      proposed: 'Proposed',
      details: 'Details',
      evidence: 'Evidence or reason',
      proposedBy: 'Proposed by',
      answerNote: 'Answer note',
      proposedOn: 'Proposed on',
      answeredOn: 'Answered on',
      expiresOn: 'Expires on',
      targetUpdated: 'Target updated',
    },
    /** The tab's three lists, as their cells show them. Keys are core's values, in core's order. */
    LABELS: {
      kind: {
        fourC: '4C scores', stage: 'Stage', close: 'Close', signed: 'Signed', partners: 'New partner', hypothesisStatus: 'Hypothesis status',
        marketStatus: 'Market status', deals: 'Deals',
      },
      what: {
        'desk.customerBase': 'Customer base (desk check)', 'desk.credibility': 'Credibility (desk check)',
        'desk.capability': 'Capability (desk check)', 'desk.commitment': 'Commitment (desk check)', step: 'Step', stage: 'Stage',
        closed: 'Close as', signedDate: 'Signed date', company: 'New partner', hypothesisStatus: 'Hypothesis status', marketStatus: 'Market status',
        deal: 'Deal',
      },
      status: {
        waiting: 'Waiting', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn', replaced: 'Replaced', expired: 'Expired',
        not_sent: 'Not sent',
      },
    },
  },
  /**
   * The Deals file's Registrations tab: one row per deal a person at a partner registered. Its other columns use HEADERS
   * (ID, Partner, Customer, Customer website, Deal, Value, State, Reason, Updated, Updated by) and the Proposals tab's
   * Answered on.
   */
  REGISTRATIONS: {
    HEADERS: {
      /** A person on the People tab of the Partners file, by their ID. */
      registeredBy: 'Registered by',
      workDone: 'Work so far',
      registeredAt: 'Registered at',
      registeredOn: 'Registered on',
      answerBy: 'Answer by',
      note: 'Note',
      protectedUntil: 'Protected until',
      extendedOn: 'Extended on',
      /** The row on the Deals tab an accepted registration became. */
      dealId: 'Deal ID',
    },
    /** The tab's two lists, as their cells show them. Keys are core's values, in core's order. */
    LABELS: {
      state: { waiting: 'Waiting', accepted: 'Accepted', declined: 'Declined' },
      reason: { known: 'Already known', details: 'Details missing', further: 'Another partner further along' },
    },
  },
  /** Names in the person's Google Drive. The dash in a file name is an en dash (–). */
  DRIVE: {
    folderPath: ['PartnerStandard', 'PartnerStandard Desk'],
    /**
     * The last folder's name before 2026-11-10, when the product was Partner Desk. A person who has it keeps it: the app
     * finds it when the folder's id is lost, after the new name, and never renames it (owner, 2026-11-10).
     */
    earlierFolderNames: ['Partner Desk'],
    /** Every file name starts with this; a file named before 2026-11-10 keeps the earlier one, also when renamed. */
    filePrefix: 'PartnerStandard Desk – ',
    earlierFilePrefixes: ['Partner Desk – '],
    partnersFile: 'PartnerStandard Desk – Partners',
    /** The company's deals with its partners, one file per company. */
    dealsFile: 'PartnerStandard Desk – Deals',
    marketFile: (market: string, partnerType: string) => `PartnerStandard Desk – ${market} · ${partnerType}`,
    /** The company's facts for its programs (Program Designer's "Company facts" spreadsheet). */
    companyFactsFile: 'PartnerStandard Desk – Company facts',
    /** One spreadsheet per program, named by its label: "PartnerStandard Desk – Program – Reseller · DACH". */
    programFile: (label: string) => `PartnerStandard Desk – Program – ${label}`,
    /** One spreadsheet per business case: "PartnerStandard Desk – Business case – Acme as Reseller · 2026-10-30". */
    caseFile: (partner: string, partnerType: string, day: string) => `PartnerStandard Desk – Business case – ${partner} as ${partnerType} · ${day}`,
    /** One spreadsheet per MAP: "PartnerStandard Desk – MAP – Acme as Reseller". */
    mapFile: (partner: string, partnerType: string) => `PartnerStandard Desk – MAP – ${partner} as ${partnerType}`,
    /** A MAP's download on a company server (plan 13): its file holds the partner type, not the partner's name. */
    mapFileByType: (partnerType: string) => `PartnerStandard Desk – MAP – ${partnerType}`,
    /** A download's name when its file doesn't say more (plan 13). */
    plainFile: { market: 'PartnerStandard Desk – Market', program: 'PartnerStandard Desk – Program', businessCase: 'PartnerStandard Desk – Business case', map: 'PartnerStandard Desk – MAP' },
    /** Google Sheets shows this before someone edits an ID column, a header row or the _meta tab. */
    protectedNote: 'Managed by PartnerStandard Desk. Editing this can disconnect rows from the app.',
  },
  /**
   * A MAP's spreadsheet: the MAP app's tabs, columns and words. The Plan tab keeps what the MAP itself stores; the
   * partner's name, stage and signing are on the partner record.
   */
  MAP: {
    TABS: {
      plan: 'Plan',
      objectives: 'Objectives',
      activities: 'Activities',
      people: 'People',
      milestones: 'Milestones',
      exitTriggers: 'Exit Triggers',
      reviews: 'Reviews',
      reviewNumbers: 'Review numbers',
      reviewItems: 'Review items',
      /** A held review's deal lines, as closing kept them (owner, point 8). It came without a new format version. */
      reviewDeals: 'Review deals',
    },
    HEADERS: {
      side: 'Side',
      objective: 'Objective',
      successMeasure: 'How we’ll know',
      activity: 'Activity',
      category: 'Category',
      owner: 'Owner',
      dueDate: 'Due date',
      status: 'Status',
      completedDate: 'Completed date',
      milestone: 'Milestone',
      note: 'Note',
      lastUpdated: 'Last updated',
      updatedBy: 'Updated by',
      name: 'Name',
      title: 'Title',
      email: 'Email',
      role: 'Role',
      targetDate: 'Target date',
      criteria: 'Success criteria',
      achievedDate: 'Achieved date',
      condition: 'Condition',
      // The review tabs (format version 2). A review item's Owner and Milestone are named as on the Activities tab (Owner,
      // Milestone, version 3); the review, the business case and what an item is about by their ID.
      horizon: 'Horizon',
      reviewState: 'State',
      heldOn: 'Held on',
      caseId: 'Business case ID',
      decisions: 'Decisions',
      relationshipNote: 'Relationship note',
      nextHorizonDays: 'Next horizon (days)',
      includeScorecard: 'Scorecard in summary',
      summarySentAt: 'Summary sent',
      /** The names of the people the summary went to (owner, 2026-11-01). */
      summarySentTo: 'Sent to',
      reviewId: 'Review ID',
      number: 'Number',
      actual: 'Actual',
      target: 'Target',
      source: 'Source',
      nextTarget: 'Next target',
      kind: 'Kind',
      /** The activity a "Not done" item is about, or the partner hypothesis a question asks about, by its ID. */
      refId: 'Activity or hypothesis ID',
      answer: 'Answer',
      moved: 'Moved to the plan',
      // The Review deals tab. Its other columns use SHEET_COPY.HEADERS' words (Customer, Deal, Stage, Next step, Our
      // owner, Partner’s owner), as the Deals file has them.
      /** The deal's row in the company's Deals file, by its ID. */
      dealId: 'Deal ID',
      /** An open deal's day in its stage, or the day a won or lost deal closed. */
      since: 'Since',
    },
    /**
     * The Review items headers format version 2 wrote, with ids under Owner and Milestone. A version 2 file is read with
     * them and upgraded to the headers above (version.ts). Never written again.
     */
    V2_REVIEW_ITEM_HEADERS: { refId: 'About ID', ownerId: 'Owner ID', milestoneId: 'Milestone ID' },
    /** The review tabs' lists, as their cells show them. */
    REVIEW_LABELS: {
      state: { prep: 'Prep started', held: 'Held' },
      number: {
        dealsWon: 'Deals won', weBill: 'We bill', partnerEarns: 'The partner earns', openDeals: 'Open deals', openValue: 'Open deals value',
        categoryNumber: 'Number by partner category', recommend: 'Would recommend us (0 to 10)',
        // The operating models' numbers (packages/method, operating-models.ts), as the file names them: never renamed, so a
        // file keeps reading when a name on screen changes.
        sellersAtPartner: 'Sellers at the partner', projectsDelivered: 'Projects delivered',
        deliverySatisfaction: 'Customer satisfaction with delivery (%)', leadsReferred: 'Leads referred', sharedCustomers: 'Shared customers',
        integrationUptime: 'Integration uptime (%)',
      },
      itemKind: { notDone: 'Not done', blocker: 'Blocker', commitment: 'Commitment', hypothesis: 'Hypothesis' },
      answer: { holds: 'Holds', changed: 'Changed', doesnt_hold: 'Doesn’t hold' },
      source: { assumption: 'Assumption', finance: 'Finance', sales: 'Sales', partner: 'Partner', other: 'Other' },
    },
    /** The Plan tab: one row per field, as field and value. */
    PLAN_HEADER: ['Field', 'Value'],
    PLAN_FIELDS: {
      partnerId: 'Partner type id',
      partnerType: 'Partner type',
      horizonDays: 'Horizon length',
      laterHorizons: 'Later horizons',
      nextReviewDate: 'Next review',
    },
    /** What a Horizon length that can't be read is told. */
    HORIZON_DAYS_HINT: 'Horizon length must be a whole number of days from 7 to 730',
    /** How the Later horizons cell is written, and what a hand edit that breaks it is told. */
    LATER_HORIZONS_HINT: 'Later horizons: write each one like “2026-07-20 · 90 days”, separated by semicolons',
    START_HERE: {
      open: 'Open your plans in PartnerStandard Desk:',
      lists: '• Use the dropdowns for Status, Category, Side and Role.',
      names: '• Write an Owner and a Milestone as they are named on the People and Milestones tabs.',
      reviews: '• PartnerStandard Desk writes the Reviews, Review numbers, Review items and Review deals tabs. Leave them as they are.',
    },
  },
  /** Who changed a row, when the sheet leaves "Updated by" empty (a row typed by hand). */
  UPDATED_BY_SHEET: 'Someone in the sheet',
  ISSUES: {
    NOT_OURS: 'This file was not created with PartnerStandard Desk',
    NEWER_VERSION: 'This file was saved by a newer version of the app. Reload the page.',
    /** A Partners file of format version 1 (before partner accounts). It is not read or upgraded; the app offers a new one. */
    OLD_VERSION: 'This Partners file was made by an earlier test version of PartnerStandard Desk.',
    MISSING_TAB: (tab: string) => `The "${tab}" tab is missing`,
    /**
     * A tab of the person's own whose name is a tab the file's upgrade adds, in other letters ("proposals"): Google
     * takes the two as one name, so the save can't add PartnerStandard Desk's tab.
     */
    TAB_NAME_TAKEN: (theirs: string, ours: string) => `Rename your tab "${theirs}". PartnerStandard Desk needs that name for its "${ours}" tab.`,
    MISSING_COLUMN: (tab: string, header: string) => `The "${tab}" tab is missing the "${header}" column`,
    MISSING_ROW: (label: string) => `The "${label}" row is missing`,
    NOT_IN_LIST: (header: string, labels: readonly string[]) => `${header} must be one of ${labels.join(', ')}`,
    NOT_EMAIL: (header: string) => `${header} must be an email address or empty`,
    NOT_DATE: (header: string) => `${header}: use a date like 2026-10-21 (YYYY-MM-DD)`,
    NOT_TIME: (header: string) => `${header}: couldn't read this timestamp; it will be reset on the next save`,
    NOT_SCORE: (header: string) => `${header} must be 0, 1, 2, 3 or empty`,
    NOT_NUMBER: (header: string) => `${header} must be a whole number or empty`,
    NOT_AMOUNT: (header: string) => `${header} must be a number, like 12000 or 12.5, or empty`,
    NOT_YES: (header: string) => `${header} must be "yes" or empty`,
    EMPTY: (header: string) => `${header} is empty`,
    /**
     * A Partners row whose company isn't on the Accounts tab, or whose company's row there is left out. Also a MAP's
     * review number or item whose review isn't on the Reviews tab.
     */
    UNKNOWN_ACCOUNT: (header: string, tab: string) => `${header}: no row on the "${tab}" tab has this ID, or that row can’t be read`,
    DUPLICATE_ID: 'Duplicate ID: a new one will be assigned on the next save',
    /** A MAP's activity whose Owner or Milestone names no row of the People or Milestones tab that can be read. */
    UNKNOWN_NAME: (header: string, tab: string) => `${header}: no row on the "${tab}" tab has this name, or that row can’t be read`,
    /** A second row on a MAP's People or Milestones tab with a name an earlier row has: activities name the first one. */
    SAME_NAME: (header: string, tab: string) => `${header}: an earlier row on the "${tab}" tab has the same name. Add something to tell them apart.`,
    /** A save that would write a Plan tab row PartnerStandard Desk can't read all of. */
    FIX_ROW_FIRST: (label: string, tab: string) => `PartnerStandard Desk can’t read all of the "${label}" row on the "${tab}" tab. Fix it there first.`,
  },
} as const;
