import { describe, expect, it } from 'vitest';
import { COPY } from './copy';
import {
  GUIDE_DIAGRAMS,
  GUIDE_DIAGRAM_IDS,
  GUIDE_WIDE_DIAGRAMS,
  GUIDE_INTRO,
  GUIDE_PAGES,
  GUIDE_PLACES,
  GUIDE_QUESTIONS,
  GUIDE_SECTIONS,
  GUIDE_SECTION_IDS,
  guideNames,
  partLines,
  ui,
  type GuideSection,
} from './guide';
import { AGENT_SKILLS, EVALUATION_LABEL, FOUR_C_LABELS, LINKS, MAP_LEARN_MORE, OPERATING_MODELS, STAGE_LABELS, STEP_LABELS, VIEW_LABELS } from '@partner-desk/method';
import { guideFor } from './guide-editions';
import { CLOSED_LABELS, CRM_NAMES, DEAL_LEAD_LABELS, DEAL_STAGE_LABELS, DEAL_STATUS_LABELS, HYPOTHESIS_STATUS_LABELS, MARKET_STATUS_LABELS, PARTNER_ACCESS_LABELS, PARTNER_VIEW_LABELS } from './option-labels';

const strongs = (s: string) => [...s.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]!);
const texts = (s: GuideSection) => [s.why, ...s.steps, ...s.appDoes, ...(s.parts ?? []).flatMap(partLines)];
const questionTexts = () => GUIDE_QUESTIONS.flatMap((q) => [q.question, q.answer]);

