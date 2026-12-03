import { describe, expect, it } from 'vitest';
import { AGENT_SKILLS, PARTNER_TYPE_LABELS } from '@partner-desk/method';
import * as words from './index';
import { COPY, CRM_BIN_WORDS, INTEGRATION_TOOLS, CRM_NAMES, crmUnreachable, DEAL_BROUGHT_BY_LABELS, SOURCE_LABELS } from './index';

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      strings(v, out);
    }
  }
  return out;
}

describe('the app’s words', () => {
  it('has no em dash in any text', () => {
    for (const s of strings(words)) expect(s.includes('—'), s).toBe(false);
  });

  it('words the MAP emails’ due lines as the MAP app did', () => {
    expect(COPY.MAP_NUDGE_DUE(1, '21 Oct')).toBe('Due tomorrow (21 Oct)');
    expect(COPY.MAP_NUDGE_DUE(3, '24 Oct')).toBe('Due in 3 days (24 Oct)');
    expect(COPY.MAP_NUDGE_OVERDUE(1, '17 Oct')).toBe('1 day overdue (was due 17 Oct)');
    expect(COPY.MAP_NUDGE_OVERDUE(2, '17 Oct')).toBe('2 days overdue (was due 17 Oct)');
    expect(COPY.MAP_DIGEST_DUE('Kickoff', '21 Oct')).toBe('Kickoff (due 21 Oct)');
    expect(COPY.MAP_DIGEST_OVERDUE('Kickoff', 3)).toBe('Kickoff (3 days overdue)');
    expect(COPY.MAP_ALERT_SOMEONE).toBe('Someone with a link');
  });

  it('says remove for a deal, as the deals section does, and that a value is a number however it is written', () => {
    expect(COPY.DEAL_PARTNER_FIXED).toBe('A deal can’t move to another partner. Add it to the right partner, then remove this one.');
    expect(COPY.DEAL_IMPORT_BAD_VALUE('12k')).toBe('We couldn’t read “12k” as a number. Use a number, like 12000.');
  });

  it('says why a CRM can’t be connected: its version, the key, the address', () => {
    expect(COPY.CRM_OLD_VERSION(CRM_NAMES.twenty, '2.49.9')).toBe('This Twenty is version 2.49.9. PartnerStandard Desk needs 2.50 or newer.');
    expect(COPY.CRM_KEY_REFUSED(CRM_NAMES.twenty)).toBe('Twenty didn’t accept the key. Paste a new one on Integrations, under Twenty.');
    expect(COPY.CRM_KEY_REFUSED(CRM_NAMES.hubspot)).toBe('HubSpot didn’t accept the key. Paste a new one on Integrations, under HubSpot.');
    expect(COPY.CRM_UNREACHABLE(CRM_NAMES.twenty)).toBe('PartnerStandard Desk couldn’t reach Twenty at this address.');
    expect(COPY.CRM_ADDRESS).toBe('PartnerStandard Desk can only connect to a public https address.');
  });

  it('says who wrote a read from the CRM, where new deals start while connected, and that every stage needs a match', () => {
    expect(COPY.CRM_STAMP(CRM_NAMES.twenty)).toBe('From Twenty');
    expect(COPY.CRM_ADD_THERE(CRM_NAMES.twenty)).toBe('New deals start in Twenty: add the deal there and pick the partner.');
    expect(COPY.CRM_STAGES_MISSING).toBe('Every stage needs a match.');
  });

  it('words the Settings CRM panel', () => {
    const t = CRM_NAMES.twenty;
    expect(COPY.CRM_FIND(t)).toBe('Find in Twenty');
    expect(COPY.CRM_FIND_NONE(t)).toBe('Twenty has no company by that name.');
    expect(COPY.CRM_FIRST_READ(t, 1, 1)).toBe('1 deal came in from Twenty. 1 needs you.');
    expect(COPY.CRM_FIRST_READ(t, 12, 3)).toBe('12 deals came in from Twenty. 3 need you.');
    expect(COPY.CRM_FIRST_READ(t, 2, 0)).toBe('2 deals came in from Twenty.');
    expect(COPY.CRM_FIRST_READ(t, 0, 0)).toBe('No deals came in from Twenty yet.');
    expect(COPY.CRM_FIRST_READ(t, 0, 2)).toBe('No deals came in from Twenty yet. 2 need you.');
    expect(COPY.CRM_PREVIEW_TITLE(t)).toBe('PartnerStandard Desk will add to Twenty');
    expect(COPY.CRM_SET_UP(t)).toBe('Add to Twenty');
    // Twenty's field is Partner, the name Desk gives it (fix wave F5).
    expect(COPY.TWENTY_FIELD_LABEL).toBe('Partner');
    expect(COPY.CRM_FIELD_THERE(t, COPY.TWENTY_FIELD_LABEL)).toBe('Twenty already has the field Partner.');
    expect(COPY.CRM_DISCONNECT_TEXT(t, COPY.TWENTY_FIELD_LABEL)).toBe('PartnerStandard Desk stops reading Twenty. The deals stay on the list with their last values, and you change them here again. Everything in Twenty stays as it is, the field Partner too.');
    expect(COPY.CRM_STAGES_INTRO(t)).toBe('For each stage in Twenty, pick what it means for the work with the partner. For example: which of your stages means the first call with the partner has happened?');
    expect(COPY.CRM_PARTNERS_INTRO(t)).toBe('PartnerStandard Desk proposes the Twenty company with the same website or name. A partner without a match can get one later.');
    expect(COPY.CRM_LOADING(t)).toBe('Looking at Twenty…');
    expect(COPY.CRM_TOO_SLOW(CRM_NAMES.twenty)).toBe('Twenty answered too slowly. Try again in a minute.');
    expect(COPY.CRM_CONNECTED(CRM_NAMES.twenty)).toBe('Connected to Twenty. PartnerStandard Desk reads it every 15 minutes.');
    expect(COPY.CRM_KEY_SHOWN('wxyz')).toBe('Key ending in wxyz');
    expect(COPY.CRM_PICK_ONE).toBe('Pick one');
  });

  it('says the matches stay at the same address only, and why another address is refused (ruling F1)', () => {
    expect(COPY.CRM_OFF(CRM_NAMES.twenty)).toBe(
      'Twenty is disconnected. Paste a key to connect it again: at the same address the matches stay, and PartnerStandard Desk reads every partner deal again.',
    );
    expect(COPY.CRM_OTHER_ADDRESS(CRM_NAMES.twenty, 'https://crm.example.com'))
      .toBe('PartnerStandard Desk has deals from the Twenty at https://crm.example.com. Connect that address again.');
  });

  it('words the same CRM texts with HubSpot’s name', () => {
    const h = CRM_NAMES.hubspot;
    expect(COPY.CRM_FIND(h)).toBe('Find in HubSpot');
    expect(COPY.CRM_FIND_NONE(h)).toBe('HubSpot has no company by that name.');
    expect(COPY.CRM_FIRST_READ(h, 2, 1)).toBe('2 deals came in from HubSpot. 1 needs you.');
    expect(COPY.CRM_FIRST_READ(h, 0, 0)).toBe('No deals came in from HubSpot yet.');
    expect(COPY.CRM_PREVIEW_TITLE(h)).toBe('PartnerStandard Desk will add to HubSpot');
    expect(COPY.CRM_SET_UP(h)).toBe('Add to HubSpot');
    // The field by its real name: the one in use, or the one Desk makes (fix wave F5).
    expect(COPY.CRM_FIELD_THERE(h, 'Deal source')).toBe('HubSpot already has the field Deal source.');
    expect(COPY.CRM_DISCONNECT_TEXT(h, 'Deal source')).toBe('PartnerStandard Desk stops reading HubSpot. The deals stay on the list with their last values, and you change them here again. Everything in HubSpot stays as it is, the field Deal source too.');
    expect(COPY.CRM_STAGES_INTRO(h)).toContain('For each stage in HubSpot, pick');
    expect(COPY.CRM_PARTNERS_INTRO(h)).toContain('proposes the HubSpot company');
    expect(COPY.CRM_LOADING(h)).toBe('Looking at HubSpot…');
    expect(COPY.CRM_PROBLEM_CURRENCY(h, 'Rollout', 'USD')).toBe('Rollout: value in USD in HubSpot. It shows no value here and counts in no sum.');
    expect(COPY.CRM_PROBLEM_PARTNER(h, 'Rollout')).toBe('Rollout names a partner in HubSpot that isn’t matched here, or whose partnership has ended.');
    expect(COPY.CRM_PROBLEM_TWO(h, 'Rollout')).toBe('Rollout names two partners in HubSpot. It shows for neither until one is left.');
  });

  it('words HubSpot’s own texts', () => {
    expect(CRM_BIN_WORDS).toEqual({ twenty: 'trash', hubspot: 'recycling bin' });
    expect(COPY.HUBSPOT_KEY_LABEL).toBe('Service Key');
    expect(COPY.HUBSPOT_KEY_HINT).toBe('Make one in HubSpot under Development, Keys, Service Keys: Create service key, named PartnerStandard Desk. Tick read and write for deals, companies and deal properties, and read for owners.');
    expect(COPY.HUBSPOT_RIGHT_MISSING('crm.objects.deals.write')).toBe('This key lacks the right crm.objects.deals.write. Add it to the key in HubSpot, then connect again.');
    expect(COPY.HUBSPOT_PREVIEW_FIELD('Partner')).toBe('The field Partner on deals, a dropdown of your partners, described as: Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.');
    expect(COPY.HUBSPOT_FIELD_THEIRS).toBe('HubSpot has a dropdown named Partner already.');
    expect(COPY.HUBSPOT_FIELD_USE).toBe('Use this field');
    expect(COPY.HUBSPOT_FIELD_MAKE).toBe('Make a new field');
    expect(COPY.HUBSPOT_FIELD_OTHER_KIND).toBe('HubSpot has a field named Partner that isn’t a dropdown. Name the new field.');
    expect(COPY.HUBSPOT_FIELD_NAME).toBe('Name of the new field');
    expect(COPY.HUBSPOT_FIELD_NAME_TAKEN('Partner 2')).toBe('HubSpot has a field named Partner 2 already. Pick another name.');
    expect(COPY.HUBSPOT_PIPELINES_TITLE).toBe('Pipelines');
    expect(COPY.HUBSPOT_PIPELINES_INTRO).toBe('Tick the pipelines that hold partner deals, and pick the one new deals from PartnerStandard Desk go to.');
    expect(COPY.HUBSPOT_PIPELINE_FOR_NEW).toBe('New deals go here');
    expect(COPY.HUBSPOT_PIPELINES_NONE).toBe('Tick at least one pipeline, and pick one for new deals.');
    expect(COPY.HUBSPOT_PARTNERS_OURS('Partner')).toBe('Your partners are the choices of the field Partner in HubSpot. PartnerStandard Desk keeps them up to date.');
    expect(COPY.HUBSPOT_PARTNERS_INTRO).toBe('PartnerStandard Desk proposes the choice with the partner’s name. A partner without a choice gets a new one.');
    expect(COPY.HUBSPOT_PARTNERS_SHARED).toBe('Deals in HubSpot with a matched choice come in at the first read, shared with that partner.');
    expect(COPY.HUBSPOT_NEW_CHOICE).toBe('New choice');
    expect(COPY.HUBSPOT_CHOICE_TAKEN('Northwind')).toBe('HubSpot has the choice Northwind already. Pick it for this partner.');
    expect(COPY.HUBSPOT_NO_PARTNERS('Partner')).toBe('Add a partner first: the field Partner lists your partners, and HubSpot needs at least one.');
    expect(COPY.HUBSPOT_NO_PARTNERS('Deal source')).toBe('Add a partner first: the field Deal source lists your partners, and HubSpot needs at least one.');
    // A disconnected HubSpot: a Service Key, and the same account, not an address (fix wave F6).
    expect(COPY.HUBSPOT_OFF).toBe('HubSpot is disconnected. Paste a Service Key to connect it again: with a key of the same HubSpot account the matches stay, and PartnerStandard Desk reads every partner deal again.');
    expect(COPY.HUBSPOT_CURRENCY_MISSING('CHF')).toBe('HubSpot doesn’t have the currency CHF. Add it in HubSpot under Settings, Account Defaults, Currencies, then try again.');
    // No address is typed for HubSpot: its own words in place of Twenty's address texts (Ruling 25), with no "another"
    // (Ruling 26): right for a second HubSpot account and for Twenty while HubSpot's deals are on the list.
    expect(COPY.HUBSPOT_OTHER_ACCOUNT('https://app.hubspot.com/contacts/1234567'))
      .toBe('PartnerStandard Desk has deals from the HubSpot account at https://app.hubspot.com/contacts/1234567. Paste a Service Key of that account.');
    expect(COPY.HUBSPOT_UNREACHABLE).toBe('PartnerStandard Desk couldn’t reach HubSpot. Try again in a few minutes.');
    // One choice by the CRM's kind, for the commands and the screens (fix wave S8).
    expect(crmUnreachable('hubspot')).toBe(COPY.HUBSPOT_UNREACHABLE);
    expect(crmUnreachable('twenty')).toBe(COPY.CRM_UNREACHABLE(CRM_NAMES.twenty));
    // The label of the field Desk makes, unless the admin types another (owner, point 4).
    expect(COPY.HUBSPOT_FIELD_LABEL).toBe('Partner');
    // A deal at a stage the Deals file has no name for: a pipeline that isn't ticked, or a stage added since the match.
    expect(COPY.HUBSPOT_PROBLEM_STAGE('Rollout')).toBe('Rollout is in a pipeline that isn’t ticked, or at a stage that has no match. It keeps its last stage here.');
  });

  it('words the Deals page while a CRM is connected', () => {
    const crm = CRM_NAMES.twenty;
    expect(COPY.CRM_FINISH(crm)).toBe('Finish connecting Twenty on Integrations: match the stages and the partners.');
    expect(COPY.CRM_LAST_READ(crm, '27 Nov, 10:00')).toBe('Stages and values come from Twenty, last read 27 Nov, 10:00.');
    expect(COPY.CRM_NOT_READ(crm)).toBe('Stages and values come from Twenty. Not read yet.');
    expect(COPY.CRM_OPEN(crm)).toBe('Open in Twenty');
    expect(COPY.CRM_NOT_IN(crm)).toBe('Not in Twenty yet');
    expect(COPY.CRM_PROBLEMS_TITLE(crm)).toBe('Some deals from Twenty need you');
    expect(COPY.CRM_PROBLEM_STAGE('Rollout', 'Negotiation')).toBe('Rollout is at the stage Negotiation, which has no match. It keeps its last stage here.');
    expect(COPY.CRM_PROBLEM_CURRENCY(crm, 'Rollout', 'USD')).toBe('Rollout: value in USD in Twenty. It shows no value here and counts in no sum.');
    expect(COPY.CRM_PROBLEM_PARTNER(crm, 'Rollout')).toBe('Rollout names a partner in Twenty that isn’t matched here, or whose partnership has ended.');
    expect(COPY.CRM_PROBLEM_TYPE('Rollout', 'Litware')).toBe('Rollout: Litware is more than one partner type here. Which one is it?');
    expect(COPY.CRM_PROBLEM_TWO(crm, 'Rollout')).toBe('Rollout names two partners in Twenty. It shows for neither until one is left.');
    expect(COPY.CRM_PROBLEM_SAME('Rollout', 'Support plan')).toBe('Rollout may be the same deal as Support plan.');
    expect(COPY.CRM_PROBLEM_PROTECTED(crm, 'Northwind', 'Rollout', '12 Mar 2027'))
      .toBe('Twenty no longer names Northwind on Rollout; their registration protects it until 12 Mar 2027.');
    expect(COPY.CRM_PROBLEM_CLOSE_DATE(crm, 'Rollout')).toBe('Set the close date of Rollout in Twenty.');
    expect(COPY.CRM_PROBLEM_CLOSE_DATE(CRM_NAMES.hubspot, 'Rollout')).toBe('Set the close date of Rollout in HubSpot.');
    expect(COPY.CRM_MATCH_STAGES).toBe('Match the stages');
    expect(COPY.CRM_MATCH_PARTNERS).toBe('Match the partners');
  });

  it('says the Propose level covers deals from another CRM too (final wave F5)', () => {
    expect(COPY.AGENT_LEVEL_PROPOSE_TEXT).toBe('It can also propose 4C scores, moving a partner to another stage, closing a partner, signing, new partners, '
      + 'the status of a hypothesis or a market, and deals from another CRM. Each proposal waits for you in PartnerStandard Desk. Nothing changes until '
      + 'you accept it.');
  });

  it('words the Overview’s block of the CRM’s numbers', () => {
    const crm = CRM_NAMES.hubspot;
    expect(COPY.OVERVIEW_CRM_TITLE(crm)).toBe('In HubSpot');
    expect(COPY.OVERVIEW_CRM_TITLE(CRM_NAMES.twenty)).toBe('In Twenty');
    expect(COPY.OVERVIEW_CRM_WON(crm)).toBe('Won in HubSpot');
    expect(COPY.OVERVIEW_CRM_OPEN(crm)).toBe('Open in HubSpot today');
    expect(COPY.OVERVIEW_CRM_BY_PARTNER).toBe('Brought by partners');
    expect(COPY.OVERVIEW_CRM_BY_US).toBe('Brought by us, with a partner');
    expect(COPY.OVERVIEW_CRM_NOT_SET).toBe('Not set yet');
    expect([COPY.OVERVIEW_CRM_DEALS, COPY.OVERVIEW_CRM_VALUE, COPY.OVERVIEW_CRM_SHARE]).toEqual(['Deals', 'Value', 'Share']);
    expect(COPY.OVERVIEW_CRM_READ_AT('06:12')).toBe('totals of 06:12');
    expect(COPY.OVERVIEW_CRM_READ_AT('29 Nov, 06:12')).toBe('totals of 29 Nov, 06:12');
    expect(COPY.OVERVIEW_CRM_READING(crm)).toBe('Reading HubSpot…');
    expect(COPY.OVERVIEW_CRM_FAILED(crm, '06:12')).toBe('HubSpot couldn’t be read; these are the totals of 06:12.');
    expect(COPY.OVERVIEW_CRM_FIRST(crm)).toBe('PartnerStandard Desk reads HubSpot’s totals now.');
    // Nothing kept, for someone who can't read them now (final wave S6).
    expect(COPY.OVERVIEW_CRM_NONE(crm)).toBe('No totals from HubSpot yet.');
    expect(COPY.OVERVIEW_CRM_OTHER_CURRENCY(1)).toBe('1 deal in another currency is left out of the values.');
    expect(COPY.OVERVIEW_CRM_OTHER_CURRENCY(3)).toBe('3 deals in other currencies are left out of the values.');
    // A later close date too (final wave S7).
    expect(COPY.OVERVIEW_CRM_UNDATED(crm, 1)).toBe('1 won deal in HubSpot has no close date, or a later one, and is left out.');
    expect(COPY.OVERVIEW_CRM_UNDATED(crm, 4)).toBe('4 won deals in HubSpot have no close date, or a later one, and are left out.');
    expect(COPY.OVERVIEW_CRM_UNDER_ONE).toBe('under 1%');
    expect(COPY.OVERVIEW_CRM_CONNECT).toBe('Connect your CRM to see the share partners bring.');
  });

  it('names Integrations wherever the CRM, the keys and the agents are set up, and Settings for the rest (design issue 31)', () => {
    expect(COPY.AGENT_API_KEY_HELP).toBe('An API key from Integrations, under Webhooks and API, sent as "Authorization: Bearer pd_…". An app you connected to PartnerStandard Desk sends its own.');
    expect(COPY.AGENT_ALLOW_TEXT('Anna')).toBe('It acts in your name, Anna, with your access. You can turn it off in Integrations at any time.');
    expect(COPY.API_KEY_NAME_HINT('Anna')).toBe('Only Integrations shows this name, so you can tell your keys apart. Its changes show as “Desk Agent for Anna”.');
    expect(COPY.SETTINGS_INTRO).toBe('Your company, your timezone and emails, and your account. Where your work is stored, your CRM and your assistants are on Integrations.');
  });

  it('says why Desk can’t write a deal to the CRM', () => {
    expect(COPY.CRM_IN_TRASH(CRM_NAMES.twenty, 'northwind.example'))
      .toBe('Twenty has a company with the website northwind.example in its trash. Restore it there or delete it for good, then try again.');
    expect(COPY.CRM_NO_STAGE_FOR(CRM_NAMES.twenty, 'Demo')).toBe('No stage in Twenty is matched to Demo. Change the match on Integrations.');
    expect(COPY.CRM_LINK_OTHER(CRM_NAMES.twenty, 'Contoso Partners')).toBe('This deal names Contoso Partners as partner in Twenty.');
  });

  it('says why a registration can’t be accepted onto a deal on the list', () => {
    expect(COPY.REGISTRATION_ONTO_OTHER_TYPE).toBe('This deal is on your list under another partner type.');
    expect(COPY.REGISTRATION_ONTO_CLOSED).toBe('This deal is won or lost already.');
  });

  it('says where a deal from the CRM is removed, and asks who brought a deal', () => {
    expect(COPY.CRM_REMOVE_THERE(CRM_NAMES.twenty)).toBe('Remove it in Twenty, or clear its partner there.');
    expect(COPY.CRM_PROBLEM_BROUGHT_BY('Rollout')).toBe('Who brought Rollout? Set it on the deal.');
  });

  it('words the answer to a registration while Twenty is connected', () => {
    const crm = CRM_NAMES.twenty;
    expect(COPY.REGISTRATION_CRM_TITLE(crm)).toBe('In Twenty');
    expect(COPY.REGISTRATION_CRM_NO_WEBSITE(crm)).toBe('This registration has no company website to look up in Twenty.');
    expect(COPY.REGISTRATION_CRM_NONE(crm)).toBe('Twenty has no company with this website.');
    expect(COPY.REGISTRATION_CRM_NO_DEALS(crm, 'Northwind')).toBe('Northwind is in Twenty, with no open deal.');
    expect(COPY.REGISTRATION_CRM_NO_PARTNER).toBe('No partner yet');
    expect(COPY.REGISTRATION_CRM_THIS).toBe('Names this partner');
    expect(COPY.REGISTRATION_CRM_ON_LIST).toBe('Already on your list');
    expect(COPY.REGISTRATION_CRM_OTHER('Contoso Partners')).toBe('Names Contoso Partners as partner, so it can’t be linked here.');
    expect(COPY.REGISTRATION_ACCEPT_HOW).toBe('When you accept');
    expect(COPY.REGISTRATION_CRM_CREATE(crm)).toBe('Create the deal in Twenty');
    expect(COPY.REGISTRATION_CRM_CREATE_HINT(crm))
      .toBe('At the stage matched to Registered. The customer and the partner are added to Twenty when they aren’t there yet.');
    expect(COPY.REGISTRATION_CRM_LINK(crm, 'Northwind rollout')).toBe('Link to Northwind rollout in Twenty');
  });

  it('asks on Remove whether a deal from Twenty goes there too (the owner, 2026-11-29)', () => {
    const crm = CRM_NAMES.twenty;
    expect(COPY.REMOVE_CRM_TITLE('Northwind rollout')).toBe('Remove Northwind rollout from PartnerStandard Desk?');
    expect(COPY.REMOVE_CRM_MADE(crm)).toBe('PartnerStandard Desk added this deal to Twenty.');
    expect(COPY.REMOVE_CRM_TRASH(crm, CRM_BIN_WORDS.twenty)).toBe('Deleting moves it to Twenty’s trash.');
    expect(COPY.REMOVE_CRM_TRASH(CRM_NAMES.hubspot, CRM_BIN_WORDS.hubspot)).toBe('Deleting moves it to HubSpot’s recycling bin.');
    expect(COPY.REMOVE_CRM_DELETE(crm)).toBe('Also delete it in Twenty');
    expect(COPY.REMOVE_CRM_KEEP(crm)).toBe('Keep it in Twenty, without a partner');
  });

  it('words the deals that were here before Twenty was connected', () => {
    const crm = CRM_NAMES.twenty;
    expect(COPY.EARLIER_TITLE(crm)).toBe('Deals not in Twenty yet');
    expect(COPY.EARLIER_INTRO(crm)).toBe(
      'These open deals were here before Twenty was connected. Link each to its deal in Twenty, or create it there. A deal you leave stays in PartnerStandard Desk only.',
    );
    expect(COPY.EARLIER_NO_MATCH(crm)).toBe('No open deal at this customer in Twenty.');
    expect(COPY.EARLIER_LINK).toBe('Link');
    expect(COPY.EARLIER_CREATE(crm)).toBe('Create in Twenty');
    expect(COPY.EARLIER_LOOK_UP(crm)).toBe('Look up in Twenty');
    expect(COPY.EARLIER_MORE).toBe('Look up more deals');
  });

  it('says where a CRM field is changed, and labels a deal brought by nobody yet', () => {
    expect(COPY.CRM_HELD(CRM_NAMES.twenty)).toBe('Change this in Twenty.');
    expect(DEAL_BROUGHT_BY_LABELS.unset).toBe('Not set yet');
  });

  it('says a lost deal stays on the list, not that it counts: a lost deal feeds no number', () => {
    expect(COPY.DEAL_REMOVE_TEXT).toBe('A lost deal is better set to Lost, so it stays on the list.');
  });

  it('names the source for a company you worked with before', () => {
    expect(SOURCE_LABELS.existing_partner).toBe('Existing partner');
  });

  it('says which type a company already has, with the right article', () => {
    expect(COPY.ALREADY_THIS_TYPE('Acme', 'Reseller')).toBe('Acme is already a reseller.');
    expect(COPY.ALREADY_THIS_TYPE('Acme', 'OEM Partner')).toBe('Acme is already an OEM partner.');
    expect(COPY.ALREADY_THIS_TYPE('Acme', 'Integration/IPaaS Partner')).toBe('Acme is already an integration/IPaaS partner.');
    expect(COPY.ALREADY_THIS_TYPE('Acme', 'Co-Seller')).toBe('Acme is already a co-seller.');
  });

  it('puts a or an before a partner type in every sentence, and never says "an other"', () => {
    expect(COPY.ALREADY_THIS_TYPE('Acme', 'Other')).not.toContain('an other');
    expect(COPY.ALREADY_THIS_TYPE('Acme', 'Other')).toBe('Acme is already a partner.');
    expect(COPY.ROW_OTHER_TYPE('Acme', 'Reseller', 'OEM Partner')).toMatch(/as an OEM partner\.$/);
    expect(COPY.ALREADY_YOUR_TYPE('Acme', 'Reseller', 'Affiliate Partner')).toBe('Acme is already your reseller. This adds Acme as an affiliate partner.');
    expect(COPY.ALREADY_YOUR_TYPE('Acme', 'Other', 'Reseller')).toBe('Acme is already your partner. This adds Acme as a reseller.');
    expect(COPY.ALREADY_YOUR_TYPE('Acme', 'Reseller', 'Other')).toBe('Acme is already your reseller. This adds Acme as a partner.');
    expect(COPY.ROW_CLOSED('Acme', 'OEM Partner', 'Not now')).toBe('You closed Acme as an OEM partner (Not now).');
    expect(COPY.ROW_CLOSED('Acme', 'Other', 'No')).toBe('You closed Acme as a partner (No).');
    expect(COPY.ROW_CLOSED('Acme', 'Affiliate Partner', 'No')).toBe('You closed Acme as an affiliate partner (No).');
    for (const label of Object.values(PARTNER_TYPE_LABELS)) {
      for (const text of [COPY.ALREADY_THIS_TYPE('Acme', label), COPY.ROW_OTHER_TYPE('Acme', label, label), COPY.ROW_CLOSED('Acme', label, 'No'), COPY.ALREADY_YOUR_TYPE('Acme', label, label)]) {
        expect(text).not.toMatch(/\ba [aeiouAEIOU]/);
        expect(text).not.toMatch(/\ban [^aeiouAEIOU]/);
      }
    }
  });

  it('says a signed company typed as a first partner won’t be added', () => {
    expect(COPY.FIRST_PARTNER_ALREADY_SIGNED('Reseller')).toBe('Already a signed reseller. It won’t be added here.');
  });

  it('says the partner hypotheses grow before, during and after the calls (owner, 2026-11-01)', () => {
    expect(COPY.HYPOTHESES_TEXT).toBe('Who to look for, and why the partnership works for both sides. It grows before, during and after your calls, and is the profile for finding more companies like them.');
  });
});

