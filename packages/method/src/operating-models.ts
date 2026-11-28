import { categoryOf, type PartnerCategory, type PartnerType } from './partner-types';
import type { StarterActivity } from './maps/starters';

/**
 * One operating model per partner category: what the category is for, who does what, its starters, first milestones
 * and exit triggers, its scorecard numbers, its review questions and its usual deal flow. Written once by
 * PartnerStandard, the same in every company's Desk. Paraphrased in Desk's own words, each with a link to its Hub page
 * (never the Hub's members-only text).
 *
 * This file imports nothing of the app. starters.ts and examples.ts import it at run time, so it takes only the
 * `StarterActivity` type from starters.ts.
 */

/** The names of the numbers a model's scorecard keeps, as core's `SCORE_KEYS` spells them (a core test keeps them equal). */
export type ModelNumberKey =
  | 'categoryNumber' | 'sellersAtPartner' | 'projectsDelivered' | 'deliverySatisfaction' | 'leadsReferred' | 'sharedCustomers' | 'integrationUptime';
export type ModelShareKey = 'activeSellerRate' | 'leadsToCustomers' | 'sharedCustomersUsing';

/** A number the person types in, both sides' actuals and targets. */
export interface ModelNumber { kind: 'number'; key: ModelNumberKey; name: string; definition: string; percent: boolean; hub: string }
/** A share worked out on screen from two numbers of the same model, never kept. */
export interface ModelShare { kind: 'share'; key: ModelShareKey; name: string; definition: string; part: ModelNumberKey; whole: ModelNumberKey; hub: string }

export type ModelReviewArea = 'results' | 'blockers' | 'next';
export interface ModelMilestone { day: 30 | 60 | 90; name: string; criteria: string }

export interface OperatingModel {
  category: PartnerCategory;
  /** 'Channel'. */
  title: string;
  purpose: string;
  ourSide: string;
  partnerSide: string;
  starters: { recruitment: StarterActivity[]; onboarding: StarterActivity[]; growth: StarterActivity[] };
  milestones: readonly [ModelMilestone, ModelMilestone, ModelMilestone];
  exitTriggers: string[];
  /** In screen order, the category's own number first. */
  scorecard: Array<ModelNumber | ModelShare>;
  questions: Record<ModelReviewArea, string>;
  /** Who usually leads each deal stage for this category, one sentence each. */
  dealFlow: string[];
  /** Hub pages the model rests on, each with a title of Desk's own words (no two the same in one model). */
  sources: ModelSource[];
}

/** A Hub page a model rests on: its address and a plain title naming it (Desk's words, never the Hub's own text). */
export interface ModelSource { url: string; title: string }

export const OPERATING_MODEL_ORDER = ['channel', 'service', 'marketing', 'product'] as const satisfies readonly PartnerCategory[];

const HUB = 'https://pro.partnerstandard.com';
const OPERATING_MODEL_GUIDE = `${HUB}/guides/partnership-architecture/operating-model`;

const s = (title: string, category: StarterActivity['category'], side: StarterActivity['side']): StarterActivity => ({ title, category, side });
const source = (url: string, title: string): ModelSource => ({ url, title });
const number = (key: ModelNumberKey, name: string, definition: string, hub: string, percent = false): ModelNumber => ({ kind: 'number', key, name, definition, percent, hub });
const share = (key: ModelShareKey, name: string, definition: string, part: ModelNumberKey, whole: ModelNumberKey, hub: string): ModelShare =>
  ({ kind: 'share', key, name, definition, part, whole, hub });

/** The closing milestone every category shares: closing a review marks it achieved (core finds it by this name). */
const FIRST_REVIEW: ModelMilestone = { day: 90, name: 'Day 90: First business review', criteria: 'Results reviewed against both sides’ objectives' };

const EXIT_OVERDUE = 'Committed activities stay overdue for more than 30 days';
const EXIT_COMPETITOR = 'The partner starts promoting a directly competing product';