describe('the How it works guide', () => {
  it('has its sections in the spec order, each id once', () => {
    expect(GUIDE_SECTIONS.map((s) => s.id)).toEqual([...GUIDE_SECTION_IDS]);
  });

  it('every name the guide shows is one the app uses', () => {
    const names = guideNames();
    for (const s of GUIDE_SECTIONS) {
      for (const t of texts(s)) for (const n of strongs(t)) expect(names.has(n), `${s.id}: ${n}`).toBe(true);
      for (const w of s.where) for (const n of w.trail) expect(names.has(n), `${s.id}: ${n}`).toBe(true);
    }
    for (const t of questionTexts()) for (const n of strongs(t)) expect(names.has(n), `questions: ${n}`).toBe(true);
  });

  it('links only to the hub pages the app already uses', () => {
    const hub = new Set([...Object.values(LINKS), ...Object.values(MAP_LEARN_MORE)]);
    for (const s of GUIDE_SECTIONS) if (s.hub) expect(hub.has(s.hub), s.id).toBe(true);
  });

  it('gives every section a why, a where and at least one step, except the idea and the questions', () => {
    for (const s of GUIDE_SECTIONS) {
      expect(s.title.trim(), s.id).not.toBe('');
      expect(s.why.trim(), s.id).not.toBe('');
      if (s.id === 'the-idea' || s.id === 'questions') continue;
      expect(s.where.length, s.id).toBeGreaterThan(0);
      expect(s.steps.length + (s.parts?.length ?? 0), s.id).toBeGreaterThan(0);
    }
  });

  it('never says candidate, and never says to write the partner hypothesis only after the call', () => {
    for (const s of GUIDE_SECTIONS) {
      for (const t of [s.title, ...texts(s)]) {
        expect(t).not.toMatch(/candidate/i);
        expect(t).not.toMatch(/(write|written)[^.]*partner hypothesis[^.]*after/i);
      }
    }
    for (const t of questionTexts()) {
      expect(t).not.toMatch(/candidate/i);
      expect(t).not.toMatch(/(write|written)[^.]*partner hypothesis[^.]*after/i);
    }
  });

  it('asks nothing bigger than a short paragraph', () => {
    for (const s of GUIDE_SECTIONS) for (const t of texts(s)) expect(t.length, s.id).toBeLessThanOrEqual(400);
    for (const t of questionTexts()) expect(t.length, t.slice(0, 40)).toBeLessThanOrEqual(400);
  });

  it('answers at least the questions the spec lists, in the questions section, which has no steps', () => {
    const section = GUIDE_SECTIONS.find((s) => s.id === 'questions');
    expect(section?.steps).toEqual([]);
    expect(section?.where).toEqual([]);
    const asked = GUIDE_QUESTIONS.map((q) => q.question).join(' ');
    // Spec section 5, item 18, and the plan: closed or exited, undo a signing, correct an exit, files, a hand edit, Delete account.
    for (const topic of [/closed/i, /exited/i, /undo/i, /exit date/i, /files/i, /by hand/i, new RegExp(COPY.SETTINGS_DELETE)]) {
      expect(asked).toMatch(topic);
    }
    for (const q of GUIDE_QUESTIONS) {
      expect(q.question.trim().endsWith('?'), q.question).toBe(true);
      expect(q.answer.trim(), q.question).not.toBe('');
    }
  });

  it('says the files are the app’s database: don’t edit, move or delete them, except an admin', () => {
    const faq = GUIDE_QUESTIONS.find((q) => /by hand/i.test(q.question));
    expect(faq?.answer).toContain('Only an admin who knows what a change does should edit, move or delete its files.');
    const overview = GUIDE_SECTIONS.find((s) => s.id === 'the-idea')!.appDoes.join('\n');
    expect(overview).toContain('don’t edit, move or delete them in Drive');
  });

  it('links onboarding and reviews to their hub pages', () => {
    expect(GUIDE_SECTIONS.find((s) => s.id === 'onboarding')?.hub).toBe(MAP_LEARN_MORE.onboarding);
    expect(GUIDE_SECTIONS.find((s) => s.id === 'reviews')?.hub).toBe(MAP_LEARN_MORE.lifecycle);
  });

  it('sends every connection to Integrations, and Settings keeps only the company and the account', () => {
    const all = GUIDE_SECTIONS.flatMap(texts).join('\n');
    expect(all).not.toMatch(/Settings\*\*, then \*\*CRM|Only \*\*Settings\*\* shows|in Settings\.|If Settings then/);
    expect(all).toContain(`${ui(COPY.NAV_INTEGRATIONS)}, then ${ui(CRM_NAMES.twenty)}`);
    expect(GUIDE_SECTIONS.find((s) => s.id === 'agents')!.where[0]!.page).toBe('/integrations');
  });

  it('starts each Where line with the name of the page it links to', () => {
    const pageNames: Record<(typeof GUIDE_PAGES)[number], string> = {
      '/this-week': COPY.NAV_THIS_WEEK,
      '/partners': COPY.NAV_PARTNERS,
      '/overview': COPY.NAV_OVERVIEW,
      '/markets': COPY.NAV_MARKETS,
      '/programs': COPY.NAV_PROGRAMS,
      '/operating-models': COPY.NAV_OPERATING_MODELS,
      '/business-cases': COPY.NAV_BUSINESS_CASES,
      '/plans': COPY.NAV_PLANS,
      '/deals': COPY.NAV_DEALS,
      '/reviews': COPY.NAV_REVIEWS,
      '/call-guide': COPY.NAV_CALL_GUIDE,
      '/company-facts': COPY.NAV_COMPANY_FACTS,
      '/settings': COPY.NAV_SETTINGS,
      '/integrations': COPY.NAV_INTEGRATIONS,
    };
    for (const s of GUIDE_SECTIONS) for (const w of s.where) expect(w.trail[0], s.id).toBe(pageNames[w.page]);
  });

  it('draws the account, the markets feeding a program, how a partner ends and a MAP over time, with known diagrams only', () => {
    expect(GUIDE_SECTIONS.find((s) => s.id === 'the-idea')?.diagram).toBe('account');
    expect(GUIDE_SECTIONS.find((s) => s.id === 'programs')?.diagram).toBe('marketsFeedProgram');
    expect(GUIDE_SECTIONS.find((s) => s.id === 'closing')?.diagram).toBe('howItEnds');
    expect(GUIDE_SECTIONS.find((s) => s.id === 'reviews')?.diagram).toBe('mapOverTime');
    for (const s of GUIDE_SECTIONS) if (s.diagram) expect(GUIDE_DIAGRAM_IDS, s.id).toContain(s.diagram);
  });

  it('the guide names the third level and has a proposals line in each of the six sections', () => {
    const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
    // Agents and the API: the third level by its name on screen, and what a proposal is (agent proposals spec 10.4).
    const agents = texts(section('agents')).join('\n');
    expect(agents).toContain(ui(COPY.AGENT_LEVEL_PROPOSE));
    expect(agents).toContain('A proposal is a decision an agent asks you to make');
    for (const name of [COPY.PROPOSAL_ACCEPT, COPY.PROPOSAL_ACCEPT_SOME, COPY.PROPOSAL_REJECT]) expect(agents).toContain(ui(name));
    expect(agents).toMatch(/30 days/);
    // One line each on proposals there, in the places the screens show them.
    const one = (id: string) => {
      const lines = texts(section(id)).filter((t) => /proposal/i.test(t));
      expect(lines, id).toHaveLength(1);
      return lines[0]!;
    };
    expect(one('this-week')).toContain(ui(COPY.WEEK_PROPOSALS));
    expect(one('this-week')).toContain(ui(COPY.PROPOSAL_SHOW));
    expect(one('qualification')).toContain('desk check');
    expect(one('markets')).toContain(ui(COPY.PROPOSAL_REVIEW_COMPANIES));
    expect(one('signing')).toContain(ui(COPY.MARK_SIGNED));
    expect(one('closing')).toContain(ui(COPY.CLOSE_PARTNER));
    // A proposal of deals from another CRM (CRM numbers, Task 9): its card's button.
    expect(one('deals')).toContain(ui(COPY.PROPOSAL_REVIEW_DEALS));
  });

  it('has the deals section after onboarding and before the reviews, told with the app’s own words', () => {
    const ids = GUIDE_SECTIONS.map((s) => s.id);
    expect(ids.indexOf('deals')).toBe(ids.indexOf('onboarding') + 1);
    expect(ids.indexOf('reviews')).toBe(ids.indexOf('deals') + 1);
    const deals = GUIDE_SECTIONS.find((s) => s.id === 'deals')!;
    expect(deals.title).toBe('Deals you work on together');
    expect(deals.where).toEqual([
      { page: '/partners', trail: [COPY.NAV_PARTNERS, GUIDE_PLACES.partner, GUIDE_PLACES.partnerType, COPY.NAV_DEALS, COPY.DEALS_AREA_TITLE] },
      { page: '/deals', trail: [COPY.NAV_DEALS] },
    ]);
    const text = texts(deals).join('\n');
    for (const name of [COPY.ADD_DEAL, COPY.DEALS_PASTE, COPY.NAV_DEALS, COPY.DEALS_AREA_TITLE, DEAL_STATUS_LABELS.won]) expect(text).toContain(ui(name));
    expect(text).toContain(`Untick what you don’t want, then add the rest in one step. A won or lost deal needs a date in ${ui(COPY.DEAL_FIELD_CLOSED_ON)}.`);
    expect(text).toContain('It has no contacts at the customer, no chance of winning and no forecast.');
    // A deal's stage: the four stages, the Stage control and the board. The partner's owner's Change is told in What your partner sees.
    for (const name of [...Object.values(DEAL_STAGE_LABELS), COPY.DEAL_FIELD_STAGE, COPY.LAYOUT_BOARD, COPY.LAYOUT_LIST]) {
      expect(text, name).toContain(ui(name));
    }
    // The words of a deal's row, taken from its own copy: “Last updated by” and “(by link)”.
    expect(text).toContain(`“${COPY.DEAL_LAST_UPDATED_BY('').replace(/\.$/, '').trim()}” says who changed it last.`);
    expect(text).toContain(`with “${COPY.LINK_ACTOR('x').replace('x ', '')}” after the name.`);
    expect(text).toContain('a deal saved before deals had a stage');
    expect(text).toContain(`On the ${ui(COPY.NAV_DEALS)} tab, under each deal,`);
    expect(text).toMatch(/without a CRM/);
    expect(text).toContain(`A lost deal is better set to ${ui(DEAL_STATUS_LABELS.lost)} than removed, so it stays on the list.`);
    expect(text).not.toMatch(/still counts/);
  });

  it('tells where deals reach the scorecard, the agents and the removal of a partner type', () => {
    const section = (id: string) => texts(GUIDE_SECTIONS.find((s) => s.id === id)!).join('\n');
    const reviews = section('reviews');
    for (const name of [COPY.REVIEW_NUMBER_LABELS.dealsWon, COPY.REVIEW_NUMBER_LABELS.openDeals, COPY.REVIEW_NUMBER_LABELS.openValue]) expect(reviews).toContain(ui(name));
    expect(reviews).toMatch(/nothing is filled in by itself/i);
    // The section Deals: its name, its two marks as the page words them, and the closing line.
    expect(reviews).toContain(ui(COPY.REVIEW_AREA_DEALS));
    expect(reviews).toContain(COPY.REVIEW_DEALS_NEW);
    expect(reviews).toContain(COPY.REVIEW_DEALS_MOVED_FROM(DEAL_STAGE_LABELS.first_call));
    expect(reviews).toContain('Closing keeps the deal lines as they stand, in the MAP’s file.');
    expect(reviews).toContain(`Under ${ui(COPY.REVIEW_AREA_DEALS)}, go through the open deals by name.`);
    expect(section('deals')).toContain(`In a business review, the ${ui(COPY.REVIEW_SCORECARD)} can use the list for its deal numbers, and ${ui(COPY.REVIEW_AREA_DEALS)} goes through the deals by name.`);
    expect(section('agents')).toContain('It can never add, import or remove a deal by itself: deals it proposes wait for you.');
    expect(section('closing')).toMatch(/also removes its deals/);
  });

  it('opens with two sentences', () => {
    expect(GUIDE_INTRO.match(/[.!?](\s|$)/g)).toHaveLength(2);
  });

  it('marks a name with ui(), and knows the app’s labels and its places', () => {
    expect(ui(COPY.MARK_SIGNED)).toBe('**Mark signed**');
    const names = guideNames();
    for (const label of [
      COPY.MARK_SIGNED, STAGE_LABELS.growth, STEP_LABELS.discovery_call, VIEW_LABELS.closed, EVALUATION_LABEL, CLOSED_LABELS.not_now,
      MARKET_STATUS_LABELS.validated, HYPOTHESIS_STATUS_LABELS.holds, FOUR_C_LABELS.customerBase,
    ]) {
      expect(names.has(label), label).toBe(true);
    }
    for (const place of Object.values(GUIDE_PLACES)) {
      expect(names.has(place), place).toBe(true);
      // A description, never a button's name: it starts in lowercase ("its MAP" keeps the app's short name).
      expect(place.slice(0, 1)).toBe(place.slice(0, 1).toLowerCase());
    }
    expect(names.has('Mark as signed')).toBe(false);
  });

  it('Agents and the API is told in eight parts with two wide pictures (owner, 2026-11-14; From another CRM, 2026-11-30; Skills your assistant knows, 2026-12-03)', () => {
    const agents = GUIDE_SECTIONS.find((s) => s.id === 'agents')!;
    expect(agents.why).toMatch(/^Desk Agent is not an AI inside PartnerStandard Desk\. It is how the Desk shows any assistant or tool you connect/);
    expect(agents.parts?.map((p) => p.heading)).toEqual([
      'The big picture', 'How you connect a helper', 'What a helper may do', 'The path of a proposal', 'Which name shows where', 'Turning a helper off',
      'Skills your assistant knows', 'From another CRM',
    ]);
    expect(agents.parts?.flatMap((p) => (p.diagram ? [p.diagram] : []))).toEqual(['agentsMap', 'proposalPath']);
    expect(GUIDE_WIDE_DIAGRAMS).toEqual(['agentsMap', 'proposalPath']);
    for (const part of agents.parts ?? []) for (const line of partLines(part)) expect(line.length, line.slice(0, 40)).toBeLessThanOrEqual(400);
  });
});