describe('Turn off says what ends and what stays', () => {
  it('ends the person’s page and their plan links; links for a business case or a review summary stay open', () => {
    expect(COPY.ACCESS_TURN_OFF_TEXT('Lena Ortiz')).toBe(
      'Lena Ortiz can no longer open their page or their links to Mutual Action Plans, on any device. '
        + 'Links you sent for a business case or a review summary stay open. Stop those where you shared them.',
    );
  });
});

describe('what unticking ends, under the ticks', () => {
  it('says which part leaves the page, and that a link sent for a case or a summary stays open', () => {
    expect(COPY.ACCESS_LINKS_STAY).toBe(
      'Unticking a box takes that part off their page at once. A link you sent for a business case or a review summary still opens for anyone who has it. Stop it where you shared it.',
    );
  });
});

describe('the person’s page counts days and hours', () => {
  it.each([
    [0, 'A deal you register is protected for 0 days from the day you register it.'],
    [1, 'A deal you register is protected for 1 day from the day you register it.'],
    [90, 'A deal you register is protected for 90 days from the day you register it.'],
  ])('protect %i', (days, text) => expect(COPY.REGISTER_RULE_PROTECT(days)).toBe(text));
  it.each([
    [1, 'While you work on it, it can be extended once, by 1 day.'],
    [30, 'While you work on it, it can be extended once, by 30 days.'],
  ])('extend %i', (days, text) => expect(COPY.REGISTER_RULE_EXTEND(days)).toBe(text));
  it.each([
    [0, 'You get an answer within 0 hours.'],
    [1, 'You get an answer within 1 hour.'],
    [48, 'You get an answer within 48 hours.'],
  ])('answer %i', (hours, text) => expect(COPY.REGISTER_RULE_ANSWER(hours)).toBe(text));
  it.each([
    [0, 'Registered. You get an answer within 0 hours.'],
    [1, 'Registered. You get an answer within 1 hour.'],
    [48, 'Registered. You get an answer within 48 hours.'],
  ])('done %i', (hours, text) => expect(COPY.REGISTER_DONE(hours)).toBe(text));
});