export const OPERATING_MODELS: Record<PartnerCategory, OperatingModel> = {
  channel: {
    category: 'channel',
    title: 'Channel',
    purpose: 'Revenue from the partner’s sellers, who offer your product to the customers they serve.',
    ourSide: 'We train the sellers, give each one target accounts and tools, and answer their leads within three days.',
    partnerSide: 'The partner gives us direct access to its sellers, registers every deal with the seller’s name, and sells.',
    // [builder's call] Each starter's activity category is the plan's (Task 1 of the operating-models plan); a starter
    // marked "today" keeps today's title, side and category. The deal-flow agreement is no starter: it lives on the
    // partner's Deals (owner's answer 12, 2026-11-28).
    starters: {
      recruitment: [
        s('Agree on seller activation targets', 'sales', 'joint'), // today
        s('Agree on the training plan', 'sales', 'joint'), // today
        s('Name the partner’s sales lead and the sellers who will sell', 'other', 'partner'),
        s('Discuss exit triggers and what we do not want', 'other', 'joint'), // today
        s('Sign the partnership agreement', 'other', 'joint'), // today
      ],
      onboarding: [
        s('Kickoff with both executive sponsors', 'other', 'joint'), // today
        s('Sales enablement session for partner sellers', 'sales', 'us'), // today
        s('Give each named seller target accounts', 'sales', 'joint'),
        s('Set up portal and deal registration access', 'product', 'us'), // today
        s('Agree how fast we answer a seller’s lead', 'sales', 'us'),
        s('Register the first joint opportunity', 'sales', 'partner'), // today
      ],
      growth: [
        s('Monthly pipeline review, deal by deal and seller by seller', 'sales', 'joint'),
        s('Identify 10 target accounts for co-selling', 'sales', 'partner'), // today
        s('Share a win story with all the partner’s sellers', 'marketing', 'us'),
        s('Run a joint webinar or customer event', 'marketing', 'joint'), // today
      ],
    },
    // Other's defaults are Channel's today: examples.ts reads these.
    milestones: [
      { day: 30, name: 'Day 30: Partner enabled', criteria: 'Sellers trained and tools access live' },
      { day: 60, name: 'Day 60: First joint opportunity', criteria: 'At least one opportunity worked together' },
      FIRST_REVIEW,
    ],
    exitTriggers: [
      'No qualified opportunity registered within 90 days',
      'The named sales lead leaves and is not replaced within 30 days',
      EXIT_OVERDUE,
      EXIT_COMPETITOR,
    ],
    scorecard: [
      number('categoryNumber', 'Active sellers',
        'Sellers at the partner who took at least one selling step for your product in this period: a pitch, a demo, a proposal, a registered deal or a closed one. A training does not count.',
        `${HUB}/glossary/active-seller`),
      number('sellersAtPartner', 'Sellers at the partner', 'The partner’s salespeople who could sell your product, at the end of this period.',
        `${HUB}/guides/active-seller-rate`),
      share('activeSellerRate', 'Active seller rate', 'Active sellers out of sellers at the partner.', 'categoryNumber', 'sellersAtPartner',
        `${HUB}/guides/active-seller-rate#what-active-seller-rate-actually-means`),
    ],
    questions: {
      results: 'Which sellers sold for us in this period, by name, and who did not?',
      blockers: 'What holds the other sellers back: knowing the product, a reason to sell it, or quick help from us?',
      next: 'Which accounts does each active seller work next?',
    },
    dealFlow: [
      'A referral partner or a broker usually brings the lead and joins the first call. We lead the demo and the negotiation, and close.',
      'A co-seller usually works every stage together with us.',
      'A reseller or a distributor usually leads the negotiation and closes, because it invoices the customer.',
    ],
    // [builder's call] Each source's title is Desk's own plain name for the page (final review A1), not the Hub's page
    // title. Costs if wrong: a title for each source here.
    sources: [
      source(`${OPERATING_MODEL_GUIDE}#channel-operating-model-the-structured-performance-method`, 'How a channel partnership runs'),
      source(`${HUB}/guides/active-seller-rate`, 'Counting active sellers'),
    ],
  },

  service: {
    category: 'service',
    title: 'Service',
    purpose: 'Customers who get live and get value from your product, delivered to your standard.',
    ourSide: 'We certify the partner’s delivery team, give our delivery method and handle product bugs.',
    partnerSide: 'The partner delivers projects with that method, handles configuration, and keeps its certifications current.',
    starters: {
      recruitment: [
        s('Agree on the service scope, handoffs and escalation path', 'other', 'joint'), // today
        s('Agree on the certification plan', 'product', 'joint'),
        s('Name the partner’s delivery lead', 'other', 'partner'),
        s('Discuss exit triggers and what we do not want', 'other', 'joint'), // today
        s('Sign the partnership agreement', 'other', 'joint'), // today
      ],
      onboarding: [
        s('Kickoff with both executive sponsors', 'other', 'joint'), // today
        s('Certify the partner’s delivery team', 'product', 'us'), // today, for system integrators
        s('Share our delivery method: scoping template, project plan and quality checklist', 'product', 'us'),
        s('Agree who handles configuration and who handles product bugs', 'other', 'joint'),
        s('Run the first customer project together', 'product', 'joint'),
      ],
      growth: [
        s('Review delivered projects against the quality checklist', 'product', 'joint'),
        s('Plan the recertifications for the coming year', 'product', 'partner'),
        s('Share a customer story from a delivered project', 'marketing', 'partner'),
      ],
    },
    milestones: [
      { day: 30, name: 'Day 30: Delivery team certified', criteria: 'Certified people named and our method shared' },
      { day: 60, name: 'Day 60: First project under way', criteria: 'One customer project run together' },
      FIRST_REVIEW,
    ],
    exitTriggers: [
      'Customers escalate the partner’s delivery to us again and again',
      'Certifications lapse and are not renewed within 90 days',
      EXIT_OVERDUE,
      EXIT_COMPETITOR,
    ],
    scorecard: [
      number('categoryNumber', 'Certified people', 'The partner’s people certified on your product at the end of this period.', `${HUB}/glossary/service-partner`),
      number('projectsDelivered', 'Projects delivered', 'Customer projects the partner finished in this period.', `${OPERATING_MODEL_GUIDE}#service-operating-model`),
      number('deliverySatisfaction', 'Customer satisfaction with delivery (%)', 'How satisfied the customers of those projects are with the partner’s work.',
        `${OPERATING_MODEL_GUIDE}#service-operating-model`, true),
    ],
    questions: {
      results: 'Were the projects delivered to our standard? What did customers say?',
      blockers: 'Who needs certifying or recertifying? Which escalations came to us?',
      next: 'Which projects start in the next period, and who delivers them?',
    },
    dealFlow: ['A service partner usually joins the first call and the demo, to scope its part of the project. We close our part, and the partner closes its services.'],
    sources: [
      source(`${OPERATING_MODEL_GUIDE}#service-operating-model`, 'How a service partnership runs'),
      source(`${HUB}/guides/minimum-viable-ecosystem/service-partners`, 'Starting out with service partners'),
      source(`${HUB}/glossary/service-partner`, 'What a service partner is'),
    ],
  },

  marketing: {
    category: 'marketing',
    title: 'Marketing',
    purpose: 'New customers from the partner’s audience, costing you less than the customers you find in other ways.',
    ourSide: 'We set up tracking links, give ready-to-use content, and pay on what counts.',
    partnerSide: 'The partner promotes us to its audience with our links and tells us what it plans.',
    starters: {
      recruitment: [
        s('Agree what counts as a referred customer, and how long a click counts', 'marketing', 'joint'),
        s('Agree on the pay or rewards for each kind of contribution', 'marketing', 'joint'),
        s('Name the partner’s marketing contact', 'other', 'partner'),
        s('Discuss exit triggers and what we do not want', 'other', 'joint'), // today
        s('Sign the partnership agreement', 'other', 'joint'), // today
      ],
      onboarding: [
        s('Kickoff with the partner', 'other', 'joint'),
        s('Set up tracking links and test one sign-up end to end', 'marketing', 'us'),
        s('Share ready-to-use content: brand guide, approved messages and images', 'marketing', 'us'),
        s('Agree on the joint content and campaign calendar', 'marketing', 'joint'), // today
        s('Publish the first piece or campaign', 'marketing', 'partner'),
      ],
      growth: [
        s('Check tracked leads and customers together each month', 'marketing', 'joint'),
        s('Refresh the content for the next campaign', 'marketing', 'us'),
        s('Run a joint webinar or event', 'marketing', 'joint'),
      ],
    },
    milestones: [
      { day: 30, name: 'Day 30: Tracking live', criteria: 'Links tested and first content ready' },
      { day: 60, name: 'Day 60: First tracked leads', criteria: 'The first leads came through the partner’s links' },
      FIRST_REVIEW,
    ],
    exitTriggers: [
      'No tracked lead within 90 days',
      'The partner’s promotion gets our product wrong',
      EXIT_OVERDUE,
      EXIT_COMPETITOR,
    ],
    scorecard: [
      number('categoryNumber', 'Customers referred', 'New customers who came through the partner in this period.', `${OPERATING_MODEL_GUIDE}#marketing-operating-model`),
      number('leadsReferred', 'Leads referred', 'Leads that came through the partner in this period, as your tracking counts them.', `${OPERATING_MODEL_GUIDE}#marketing-operating-model`),
      share('leadsToCustomers', 'Leads that became customers (%)', 'Customers referred out of leads referred.', 'categoryNumber', 'leadsReferred',
        `${HUB}/kpis/partner-referral-conversion-rate`),
    ],
    questions: {
      results: 'Do both sides count the same leads and customers? Which tool counted them?',
      blockers: 'Is anything missing to promote us: content, links, approvals?',
      next: 'What will the partner publish or run in the next period, and when?',
    },
    dealFlow: ['A marketing partner usually brings the lead and stops there. We lead every stage after it.'],
    sources: [
      source(`${OPERATING_MODEL_GUIDE}#marketing-operating-model`, 'How a marketing partnership runs'),
      source(`${HUB}/guides/minimum-viable-ecosystem/marketing-partners`, 'Starting out with marketing partners'),
      source(`${HUB}/kpis/partner-referral-conversion-rate`, 'How many referred leads become customers'),
    ],
  },

  product: {
    category: 'product',
    title: 'Product',
    purpose: 'A better product for shared customers: an integration they use, and that works.',
    ourSide: 'We give sandbox access, documentation and developer support, share the roadmap and announce breaking changes early.',
    partnerSide: 'The partner builds and maintains its side and tests it before it goes live.',
    starters: {
      recruitment: [
        s('Agree on the integration’s scope and who builds which side', 'product', 'joint'),
        s('Name the technical lead on each side', 'other', 'joint'),
        s('Agree how each side announces changes that could break the integration', 'product', 'joint'),
        s('Discuss exit triggers and what we do not want', 'other', 'joint'), // today
        s('Sign the partnership agreement', 'other', 'joint'), // today
      ],
      onboarding: [
        s('Kickoff with both executive sponsors', 'other', 'joint'), // today
        s('Give the partner’s developers sandbox access and the documentation', 'product', 'us'),
        s('Scope and build the integration', 'product', 'joint'), // today
        s('Test the integration before it goes live', 'product', 'joint'),
        s('List the integration on both marketplaces', 'marketing', 'joint'), // today
      ],
      growth: [
        s('Share the roadmap with the partner each quarter', 'product', 'us'),
        s('Review the integration’s uptime, errors and support cases', 'product', 'joint'),
        s('Tell shared customers about the integration', 'marketing', 'joint'),
      ],
    },
    milestones: [
      { day: 30, name: 'Day 30: Integration scoped', criteria: 'Sandbox access live and the scope agreed' },
      { day: 60, name: 'Day 60: Integration live', criteria: 'Tested and listed' },
      FIRST_REVIEW,
    ],
    exitTriggers: [
      'The integration stays broken for more than 30 days',
      'No shared customer uses the integration after 180 days',
      'A change breaks the integration without notice',
      EXIT_COMPETITOR,
    ],
    scorecard: [
      number('categoryNumber', 'Customers using the integration', 'Shared customers who use it at the end of this period.', `${HUB}/kpis/integration-usage`),
      number('sharedCustomers', 'Shared customers', 'Customers of both companies who could use it, at the end of this period.', `${HUB}/kpis/integration-usage`),
      share('sharedCustomersUsing', 'Shared customers using it (%)', 'Customers using the integration out of shared customers.', 'categoryNumber', 'sharedCustomers',
        `${HUB}/kpis/integration-usage`),
      number('integrationUptime', 'Integration uptime (%)', 'The share of this period the integration worked.', `${HUB}/kpis/integration-performance`, true),
    ],
    questions: {
      results: 'How many shared customers use the integration? Did it fail for any of them?',
      blockers: 'Is a change coming on either side that could break it?',
      next: 'What does the integration need next: a fix, a feature, a listing?',
    },
    dealFlow: ['A deal with a product partner is usually a shared customer. We lead, and the partner joins the demo when the integration matters.'],
    sources: [
      source(`${OPERATING_MODEL_GUIDE}#product-operating-model`, 'How a product partnership runs'),
      source(`${HUB}/guides/minimum-viable-ecosystem/product-partners`, 'Starting out with product partners'),
      source(`${HUB}/glossary/technology-partner`, 'What a technology partner is'),
      source(`${HUB}/kpis/integration-usage`, 'How many customers use an integration'),
      source(`${HUB}/kpis/integration-performance`, 'How well an integration works'),
    ],
  },
};

/** The type's category's model, or null for Other. */
export function operatingModelOf(type: PartnerType): OperatingModel | null {
  const category = categoryOf(type);
  return category ? OPERATING_MODELS[category] : null;
}