describe('the guide after personal links and deal registration', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  const text = (id: string) => texts(section(id)).join('\n');
  const everyLine = () => [...GUIDE_SECTIONS.flatMap((s) => [s.title, ...texts(s)]), ...questionTexts()];

  it('What your partner sees starts with People, then Access, and is told around access per person', () => {
    const where = section('your-partner').where;
    expect(where[0]).toEqual({ page: '/partners', trail: [COPY.NAV_PARTNERS, GUIDE_PLACES.partner, COPY.PEOPLE_TITLE, COPY.CHANGE_PEOPLE_BUTTON, COPY.ACCESS_BUTTON] });
    const body = text('your-partner');
    for (const name of [COPY.ACCESS_BUTTON, PARTNER_ACCESS_LABELS.registerDeals, COPY.MAP_SEND_LINK, COPY.MAP_COPY_LINK, COPY.ACCESS_TURN_OFF, COPY.MY_REGISTRATIONS]) {
      expect(body, name).toContain(ui(name));
    }
    expect(body).toContain('Each person gets one personal link, and you choose per person what it opens.');
    expect(body).toMatch(/followed by \/p/);
    expect(body).toMatch(/replaces the one before/);
    expect(body).toMatch(/already signed in stay signed in/);
    expect(body).toMatch(/Changing a person’s email or removing them turns their access off/);
    // Turn off says what it ends, and what it leaves open.
    expect(body).toContain(`Click ${ui(COPY.ACCESS_TURN_OFF)} to end the person’s page and their links to Mutual Action Plans.`);
    expect(body).toContain('Links you sent for a business case or a review summary stay open: stop those where you shared them.');
    expect(body).not.toMatch(/To end everything/);
    // The MAP, review and case lines stay.
    for (const name of [COPY.MAP_SHARE, COPY.REVIEW_SUMMARY_SEND]) expect(body).toContain(ui(name));
  });

  it('Set up once says how a partner whose Twenty company has another website and name is matched: Find in Twenty', () => {
    expect(text('set-up')).toContain(`A partner whose company has another website and another name in Twenty: type its name there in ${ui(COPY.CRM_FIND(CRM_NAMES.twenty))}.`);
  });

  it('writing to the CRM: Accept, Remove, the earlier deals, Disconnect and Withdraw each have their line, after the line they follow', () => {
    const steps = section('deals').steps;
    const open = steps.findIndex((l) => l.startsWith('Open it, check the other deals'));
    expect(steps[open + 1]).toBe('Connected to Twenty or HubSpot, the answer also shows what the CRM has at the customer’s website: the company and its open deals. '
      + `${ui(COPY.REGISTRATION_ACCEPT)} then creates the deal in the CRM, or links it to a deal there that names no partner yet.`);
    const does = section('deals').appDoes;
    // The line on reading the CRM moved to the part With or without a CRM (2026-12-03): Remove follows the partner's owner's line.
    const before = does.findIndex((l) => l.startsWith('The deal’s owner on the partner’s side can change its next step'));
    expect(before).toBeGreaterThan(-1);
    expect(does.slice(before + 1, before + 3)).toEqual([
      `Connected to Twenty or HubSpot, ${ui(COPY.REMOVE)} on a deal from the CRM asks each time: delete it in the CRM too, which moves it to the CRM’s trash (HubSpot: its recycling bin), or keep it there without a partner.`,
      // The panel's own words, with the CRM in place of its name: its title, and the button that asks the CRM, which comes before Link.
      `Open deals you had before connecting show under “${COPY.EARLIER_TITLE('the CRM')}” on ${ui(COPY.NAV_DEALS)}: `
        + `click “${COPY.EARLIER_LOOK_UP('the CRM')}”, then link each to its deal in the CRM, or create it there.`,
    ]);
    const setUp = section('set-up').steps;
    const hubspot = setUp.findIndex((l) => l.startsWith('To fill your deals from HubSpot'));
    expect(hubspot).toBeGreaterThan(-1);
    expect(setUp[hubspot + 2]).toBe(`${ui(COPY.CRM_DISCONNECT)} stops the reading. The deals stay with their last values, and you change them here again; nothing in the CRM changes. `
      + 'To connect again, paste a new key at the same Twenty address, or a Service Key of the same HubSpot account: the matches stay.');
    expect(section('your-partner').appDoes).toContain(
      `A person can withdraw their own registration while it waits for your answer, with ${ui(COPY.MY_REGISTRATION_WITHDRAW)} beside it: in ${ui(COPY.MY_REGISTRATIONS)}, or in their company’s registrations where those take its place.`,
    );
  });

  it('no line says the partner can’t see the list; Deals says who sees what of it, and that the section says who', () => {
    for (const t of everyLine()) expect(t).not.toMatch(/Your partner can’t see the list/);
    const body = text('deals');
    expect(body).not.toContain('never this list');
    expect(body).toContain(`A person with ${ui(PARTNER_ACCESS_LABELS.registerDeals)} sees only their own registrations.`);
    expect(body).toContain(`A person with ${ui(PARTNER_ACCESS_LABELS.sharedDeals)} sees the whole list of their company, and the section says who.`);
    // Nothing about what the partner sees says “read only”: what the CRM holds is changed there (2026-12-03, With or without a CRM).
    expect(body).not.toMatch(/read only/);
    expect(body).toContain('close date and the owner on your side change in the CRM only.');
  });

  it('with both deal ticks, the registrations of their whole company take the place of their own: said in Deals and in What your partner sees', () => {
    const both = `With ${ui(PARTNER_ACCESS_LABELS.sharedDeals)} as well, the registrations of their whole company take the place of ${ui(COPY.MY_REGISTRATIONS)}.`;
    expect(text('deals')).toContain(`A person with ${ui(PARTNER_ACCESS_LABELS.registerDeals)} sees only their own registrations. ${both}`);
    expect(text('your-partner')).toContain(`sees ${ui(COPY.MY_REGISTRATIONS)}, only their own. ${both}`);
  });

  it('Deals tells Accept, Decline, the Declined filter, the waiting block and the extension without a fixed number', () => {
    const body = text('deals');
    for (const name of [COPY.REGISTRATION_ACCEPT, COPY.REGISTRATION_DECLINE, COPY.DEALS_FILTER_DECLINED, COPY.REGISTRATIONS_WAITING, COPY.NAV_COMPANY_FACTS]) {
      expect(body, name).toContain(ui(name));
    }
    expect(body).toContain(`Pick ${ui(COPY.ALL)}, ${ui(DEAL_STATUS_LABELS.open)}, ${ui(DEAL_STATUS_LABELS.won)}, ${ui(DEAL_STATUS_LABELS.lost)} or ${ui(COPY.DEALS_FILTER_DECLINED)} to filter.`);
    expect(body).toContain(`“${COPY.REGISTRATION_EXTEND(2).replace(' 2 days', '')}”`);
    expect(body).not.toMatch(/Extend by \d+/);
    expect(body).not.toMatch(/\b30 days/);
    expect(body).toMatch(/with 0 days there is no button/);
  });

  it('Set up once says what Deal registration in Company facts is for', () => {
    const body = text('set-up');
    expect(body).toContain(`${ui(COPY.FACTS_DEALS)} in ${ui(COPY.NAV_COMPANY_FACTS)} is what a person at your partner reads before they register a deal`);
  });

  it('This week names the registrations that wait and the count beside it', () => {
    const body = text('this-week');
    expect(body).toContain(ui(COPY.WEEK_REGISTRATIONS));
    expect(body).toMatch(/Registrations[^\n]*come first/);
    expect(body).not.toMatch(/count beside[^\n]*includes them/);
    // Proposals come next, and the one sentence on the count says both.
    const lines = texts(section('this-week'));
    expect(lines.filter((l) => /^\*\*Proposals\*\*, first when any wait/.test(l))).toHaveLength(0);
    expect(lines.filter((l) => /proposal/i.test(l))).toHaveLength(1);
    expect(lines.find((l) => /proposal/i.test(l))).toMatch(/come next/);
    expect(lines.filter((l) => /how many registrations and proposals wait/.test(l))).toHaveLength(1);
    expect(lines.find((l) => /how many registrations and proposals wait/.test(l))).toMatch(/beside/);
  });

  it('your-partner: a new link at /p comes only for a link unused for 90 days, said for both editions', () => {
    const lines = texts(section('your-partner'));
    const signIn = lines.find((l) => /followed by \/p/.test(l))!;
    expect(signIn).toBe(
      'Their link email names where the person signs in: the app’s address followed by /p. When their link goes unused for 90 days, '
        + `they type their work email there and get a new one. A link you turned off, or one whose person’s email changed, gets none that way: send them a new link under ${ui(COPY.PEOPLE_TITLE)}.`,
    );
    // Not "your address": hosted, the address is PartnerStandard Desk's, not the company's.
    for (const t of everyLine()) expect(t).not.toMatch(/at your address/);
  });

  it('your-partner: Send link needs email, a personal link goes unused for 90 days, and the answer is emailed', () => {
    const lines = texts(section('your-partner'));
    expect(lines.find((l) => l.includes(ui(PARTNER_ACCESS_LABELS.registerDeals)))).toMatch(/Send link\*\* works when the app can send email/);
    expect(lines).toContain('A personal link stops working when it goes unused for 90 days.');
    expect(lines).toContain('When you answer a registration, the person gets an email with your answer, if the app can send email.');
  });

  it('Agents: a helper reads registrations at every level, and never answers one or gives access', () => {
    const body = text('agents');
    expect(body).toContain(`On registrations, a helper can read them at every level, even ${ui(COPY.AGENT_LEVEL_READ)}. It never accepts or declines one and never gives a person access.`);
  });

  it('your-partner: the stage shows, and the deal’s owner at the partner changes its next step', () => {
    const body = text('your-partner');
    expect(body).not.toContain('They can’t change any of it.');
    expect(body).toContain(`The person you named as a deal’s ${ui(COPY.DEAL_FIELD_PARTNER_OWNER)} can change its next step there with ${ui(COPY.PARTNER_NEXT_STEP_CHANGE)}, while the deal is open and your partnership runs. Nothing else there can be changed. To stop it for one person, name another owner on the deal, or untick ${ui(PARTNER_ACCESS_LABELS.registerDeals)} and ${ui(PARTNER_ACCESS_LABELS.sharedDeals)}.`);
    expect(body).toContain(`In ${ui(COPY.MY_REGISTRATIONS)}, an accepted registration shows, while the deal is open, its stage, its next step and until when it is protected. Once the deal is won or lost, it shows the day it was won or lost.`);
    expect(body).toContain('each with its stage and its next step,');
    expect(body).toContain('while the deal is open and your partnership runs.');
  });

  it('agents: a helper moves a deal’s stage at level change, never a partner’s, and never adds, imports or removes a deal by itself', () => {
    const body = text('agents');
    expect(body).toContain('move a partner to another stage');
    expect(body).toContain('its stage too');
    expect(body).toContain('It can never add, import or remove a deal by itself: deals it proposes wait for you.');
    expect(body).not.toContain('move a stage or');
    expect(body).toContain('sign, close a partner, move a partner to another stage');
  });

  it('names the tick, the person’s page and the declined reason as the screens do', () => {
    const body = text('your-partner');
    expect(body).toMatch(/You get an answer by/);
    expect(body).toMatch(/An answer was due/);
    expect(body).toMatch(/Declined: the reason, as a sentence, and your own line/);
    expect(body).toMatch(/“12\.000”/);
    expect(body).not.toMatch(/partner manager sees/);
  });
});