describe('the deals paste help', () => {
  it('says only Customer is needed, and that a won or lost deal needs a date in Closed on', () => {
    expect(COPY.DEALS_IMPORT_HELP.endsWith('Only Customer is needed. A won or lost deal also needs a date in Closed on.')).toBe(true);
    expect(COPY.DEALS_IMPORT_HELP).toContain(`A won or lost deal also needs a date in ${COPY.DEAL_FIELD_CLOSED_ON}.`);
  });
});

describe('who can see the shared deals', () => {
  it('reads right for one, two and three names, and says where to change it', () => {
    expect(COPY.DEALS_SEEN_BY(['Ben Kim'])).toBe('Ben Kim can see this list on their own page.');
    expect(COPY.DEALS_SEEN_BY(['Lena Ortiz', 'Ben Kim'])).toBe('Lena Ortiz and Ben Kim can see this list on their own pages.');
    expect(COPY.DEALS_SEEN_BY(['Lena Ortiz', 'Ben Kim', 'Omar Haddad'])).toBe('Lena Ortiz, Ben Kim and Omar Haddad can see this list on their own pages.');
    expect(COPY.DEALS_SEEN_WHERE).toBe(`You change this under ${COPY.PEOPLE_TITLE}, with ${COPY.CHANGE_PEOPLE_BUTTON} and ${COPY.ACCESS_BUTTON}.`);
    expect(COPY.DEALS_SEEN_BY([])).toBe('');
  });
});

