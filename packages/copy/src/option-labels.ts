// The words for the choices in PartnerStandard Desk's lists (dropdowns in the sheets, menus in the app). Keys are core's enum
// values, in core's order (packages/core/src/partners/types.ts and markets/types.ts). The labels are the Recruitment app's.

export const TARGET_CUSTOMER_TYPE_LABELS = { enterprise: 'Enterprise', smb: 'SMB', unknown: 'Unknown' } as const;
export const CLOSED_LABELS = { not_now: 'Not now', no: 'No' } as const;
export const SOURCE_LABELS = {
  research: 'Research', ai_search: 'AI search', competitor_of: 'Competitor of', existing_partner: 'Existing partner',
} as const;
export const PERSON_ROLE_LABELS = { contact: 'Contact', sponsor: 'Sponsor', seller: 'Seller' } as const;
/** The ticks of a person's personal link, one label for each kind. */
export const PARTNER_ACCESS_LABELS = {
  registerDeals: 'Register deals', sharedDeals: 'See all shared deals', businessCase: 'Business case', reviewSummaries: 'Review summaries',
} as const;
export const CALL_KIND_LABELS = { discovery: 'Discovery', follow_up: 'Follow-up' } as const;
export const CASO_ANSWER_LABELS = { yes: 'Yes', partly: 'Partly', no: 'No' } as const;

export const MARKET_STATUS_LABELS = {
  open: 'Open', validated: 'Validated', partly_validated: 'Partly validated', invalidated: 'Invalidated',
} as const;
export const HOW_MARKET_BUYS_LABELS = {
  customer_first: 'Customer first', capability_first: 'Capability first', unknown: 'Unknown',
} as const;
export const VALUE_KIND_LABELS = {
  margin_or_fees: 'Margin or fees', services_revenue: 'Services revenue', portfolio: 'Portfolio', non_financial: 'Non-financial',
} as const;
export const VALUE_STATE_LABELS = { assumption: 'Assumption', confirmed: 'Confirmed', dropped: 'Dropped' } as const;
export const HYPOTHESIS_STATUS_LABELS = { draft: 'Draft', holds: 'Holds', dropped: 'Dropped' } as const;
export const CHANGE_ENTITY_LABELS = {
  market: 'Market hypothesis', value_point: 'Value point', hypothesis: 'Partner hypothesis',
} as const;
/** A partner type's level in its program, as the Partners tab writes it. On screen a level shows the program's own name for it. */
export const LEVEL_LABELS = { reg: 'Registered', pref: 'Preferred' } as const;
/** A MAP's health (core's `Health`), as the Partners tab writes it next to each partner type. */
export const MAP_HEALTH_LABELS = { on_track: 'On track', at_risk: 'At risk', off_track: 'Off track' } as const;

// A MAP's lists, as its sheet writes them: the MAP app's words. Keys are core's values, in core's order (packages/core/src/maps/types.ts).
export const MAP_SIDE_LABELS = { us: 'Us', partner: 'Partner' } as const;
export const MAP_ACTIVITY_SIDE_LABELS = { us: 'Us', partner: 'Partner', joint: 'Joint' } as const;
export const MAP_CATEGORY_LABELS = { sales: 'Sales', marketing: 'Marketing', product: 'Product', other: 'Other' } as const;
export const MAP_ACTIVITY_STATUS_LABELS = {
  not_started: 'Not started', in_progress: 'In progress', blocked: 'Blocked', done: 'Done', na: 'N/A',
} as const;
export const MAP_ROLE_LABELS = {
  exec_sponsor: 'Executive Sponsor', partner_manager: 'Partner Manager', sales_lead: 'Sales Lead', marketing_lead: 'Marketing Lead',
  technical_lead: 'Technical Lead', other: 'Other',
} as const;
export const MAP_EXIT_STATUS_LABELS = { ok: 'OK', watch: 'Watch', triggered: 'Triggered' } as const;

// A deal's lists, as the Deals file writes them and a pasted table reads them. Keys are core's values, in core's order
// (packages/core/src/deals/types.ts).
export const DEAL_STATUS_LABELS = { open: 'Open', won: 'Won', lost: 'Lost' } as const;
/**
 * Where an open deal stands (owner, 2026-11-27), beside its status. [builder's call] Here with the status's labels, not
 * in packages/method: the labels of a fixed field. Costs if wrong: one constant moved to the CC BY package.
 */
export const DEAL_STAGE_LABELS = { registered: 'Registered', first_call: 'First call', demo: 'Demo', negotiation: 'Negotiation' } as const;
/** The row's six choices (core's STAGE_CHOICES, in its order): the four stages, then won or lost, in the status's words. */
export const DEAL_STAGE_CHOICE_LABELS = { ...DEAL_STAGE_LABELS, won: DEAL_STATUS_LABELS.won, lost: DEAL_STATUS_LABELS.lost } as const;
/** What a registration's state reads on the person's page (the Deals tab's own cells use SHEET_COPY). */
export const REGISTRATION_STATE_LABELS = { waiting: 'Waiting for an answer', accepted: 'Accepted', declined: 'Declined' } as const;
/** The reason of a declined registration, as a sentence: on the person's page and in the answer email, one wording. */
export const DECLINE_REASON_LABELS = {
  known: 'The customer is already known', details: 'Required details are missing', further: 'Another partner is further along with this customer',
} as const;
export const DEAL_BROUGHT_BY_LABELS = { partner: 'The partner', us: 'Us', unset: 'Not set yet' } as const;
/** The CRMs Desk can connect to, as a person reads their names. Keys are core's CrmKind. */
export const CRM_NAMES = { twenty: 'Twenty', hubspot: 'HubSpot' } as const;
/** What a CRM calls the place a deleted record goes. Keys are core's CrmKind. */
export const CRM_BIN_WORDS = { twenty: 'trash', hubspot: 'recycling bin' } as const;
/**
 * Who leads a stage of a partner type's deals (owner, point 12): the deal-flow agreement's four stages and a deal's own
 * Who leads, in the Deals file and on screen. Keys are core's DEAL_LEADS, in its order.
 */
export const DEAL_LEAD_LABELS = { us: 'We lead', partner: 'Partner leads', together: 'Together' } as const;
/** The menu of the one view at /p (spec decision 6). Keys are core's VIEW_KINDS, in its order. */
export const PARTNER_VIEW_LABELS = { deals: 'Deals', plan: 'Mutual Action Plan', cases: 'Business case', reviews: 'Reviews' } as const;