describe('the guide after the one view (partner access, part 2)', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  const text = (id: string) => texts(section(id)).join('\n');

  it('What your partner sees names the four ticks and the menu, as the screens do', () => {
    const body = text('your-partner');
    for (const name of Object.values(PARTNER_ACCESS_LABELS)) expect(body, name).toContain(ui(name));
    // The page opens the ticks and the MAP the person is in (the plan is not a tick); the menu only when there is more
    // than one of these, and never said to hold all four.
    expect(body).toContain(`Their page opens what you ticked, and a MAP when they are in its People and have a link to it. With more than one of these, it starts with a short menu, such as ${ui(PARTNER_VIEW_LABELS.deals)} and ${ui(PARTNER_VIEW_LABELS.plan)}.`);
    expect(body).not.toContain('and the MAP they are in.');
    expect(body).not.toMatch(/short menu: /);
  });

  it('the ticks: what unticking ends, and what it does not', () => {
    const steps = section('your-partner').steps;
    expect(steps).toContain('Untick one to take it off their page at once. A link you sent for a business case or a review summary still opens for anyone who has it: stop it where you shared it.');
    const ticks = steps.find((l) => l.startsWith('There are four boxes:'))!;
    // Four boxes, and you tick the ones their page should open: never read as "tick all four".
    expect(ticks).toContain(`There are four boxes: ${ui(PARTNER_ACCESS_LABELS.registerDeals)}, ${ui(PARTNER_ACCESS_LABELS.sharedDeals)}, ${ui(PARTNER_ACCESS_LABELS.businessCase)} and ${ui(PARTNER_ACCESS_LABELS.reviewSummaries)}. Tick the ones their page should open.`);
    expect(ticks).not.toMatch(/^Tick what their page opens/);
    expect(ticks).toContain('The first time, the ticks start from the person’s role.');
    expect(steps.indexOf(ticks) + 1).toBe(steps.indexOf('Untick one to take it off their page at once. A link you sent for a business case or a review summary still opens for anyone who has it: stop it where you shared it.'));
    expect(text('your-partner')).not.toContain(`Tick ${ui(PARTNER_ACCESS_LABELS.registerDeals)}, then click`);
  });

  it('a MAP link opens only the MAP, as before, and no line says it opens their page', () => {
    const lines = texts(section('your-partner'));
    expect(lines.join('\n')).toContain('Their MAP link opens only the MAP, as before.');
    for (const s of GUIDE_SECTIONS) for (const t of texts(s)) expect(t, s.id).not.toMatch(/MAP link[^.]*opens (their|the person’s) page/);
  });

  it('states as built: one case or one summary is still a list, the old link stops working even when the new one’s email fails, and a customer can be registered again', () => {
    const body = text('your-partner');
    expect(body).toMatch(/also when there is only one/);
    expect(body).toContain(`When you send a new link, the old one stops working at once, also when the new one’s email can’t be sent. Then click ${ui(COPY.MAP_COPY_LINK)} and send it yourself.`);
    expect(body).not.toMatch(/A new link ends the one before/);
    // A case's control is Stop sharing; a summary's is to turn off its link.
    expect(body).toContain('Stop sharing a case, or turn off a summary’s link, and it leaves their page.');
    expect(text('deals')).toMatch(/won, lost or removed, they can register it again/);
  });
});

describe('the guide after the Strategy overview', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  const lines = (id: string) => texts(section(id));

  it('puts All partners at once right after Programs, on the Overview page, with its hub page', () => {
    // Operating models sit between Programs and the Overview (the operating-models plan, task 10: changed on purpose).
    expect(GUIDE_SECTION_IDS.indexOf('operating-models')).toBe(GUIDE_SECTION_IDS.indexOf('programs') + 1);
    expect(GUIDE_SECTION_IDS.indexOf('overview')).toBe(GUIDE_SECTION_IDS.indexOf('programs') + 2);
    expect(GUIDE_PAGES).toContain('/overview');
    const overview = section('overview');
    expect(overview.title).toBe('All partners at once');
    expect(overview.where).toEqual([{ page: '/overview', trail: [COPY.NAV_OVERVIEW] }]);
    expect(LINKS.partnerActivation).toBe('https://pro.partnerstandard.com/glossary/partner-activation');
    expect(overview.hub).toBe(LINKS.partnerActivation);
    expect(overview.why).toBe(`The ${ui(COPY.NAV_OVERVIEW)} shows all your partners at once, so you see whether the program works and which rule may need a change.`);
    expect(overview.steps).toEqual([
      `Click ${ui(COPY.NAV_STRATEGY)} at the top of the sidebar, then ${ui(COPY.NAV_OVERVIEW)}.`,
      `Pick ${ui(COPY.OVERVIEW_PERIOD_CHOICES.quarter)}, ${ui(COPY.OVERVIEW_PERIOD_CHOICES['last-quarter'])} or ${ui(COPY.OVERVIEW_PERIOD_CHOICES['last-12-months'])}.`,
      'Click a number to see the partners behind it.',
      `Work through ${ui(COPY.OVERVIEW_TO_CHECK)} and decide what to change: a market’s partner hypotheses, the bar for signing, onboarding, a business case or a program.`,
    ]);
  });

  it('says each check in the owner’s words with its limits, and that a check only advises', () => {
    // The CRM's numbers follow them, as the last line (the guide after the CRM's numbers, below).
    expect(section('overview').appDoes.slice(0, 6)).toEqual([
      `A market where 5 or more partners reached ${ui(STEP_LABELS.qualification)} and none signed.`,
      'A partner hypothesis that 2 or more reviews in the period say doesn’t hold.',
      'A program where fewer than half of the partners signed 90 days ago or more have a deal on the list. Channel and service programs only.',
      'A program where 3 or more reviews held in the period had a target for deals won, and more than half of them won fewer.',
      `Signed partners with no change to their MAP, no deal or registration and no held business review for 90 days. Click ${ui(COPY.NAV_PARTNERS)} at the end of the row to open that page with ${ui(COPY.FILTER_NO_ACTIVITY)} on; ${ui(COPY.NAV_THIS_WEEK)} has the same list, with a step to pick for each.`,
      'A check only advises. It changes nothing, and it goes away when the numbers change.',
    ]);
  });

  it('tells the two parts of the sidebar in the idea', () => {
    expect(lines('the-idea')).toContain(
      `The sidebar has two parts. ${ui(COPY.NAV_OPERATIONS)} is the work on one partner, again and again. `
        + `${ui(COPY.NAV_STRATEGY)} is the rules for all partners: ${ui(COPY.NAV_OVERVIEW)}, ${ui(COPY.NAV_MARKETS)}, ${ui(COPY.NAV_PROGRAMS)} and ${ui(COPY.NAV_OPERATING_MODELS)}. `
        + 'The switch at the top of the sidebar moves between them, and it follows the page you open.',
    );
  });

  it('explains the page finder and both keyboard shortcuts', () => {
    expect(lines('the-idea').join(' ')).toContain(`${ui(COPY.NAV_FIND_PAGE)} in the sidebar, or press Ctrl+K (Command+K on a Mac)`);
  });

  it('says in Markets and in Programs, one line each, what To check says about them', () => {
    const about = (id: string) => lines(id).filter((l) => l.includes(ui(COPY.OVERVIEW_TO_CHECK)));
    expect(about('markets')).toEqual([
      `On the ${ui(COPY.NAV_OVERVIEW)}, ${ui(COPY.OVERVIEW_TO_CHECK)} says when a market’s partners don’t sign, or reviews say a partner hypothesis doesn’t hold.`,
    ]);
    expect(about('programs')).toEqual([
      `On the ${ui(COPY.NAV_OVERVIEW)}, ${ui(COPY.OVERVIEW_TO_CHECK)} says when a program’s signed partners have no deal after 90 days, or its reviews fall short of their target.`,
    ]);
  });

  it('exit: the stage can move to Exit from any stage after signing, not one stage at a time', () => {
    const body = lines('exit').join('\n');
    expect(body).not.toContain('one stage at a time');
    expect(body).toContain(`from any stage after signing`);
    expect(body).toContain(ui(STAGE_LABELS.exit));
  });

  it('says where the waiting count shows while Strategy shows', () => {
    expect(lines('this-week')).toContain(
      `While you are in ${ui(COPY.NAV_STRATEGY)}, the number of what waits for you shows on ${ui(COPY.NAV_OPERATIONS)} at the top of the sidebar.`,
    );
  });

  it('This week says Undo takes back the step, the date or the exit and puts the partner back on the list', () => {
    const line = section('this-week').appDoes.find((l) => l.startsWith(ui(COPY.WEEK_QUIET_ADD_STEP)));
    expect(line).toContain(`${ui(COPY.UNDO)} takes back the step, the date or the exit, and puts the partner back on the list.`);
    expect(line).not.toContain('stays off the list');
  });

  it('the MAP says Undo after a change also puts back its health', () => {
    expect(section('map').appDoes).toContain(`${ui(COPY.UNDO)} after a change also puts back the MAP’s health, as it was before the change.`);
  });

  it('tells agents they read the Overview, as they read deals and registrations', () => {
    const may = section('agents').parts!.find((p) => p.heading === 'What a helper may do')!;
    expect(may.lines).toContain(`On the ${ui(COPY.NAV_OVERVIEW)}, a helper reads the same numbers and checks you see, at every level, even ${ui(COPY.AGENT_LEVEL_READ)}.`);
  });
});