describe('a channel review’s seller line (final review C8)', () => {
  it('is the name, then the rest from " · " on, with what the seller did in a fixed order, or that nothing happened', () => {
    expect(COPY.REVIEW_SELLER_LINE('Lena Ortiz', true, { registered: 2, open: ['Demo'], won: [], lost: [] }))
      .toEqual({ name: 'Lena Ortiz', rest: ' · Active seller · registered 2 deals, owns 1 open deal (Demo)' });
    expect(COPY.REVIEW_SELLER_LINE('Ben Kim', false, { registered: 0, open: [], won: [], lost: [] }))
      .toEqual({ name: 'Ben Kim', rest: ' · no deal in this period' });
    const sam = COPY.REVIEW_SELLER_LINE('Sam Lee', false, {
      registered: 1, open: ['First call', 'Negotiation'], won: ['10 Oct 2026', '1 Sep 2026'], lost: ['15 Sep 2026'],
    });
    expect(sam.rest).toBe(' · registered 1 deal, owns 2 open deals (First call, Negotiation), owns 2 deals won, the last on 10 Oct 2026, owns 1 deal lost on 15 Sep 2026');
  });
});

describe('the integrations page’s words (issue 31)', () => {
  it('names an existing Desk skill for each tool that works through an assistant', () => {
    const skills = new Set(AGENT_SKILLS.map((s) => s.name));
    for (const tool of INTEGRATION_TOOLS) expect(skills.has(tool.skill), tool.id).toBe(true);
    expect(INTEGRATION_TOOLS.map((t) => t.id)).toEqual(['granola', 'orbit', 'web-search', 'another-crm']);
  });

  it('names no company outside the repo’s examples in a tool’s prompt', () => {
    const known = new Set(['Update', 'MAP', 'Tallis', 'Cloud', 'Granola', 'Which', 'Germany', 'Ask', 'Orbit', 'Do', 'Brightwater', 'Bring', 'Pipedrive']);
    for (const tool of INTEGRATION_TOOLS) {
      for (const word of tool.prompt.match(/\b[A-Z][A-Za-z]+/g) ?? []) expect(known.has(word), `${tool.id}: ${word}`).toBe(true);
    }
  });

  it('counts keys and webhooks in the singular and the plural', () => {
    expect(COPY.INTEGRATION_API_COUNT(1, 1)).toBe('1 key, 1 webhook');
    expect(COPY.INTEGRATION_API_COUNT(0, 3)).toBe('3 webhooks');
  });
});