describe('the guide after the joint pipeline, part 1', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  const text = (id: string) => texts(section(id)).join('\n');
  const PO = ui(COPY.DEAL_FIELD_PARTNER_OWNER);

  it('your-partner: accepting a registration names who registered it as the deal’s partner’s owner, right before who may change its next step', () => {
    expect(text('your-partner')).toContain(`Accepting a registration names the person who registered it as the deal’s ${PO}. The person you named as a deal’s ${PO} can change its next step there`);
  });

  it('deals: the Stage control is on the Deals tab, and the row says since when once that is known', () => {
    const step = section('deals').steps.find((l) => l.startsWith('As the deal moves'))!;
    expect(step).toContain(`As the deal moves, change its ${ui(COPY.DEAL_FIELD_STAGE)} in its row on the ${ui(COPY.NAV_DEALS)} tab: `);
    expect(step).not.toContain('on the partner type, change');
    // A deal saved before deals had a stage has no "since" until it moves.
    expect(step).toContain('Beside the stage, the row says since when the deal is in it, once that is known.');
  });

  it('agents: proposing names closing a partner, never closing alone, now that a helper may close a deal', () => {
    const propose = section('agents').parts!.flatMap((p) => p.table?.rows ?? []).find((row) => row[0] === ui(COPY.AGENT_LEVEL_PROPOSE))!;
    expect(propose[1]).toContain('a partner’s step or stage, closing a partner, signing');
    expect(propose[1]).not.toMatch(/closing,/);
  });

  it('agents: the Propose level names deals from another CRM, as the allow page and Integrations do (final wave F5)', () => {
    const propose = section('agents').parts!.flatMap((p) => p.table?.rows ?? []).find((row) => row[0] === ui(COPY.AGENT_LEVEL_PROPOSE))!;
    expect(propose[1]).toBe('Also propose decisions: 4C scores, a partner’s step or stage, closing a partner, signing, new partners, the status of a '
      + 'hypothesis or a market, or deals from another CRM. Each one waits for you.');
    expect(COPY.AGENT_LEVEL_PROPOSE_TEXT).toContain('deals from another CRM');
  });
});

describe('the guide after the joint pipeline, part 2: a review’s deal lines on the partner’s page', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  const SD = ui(PARTNER_ACCESS_LABELS.sharedDeals);
  const OLD_SUMMARY_LINE = 'The summary shows what was done and what wasn’t, the commitments, the blockers and the next review. The partner hypothesis, the decisions and the relationship note stay with you. Sending again turns the earlier link off.';

  it('your-partner: with See all shared deals, a summary on their page shows the review’s deal lines below it; its own link never does', () => {
    const lines = texts(section('your-partner'));
    const body = lines.join('\n');
    expect(body).toContain(`With ${SD} as well, a summary on their page shows below it the review’s deal lines, as they stood when the review was closed, without values. The summary’s own link never shows them.`);
    // Right after the line that says what Review summaries opens.
    const summaries = lines.findIndex((l) => l.includes(`With ${ui(PARTNER_ACCESS_LABELS.reviewSummaries)}, each summary you sent, as its link shows it.`));
    expect(summaries).toBeGreaterThanOrEqual(0);
    expect(lines[summaries + 1]?.startsWith(`With ${SD} as well, a summary on their page`), lines[summaries + 1]).toBe(true);
    // The summary line says of the deals what is true: what stays with you is only ours, and the summary lists none.
    expect(lines).toContain('The summary shows what was done and what wasn’t, the commitments, the blockers and the next review. The partner hypothesis, the decisions and the relationship note stay with you. The summary itself lists no deals. Sending again turns the earlier link off.');
    expect(lines).not.toContain(OLD_SUMMARY_LINE);
    for (const t of lines) expect(t).not.toMatch(/deals[^.]*stay with you/i);
  });

  it('says the lines are as they stood when the review was closed, which can be after its Held on day', () => {
    expect(COPY.REVIEW_DEALS_KEPT_TEXT).toBe('As they stood when the review was closed.');
    expect(COPY.PARTNER_REVIEW_DEALS_TEXT).toBe('The deals you work on together, as they stood when the review was closed.');
    expect(texts(section('reviews'))).toContain(
      'Closing keeps the deal lines as they stand, in the MAP’s file. A held review shows them as they were when the review was closed, without values. If the deals can’t be read at that moment, the review still closes and says it kept none.',
    );
    for (const id of ['reviews', 'your-partner']) expect(texts(section(id)).join('\n')).not.toMatch(/that day, without values/);
  });

  it('the Send summary dialog says the same: the summary lists no deals, and who sees them on their own page', () => {
    expect(COPY.REVIEW_SUMMARY_SEND_TEXT).toBe(
      'Each person gets a link to a one-page summary: what was done, the commitments, the blockers and the next review. '
        + 'The partner hypothesis, the decisions and the relationship note stay with you. The summary itself lists no deals. '
        + `A person with ${PARTNER_ACCESS_LABELS.reviewSummaries} and ${PARTNER_ACCESS_LABELS.sharedDeals} sees the review’s deal lines below it, on their own page.`,
    );
    expect(COPY.REVIEW_SUMMARY_SEND_TEXT).not.toMatch(/deals[^.]*stay with you/i);
  });
});

describe('the guide names the tab of the partner page where each step is', () => {
  const where = (id: string, page: string) => GUIDE_SECTIONS.find((s) => s.id === id)!.where.filter((w) => w.page === page);
  const T = GUIDE_PLACES;
  it('puts the tab label after the partner type in each trail', () => {
    expect(where('discovery-call', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, STAGE_LABELS.recruitment, COPY.LOG_CALL]);
    expect(where('qualification', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, STAGE_LABELS.recruitment, COPY.QUALIFICATION_TITLE]);
    expect(where('map', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, COPY.MAP_TITLE, COPY.START_MAP]);
    expect(where('onboarding', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, COPY.MAP_TITLE, COPY.OPEN_MAP]);
    expect(where('business-cases', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, COPY.NAV_BUSINESS_CASES, COPY.NEW_CASE]);
    expect(where('expansion', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, COPY.NAV_BUSINESS_CASES, COPY.NEW_CASE]);
    expect(where('reviews', '/partners')[0]!.trail).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, COPY.NAV_REVIEWS, COPY.MAP_PREPARE_REVIEW]);
  });
  it('leaves signing, closing and exit in the header', () => {
    for (const [id, button] of [['signing', COPY.MARK_SIGNED], ['closing', COPY.CLOSE_PARTNER], ['exit', COPY.MARK_EXITED]] as const) {
      expect(where(id, '/partners')[0]!.trail, id).toEqual([COPY.NAV_PARTNERS, T.partner, T.partnerType, button]);
    }
  });
  it('names the tab, on the X tab, in every step that sends the reader into one, and Change before Access', () => {
    const text = (id: string) => texts(GUIDE_SECTIONS.find((s) => s.id === id)!).join('\n');
    expect(text('signing')).toContain(`change its ${ui(COPY.FIELD_LEVEL)} on the ${ui(COPY.PROGRAM_TITLE)} tab`);
    expect(text('expansion')).toContain(`change its ${ui(COPY.FIELD_LEVEL)} on the ${ui(COPY.PROGRAM_TITLE)} tab`);
    expect(text('deals')).toContain(`change its ${ui(COPY.DEAL_FIELD_STAGE)} in its row on the ${ui(COPY.NAV_DEALS)} tab`);
    expect(text('expansion')).toContain(`on the ${ui(STAGE_LABELS.recruitment)} tab, under ${ui(COPY.MARKETS_TITLE)}, pick it in ${ui(COPY.ADD_TO_MARKET)}`);
    const rec = ui(STAGE_LABELS.recruitment);
    expect(text('discovery-call')).toContain(`add it on the ${rec} tab, under ${ui(COPY.MARKETS_TITLE)}, with ${ui(COPY.ADD_TO_MARKET)}`);
    expect(text('researched')).toContain(`On the partner’s ${rec} tab, score what you can see from outside in the ${ui(COPY.DESK_TITLE)}`);
    expect(text('discovery-call')).toContain(`On the partner’s ${rec} tab, under ${ui(COPY.CALLS_TITLE)}, click ${ui(COPY.LOG_CALL)}`);
    expect(text('qualification')).toContain(`waits in the desk check, on the ${rec} tab:`);
    expect(text('map')).toContain(`answer ${ui(COPY.YES)} on the partner’s ${ui(COPY.MAP_TITLE)} tab`);
    expect(text('business-cases')).toContain(`On the partner’s ${ui(COPY.NAV_BUSINESS_CASES)} tab, under ${ui(COPY.CASE_AREA_TITLE)}, click ${ui(COPY.NEW_CASE)}`);
    expect(text('deals')).toContain(`On the ${ui(COPY.NAV_DEALS)} tab, that row then says who`);
    expect(text('reviews')).toContain(`Click ${ui(COPY.MAP_PREPARE_REVIEW)} on the ${ui(COPY.NAV_REVIEWS)} tab, under ${ui(COPY.REVIEW_AREA_TITLE)}`);
    expect(text('reviews')).toContain(`On the ${ui(COPY.NAV_REVIEWS)} tab, ${ui(COPY.REVIEW_AREA_TITLE)} lists the held`);
    // The steps that send the reader into a work tab name it too (final review).
    expect(text('deals')).toContain(`Open the partner type of a signed partner. On the ${ui(COPY.NAV_DEALS)} tab, under ${ui(COPY.DEALS_AREA_TITLE)}, click ${ui(COPY.ADD_DEAL)}.`);
    expect(text('expansion')).toContain(`Make a business case for the idea: on the ${ui(COPY.NAV_BUSINESS_CASES)} tab, under ${ui(COPY.CASE_AREA_TITLE)}, click ${ui(COPY.NEW_CASE)}.`);
    expect(text('qualification')).toContain(`On the ${rec} tab, under ${ui(COPY.QUALIFICATION_TITLE)}, score the four Cs again`);
    expect(text('onboarding')).toContain(`On the partner type’s ${ui(COPY.MAP_TITLE)} tab, click ${ui(COPY.OPEN_MAP)}.`);
    expect(text('map')).toContain(`click ${ui(COPY.START_MAP)} on the ${ui(COPY.MAP_TITLE)} tab.`);
    // One way of saying it: "on the X tab", as "on the market’s Hypotheses tab".
    for (const section of GUIDE_SECTIONS) expect(texts(section).join('\n'), section.id).not.toMatch(/in the tab /i);
    const yours = text('your-partner');
    expect(yours).toContain(`under ${ui(COPY.PEOPLE_TITLE)}, click ${ui(COPY.CHANGE_PEOPLE_BUTTON)}, then click ${ui(COPY.ACCESS_BUTTON)}`);
  });
});

describe('the guide after the operating models', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  const lines = (id: string) => texts(section(id));
  const text = (id: string) => lines(id).join('\n');
  const M = OPERATING_MODELS;
  const L = DEAL_LEAD_LABELS;
  const THREE_AREAS = `Three areas of a review (${ui(COPY.REVIEW_AREA_RESULTS)}, ${ui(COPY.REVIEW_AREA_NEXT)}, ${ui(COPY.REVIEW_AREA_BLOCKERS)}) each show one question of the category.`;

  it('Operating models come right after Programs, on their page, with the operating model’s hub', () => {
    expect(GUIDE_SECTION_IDS.indexOf('operating-models')).toBe(GUIDE_SECTION_IDS.indexOf('programs') + 1);
    expect(GUIDE_PAGES).toContain('/operating-models');
    const s = section('operating-models');
    expect(s.title).toBe(COPY.NAV_OPERATING_MODELS);
    expect(s.where).toEqual([{ page: '/operating-models', trail: [COPY.NAV_OPERATING_MODELS] }]);
    expect(s.hub).toBe(MAP_LEARN_MORE.map);
    expect(s.steps[0]).toBe(`On ${ui(COPY.NAV_OPERATING_MODELS)}, pick ${ui(M.channel.title)}, ${ui(M.service.title)}, ${ui(M.marketing.title)} or ${ui(M.product.title)}.`);
    expect(s.appDoes).toHaveLength(4);
  });

  it('Operating models says where to read a model, which three areas ask, and the partner type’s link (final review C1, C4)', () => {
    const s = section('operating-models');
    expect(s.why).toContain(`and you read it on ${ui(COPY.NAV_OPERATING_MODELS)}.`);
    expect(s.appDoes[2]).toBe(`${THREE_AREAS.replace('.', ', under the area’s title.')} Your answers go in the area: a note, a blocker or a commitment.`);
    expect(s.appDoes[3]).toContain(`On a partner, the top of its partner type links to its model, for a reseller ${ui(COPY.OPERATING_MODEL_NAME(M.channel.title))}.`);
    expect(text('operating-models')).not.toMatch(/today|you read it here/);
  });

  it('Programs says which types have one and what a technology or integration program starts with; Operating models says a program names its model', () => {
    const programs = section('programs');
    expect(programs.why).toBe('A program is what you offer the partners of one type: why they join, the levels and the money. Every partner type can have one except OEM, Data and Other, which are negotiated one by one. Markets feed channel and service programs: when a partner from a market signs, the app proposes the program that market feeds.');
    const sheet = programs.appDoes.findIndex((l) => l.includes(ui(COPY.PROG_SHEET_TITLE)));
    expect(programs.appDoes[sheet + 1]).toBe('A technology or integration program starts with two levels by shared customers: Registered asks for a working integration, Preferred for shared customers who use it. Its partners are usually not paid.');
    expect(section('operating-models').appDoes[3]).toContain('A program says which model its partners follow. On a partner,');
    expect(text('operating-models')).not.toContain('A program of a channel, service or marketing type');
  });

  it('Programs says markets feed only channel and service programs', () => {
    const programs = section('programs');
    expect(programs.steps).toContain(`For a channel or service program, set ${ui(COPY.FEEDS_PROGRAM)} on each market of that type, on its ${ui(COPY.TAB_MARKET_HYPOTHESIS)} tab.`);
    expect(programs.appDoes).toContain('A box at the top of every program page shows how many partners are at each level, and for a channel or service program which markets feed it.');
  });

  it('the idea names it under Strategy', () => {
    expect(lines('the-idea').join('\n')).toContain(`${ui(COPY.NAV_PROGRAMS)} and ${ui(COPY.NAV_OPERATING_MODELS)}.`);
  });

  it('Markets says markets are for channel and service partners', () => {
    expect(lines('markets')).toContain(
      `Markets are for channel and service partners. A product, marketing or Other partner has no market, and its ${ui(COPY.MARKETS_TITLE)} says so.`,
    );
    expect(COPY.MARKETS_FOR_CHANNEL_SERVICE).toBe('Markets are for channel and service partners.');
  });

  it('map and onboarding say the suggestions follow the category', () => {
    const line = 'The suggested activities, milestones and exit triggers follow the partner’s category, as its operating model lists them.';
    expect(section('map').appDoes).toContain(line);
    expect(section('onboarding').appDoes).toContain(line);
  });

  it('reviews names the category’s numbers, a share, the questions and the sellers', () => {
    const body = text('reviews');
    // Changed on purpose (final review C1): the two numbers, then the rate worked out from them; only three areas ask.
    expect(body).toContain(`The ${ui(COPY.REVIEW_SCORECARD)} starts with the partner category’s numbers, for a channel partner ${ui(M.channel.scorecard[0]!.name)} and ${ui(M.channel.scorecard[1]!.name)}, then ${ui(M.channel.scorecard[2]!.name)}, worked out from the two.`);
    expect(body).toContain(THREE_AREAS);
    expect(body).not.toContain('Each area shows');
    expect(body).toContain(`Set the ticks in People with ${ui(COPY.REVIEW_SELLERS_CHANGE)} before you use the number. A held review keeps the number, not the names.`);
    // After the step about the deals' numbers, before the hypothesis step.
    const at = (start: string) => section('reviews').steps.findIndex((l) => l.startsWith(start));
    expect(at('The ')).toBeGreaterThan(at('For the deals'));
    expect(at('In a channel review')).toBe(at('The ') + 1);
  });

  it('deals tells the agreement, a stage’s lead and one deal’s change', () => {
    const body = text('deals');
    expect(body).toContain(`click ${ui(COPY.EDIT)} and set who leads each stage: ${ui(L.us)}, ${ui(L.partner)} or ${ui(L.together)}. Closing goes with ${ui(DEAL_STAGE_LABELS.negotiation)}.`);
    expect(body).toContain(`pick another lead in its ${ui(COPY.DEAL_FIELD_LEAD)}: it shows “${COPY.DEAL_LEAD_CHANGED}” until the deal moves to another stage, then the agreement applies again.`);
    // Only the partner's Deals tab rows and the board's cards show the lead (final review C3), not the Deals list's rows.
    expect(body).toContain(`Each open deal’s row on the partner’s ${ui(COPY.NAV_DEALS)} tab and its card on the ${ui(COPY.LAYOUT_BOARD)} show who leads its stage now.`);
  });

  it('your-partner: the agreement on their page, the numbers only with the scorecard', () => {
    expect(lines('your-partner')).toContain(
      `With ${ui(PARTNER_ACCESS_LABELS.sharedDeals)}, their page shows how you work deals together and who leads each open deal’s stage, in their words. They change neither. `
        + `A summary sent with ${ui(COPY.REVIEW_SUMMARY_INCLUDE_SCORECARD)} shows the category’s numbers and shares; the questions and the seller list stay with you.`,
    );
  });

  it('agents names get_operating_model, get_deal_flow and set_deal_flow', () => {
    const may = section('agents').parts!.find((p) => p.heading === 'What a helper may do')!;
    const joined = (may.lines ?? []).join('\n');
    for (const tool of ['get_operating_model', 'get_deal_flow', 'set_deal_flow']) expect(joined).toContain(tool);
    expect(joined).toContain('A review’s numbers must be the partner category’s: another is refused.');
  });

  it('never calls a deal’s stage a partner’s stage, and uses no em dash', () => {
    for (const id of ['operating-models', 'deals', 'reviews', 'your-partner']) expect(text(id), id).not.toMatch(/—/);
    // The check the title promises (final review C9): these sections speak of a deal's stage, never of a partner's.
    for (const id of ['operating-models', 'deals', 'reviews', 'your-partner']) expect(text(id), id).not.toMatch(/partner[’']s stage/i);
    expect(text('operating-models')).not.toMatch(/candidate/i);
  });

  it('guideNames holds the models’ titles and scorecard names and the lead labels', () => {
    const names = guideNames();
    for (const m of Object.values(M)) {
      expect(names.has(m.title)).toBe(true);
      for (const n of m.scorecard) expect(names.has(n.name), n.name).toBe(true);
    }
    for (const l of Object.values(L)) expect(names.has(l)).toBe(true);
  });
});

describe('the guide after the HubSpot connection', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;

  it('Set up once says how to connect HubSpot, after Twenty’s line: the Service Key and its rights, the field, the pipelines and the stages', () => {
    const steps = section('set-up').steps;
    const twenty = steps.findIndex((l) => l.startsWith('To fill your deals from Twenty'));
    expect(twenty).toBeGreaterThan(-1);
    // The owner's paragraph (rulings 14 and 22), in two steps: a step holds 400 characters at most.
    expect(steps.slice(twenty + 1, twenty + 3)).toEqual([
      `To fill your deals from HubSpot, open ${ui(COPY.NAV_INTEGRATIONS)}, then ${ui(CRM_NAMES.hubspot)}. `
        + 'In HubSpot, make a Service Key under Development, Keys, Service Keys, named PartnerStandard Desk, with read and write for deals, companies and deal properties, and read for owners.',
      'Paste it, let PartnerStandard Desk add the field Partner (or use your own), tick the pipelines that hold partner deals, and match the stages.',
    ]);
    // The place and the rights read as the hint in HubSpot's panel on Integrations does.
    expect(COPY.HUBSPOT_KEY_HINT).toContain('under Development, Keys, Service Keys');
    expect(COPY.HUBSPOT_KEY_HINT).toContain('read and write for deals, companies and deal properties, and read for owners');
  });

  it('Set up once says what the pipelines are for on Integrations: the one for new deals, and a deal in a pipeline not ticked', () => {
    expect(section('set-up').appDoes).toContain(
      'With HubSpot you tick the pipelines that hold partner deals and pick the one new deals go to. A partner deal in a pipeline you didn’t tick shows among the deals that need you.',
    );
  });

  it('Deals says Twenty or HubSpot where it said Twenty, the CRM where it said in Twenty, and HubSpot’s recycling bin', () => {
    const body = texts(section('deals')).join('\n');
    // Two, since the line on reading the CRM became the part With or without a CRM (2026-12-03).
    expect(body.match(/Connected to Twenty or HubSpot,/g)).toHaveLength(2);
    expect(body).toContain('With Twenty or HubSpot connected, the CRM is the deals’ home.');
    // Twenty is named only beside HubSpot: every other place says the CRM.
    expect(body.replaceAll('Twenty or HubSpot', '')).not.toMatch(/Twenty/);
    expect(body).not.toMatch(/in Twenty/);
    expect(body).toContain('which moves it to the CRM’s trash (HubSpot: its recycling bin), or keep it there without a partner.');
  });
});

describe('the guide after the CRM’s numbers (CRM numbers, Task 9)', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;
  // The block's title as the Overview shows it for each CRM (Ruling F): the guide names both.
  const TITLES = `${ui(COPY.OVERVIEW_CRM_TITLE(CRM_NAMES.twenty))} or ${ui(COPY.OVERVIEW_CRM_TITLE(CRM_NAMES.hubspot))}`;

  it('the Overview says what the CRM’s block counts, what the share is of, what is left out, and when it is read, after the checks', () => {
    const does = section('overview').appDoes;
    expect(does).toHaveLength(8);
    // Two lines: a line holds 400 characters at most. The pipelines are HubSpot's only; what is left out waits for a
    // person (final wave S9).
    expect(does.slice(6)).toEqual([
      `With Twenty or HubSpot connected, ${TITLES} shows the CRM’s deals won in the period and open today, and the part partners brought or helped with, `
        + 'as a number, a value and a share of the value. Only deals the CRM holds count (HubSpot: in the pipelines you ticked), in your company’s currency.',
      'Won deals with no close date or a later one, and deals at a stage with no match, are left out; those of your partners wait among the deals that '
        + `need you. The totals are refreshed when you open the page, with the daily read and with ${ui(COPY.CRM_READ_NOW)}.`,
    ]);
    expect(COPY.OVERVIEW_CRM_TITLE(CRM_NAMES.twenty)).toBe('In Twenty');
    expect(COPY.OVERVIEW_CRM_TITLE(CRM_NAMES.hubspot)).toBe('In HubSpot');
    for (const storage of ['google', 'database'] as const) {
      for (const crm of Object.values(CRM_NAMES)) expect(guideNames(storage).has(COPY.OVERVIEW_CRM_TITLE(crm)), `${storage}: ${crm}`).toBe(true);
    }
  });

  it('Deals says where an agent’s deals from another CRM wait, right after the lines on a connected CRM', () => {
    const does = section('deals').appDoes;
    const earlier = does.findIndex((l) => l.startsWith(`Open deals you had before connecting show under “${COPY.EARLIER_TITLE('the CRM')}”`));
    expect(earlier).toBeGreaterThan(-1);
    expect(does[earlier + 2]).toBe(
      `An agent may propose deals of one partner from another CRM. The proposal waits on the partner’s ${ui(COPY.NAV_DEALS)} tab and on ${ui(COPY.NAV_THIS_WEEK)}: `
        + `${ui(COPY.PROPOSAL_REVIEW_DEALS)} opens the paste preview filled in.`,
    );
  });

  it('Agents and the API ends with From another CRM: what to ask your agent, and the paste without one', () => {
    const part = section('agents').parts!.at(-1)!;
    expect(part.heading).toBe('From another CRM');
    // The first paragraph in two lines: a line holds 400 characters at most. The words are the plan's.
    expect(part.lines).toEqual([
      'Desk connects to Twenty and HubSpot. With another CRM, ask your assistant for the skill bring-in-deals, above.',
      'If it doesn’t know the skill, ask: “Every Monday, read our deals with a partner in Pipedrive that changed last week. '
        + 'Propose the new ones to PartnerStandard Desk with propose_deals, one partner at a time, and update the ones it has with update_deal.”',
      `Without an assistant, export a table from your CRM and paste it on each partner’s ${ui(COPY.NAV_DEALS)} tab.`,
    ]);
    expect(part.groups ?? []).toEqual([]);
    expect(part.table).toBeUndefined();
    expect(part.diagram).toBeUndefined();
  });

  it('Skills your assistant knows: four lines, and a table with one row per skill, in order, with its level label', () => {
    const part = section('agents').parts!.find((p) => p.heading === 'Skills your assistant knows')!;
    expect(part.lines).toEqual([
      'Some skills come with the connection: the Desk tells your assistant how to do a task, step by step. Ask in your own words, or name the skill.',
      'Claude and Claude Code load these skills on their own, a beta for now: on with Pro, Max and Ultra, and on Team once an admin allows it. Other assistants may show them as prompts, under the same names.',
      'Orbit is PartnerStandard’s map of who works with whom. Connect it to the same assistant. The Desk and Orbit never talk to each other: your assistant asks Orbit, and the skill tells it to give Orbit company names and websites only.',
      '**Integrations** lists the tools that work through your assistant, each with a prompt to copy.',
    ]);
    expect(part.table?.head).toEqual(['Skill', 'It can', 'Level', 'For example']);
    const rows = part.table!.rows;
    expect(rows.map((r) => r[0])).toEqual(AGENT_SKILLS.map((k) => k.name));
    const label = { read: COPY.AGENT_LEVEL_READ, change: COPY.AGENT_LEVEL_CHANGE, propose: COPY.AGENT_LEVEL_PROPOSE } as const;
    AGENT_SKILLS.forEach((k, i) => expect(rows[i]![2], k.name).toBe(ui(label[k.level])));
    expect(rows[1]![1]).toBe('Logs the call and suggests what it means for the partner hypothesis and the desk check. At the next level it proposes them.');
    expect(rows.map((r) => r[3])).toEqual([
      '“Run my weekly review.”',
      '“Log my discovery call with Brightwater.”',
      '“Prepare the business review for Tallis Cloud.”',
      '“Bring in our deals from Pipedrive.”',
      '“Which partners am I missing in Germany?”',
      '“Do a desk check on Brightwater.”',
      '“Update the plan with Tallis Cloud from today’s meeting.”',
    ]);
    // Issue 29: the two skills' "It can", as the design has them.
    expect(rows[5]![1]).toBe('Researches a new partner on the web and suggests its four C scores, each with its sources. At the top level it proposes them.');
    expect(rows[6]![1]).toBe('Shows what your notes change in the plan: what was done, what you agreed, new dates. Changes it after your yes.');
  });

  it('What a helper may do says a helper adds no deal by itself: the deals it proposes wait for you', () => {
    const may = section('agents').parts!.find((p) => p.heading === 'What a helper may do')!;
    expect(may.lines).toContain(
      `On deals, a helper can read them and, at ${ui(COPY.AGENT_LEVEL_CHANGE)}, change one that is on the list, its stage too. `
        + 'It can never add, import or remove a deal by itself: deals it proposes wait for you.',
    );
  });
});

describe('the guide’s gaps closed (2026-12-02)', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;

  it('Deals says, after Paste a table, that new deals start in a connected CRM', () => {
    const steps = section('deals').steps;
    const paste = steps.findIndex((l) => l.startsWith('Have the deals in a table already?'));
    expect(paste).toBeGreaterThan(-1);
    expect(steps[paste + 1]).toBe('Once Twenty or HubSpot is connected and matched, **Add deal** and **Paste a table** are gone: new deals start in the CRM. Add the deal there and pick the partner.');
  });

  it('Deals says where the deals that need you are, and what to do with them, after the earlier deals', () => {
    const does = section('deals').appDoes;
    const earlier = does.findIndex((l) => l.startsWith('Open deals you had before connecting'));
    expect(earlier).toBeGreaterThan(-1);
    expect(does[earlier + 1]).toBe('When a deal from the CRM needs you, **Deals** lists it under “Some deals from the CRM need you”, with the reason. '
      + 'For example, you pick a partner type in the row, follow the link to match a stage, or set a missing close date in the CRM. '
      + 'The partner’s **Deals** tab lists most of those about its own deals.');
  });

  it('Delete account names the CRM connection, API keys, agents and webhooks too, in Set up once and in its question', () => {
    const removes = 'removes your account, your company name, your list of files, your CRM connection with its key, your API keys, connected agents and webhooks from PartnerStandard Desk';
    const stays = 'Your spreadsheets stay in your Google Drive, and nothing in the CRM changes.';
    expect(section('set-up').appDoes).toContain(`**Delete account** ${removes}. ${stays}`);
    expect(GUIDE_QUESTIONS.find((q) => q.question === 'What does Delete account remove?')!.answer)
      .toBe(`**Delete account** in **Settings** ${removes}, and every link you shared stops working. ${stays}`);
  });
});

describe('with or without a CRM (owner, 2026-12-03)', () => {
  const section = (id: string) => GUIDE_SECTIONS.find((s) => s.id === id)!;

  it('Deals opens with the two ways, in words and in a picture, before its steps', () => {
    const part = section('deals').parts?.[0];
    expect(part?.heading).toBe('With or without a CRM');
    expect(part?.lines).toEqual([
      'Without a CRM, the list lives here: you add deals with **Add deal** or **Paste a table**, and you change every field here.',
      'With Twenty or HubSpot connected, the CRM is the deals’ home. A deal there that names a partner soon shows up here. '
        + 'Its customer, the customer’s website, name, value, stage, won or lost, close date and the owner on your side change in the CRM only. '
        + 'You set who brought it, who leads, the partner’s owner and the next step here.',
    ]);
    expect(part?.diagram).toBe('withOrWithoutCrm');
    expect(section('deals').parts).toHaveLength(1);
    expect(section('deals').steps.length).toBeGreaterThan(0);
  });

  it('says it once: the old line in What the app does is gone', () => {
    expect(section('deals').appDoes.some((l) => /works without a CRM/.test(l))).toBe(false);
  });

  it('answers Do I need a CRM?', () => {
    expect(GUIDE_QUESTIONS.find((q) => q.question === 'Do I need a CRM?')?.answer).toBe(
      'No. PartnerStandard Desk keeps the deals you work on with partners by itself. '
        + 'If your team uses Twenty or HubSpot, connect it in **Integrations** and the deals come from there. '
        + 'You can disconnect any time: the deals keep their last values, and you change them here again.',
    );
  });

  it('never says how often the CRM’s deals are read, on either edition: no minutes or hours in a line about the CRM, nor in the picture', () => {
    // The new part leaves the timing out (owner, 2026-12-03); the CRM panel's “every 15 minutes” on Integrations and the
    // Overview's “with the daily read” stay, where they answer when the deals show up and how fresh the totals are
    // (owner, 2026-12-03).
    for (const storage of ['google', 'database'] as const) {
      const guide = guideFor(storage);
      const crm = [...guide.sections.flatMap((s) => [s.title, ...texts(s)]), ...guide.questions.flatMap((q) => [q.question, q.answer])]
        .filter((t) => /CRM|Twenty|HubSpot/.test(t));
      const picture = Object.values(GUIDE_DIAGRAMS).flatMap((d) => [d.alt, ...Object.values(d.labels)]);
      expect(crm.length).toBeGreaterThan(10);
      for (const t of [...crm, ...picture]) expect(t, `${storage}: ${t.slice(0, 60)}`).not.toMatch(/\bminutes?\b|\bhours?\b|\bhourly\b|\bevery (few|\d+)/i);
    }
  });
});
