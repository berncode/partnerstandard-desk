import { COPY } from '@partner-desk/copy';
import {
  BookOpen, BriefcaseBusiness, Building2, CalendarCheck, CalendarDays, Compass, Handshake, LayoutDashboard, Layers, ListChecks, Phone,
  Plug, Settings, Shapes, Store, Users, Workflow, type LucideIcon,
} from 'lucide-react';

// The sidebar's links, apart from its components, so the part store and the switch read them without importing the
// sidebar (nav-items.tsx re-exports all of it).

export interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
}
export interface NavGroup { label?: string; items: NavItem[] }

/** The app's two parts, switched at the top of the sidebar (owner, 2026-11-26). */
export type NavPart = 'operations' | 'strategy';

/**
 * Each part's own pages (owner, 2026-11-26, decision 7 and point 5): the work on one partner in Operations, the rules
 * for all partners in Strategy. `home`: the page a click on the switch opens, the part's first.
 * `Icon`: the switch's button shrunk to icons `[builder's call]` (costs two icons if wrong).
 */
export const NAV_PARTS: Record<NavPart, { label: string; home: string; Icon: LucideIcon; items: NavItem[] }> = {
  operations: {
    label: COPY.NAV_OPERATIONS,
    home: '/this-week',
    Icon: Workflow,
    items: [
      { href: '/this-week', label: COPY.NAV_THIS_WEEK, Icon: CalendarDays },
      { href: '/partners', label: COPY.NAV_PARTNERS, Icon: Users },
      { href: '/business-cases', label: COPY.NAV_BUSINESS_CASES, Icon: BriefcaseBusiness },
      { href: '/plans', label: COPY.NAV_PLANS, Icon: ListChecks },
      { href: '/deals', label: COPY.NAV_DEALS, Icon: Handshake },
      { href: '/reviews', label: COPY.NAV_REVIEWS, Icon: CalendarCheck },
    ],
  },
  strategy: {
    label: COPY.NAV_STRATEGY,
    home: '/overview',
    Icon: Compass,
    items: [
      { href: '/overview', label: COPY.NAV_OVERVIEW, Icon: LayoutDashboard },
      { href: '/markets', label: COPY.NAV_MARKETS, Icon: Store },
      { href: '/programs', label: COPY.NAV_PROGRAMS, Icon: Layers },
      // [builder's call] The icon (Shapes). Costs one import if wrong.
      { href: '/operating-models', label: COPY.NAV_OPERATING_MODELS, Icon: Shapes },
    ],
  },
};

/** The switch's order: Operations first. */
export const NAV_PART_ORDER: readonly NavPart[] = ['operations', 'strategy'];

/** Below either part's pages: the guides, then what you set up once, at the bottom of the sidebar. */
export const SHARED_GROUPS: NavGroup[] = [
  {
    label: COPY.NAV_GUIDES,
    items: [
      { href: '/guide', label: COPY.NAV_GUIDE, Icon: BookOpen },
      { href: '/call-guide', label: COPY.NAV_CALL_GUIDE, Icon: Phone },
    ],
  },
  {
    label: COPY.NAV_WORKSPACE,
    items: [
      { href: '/company-facts', label: COPY.NAV_COMPANY_FACTS, Icon: Building2 },
      // The tools that work with Desk (design issue 31, owner 2026-12-03: its own page, between Company facts and Settings).
      { href: '/integrations', label: COPY.NAV_INTEGRATIONS, Icon: Plug },
      { href: '/settings', label: COPY.NAV_SETTINGS, Icon: Settings },
    ],
  },
];

/** One directory for the breadcrumb and the finder. Shared pages occur only once. */
export const PAGE_GROUPS = [...NAV_PART_ORDER.map((part) => NAV_PARTS[part]), ...SHARED_GROUPS];

/** A link is current on its own page and below it (/markets/abc is under /markets). */
export const isCurrent = (pathname: string, href: string): boolean => pathname === href || pathname.startsWith(`${href}/`);

/** The part one of whose links is current on the page; null for a page in both (the guides, Company facts, Integrations, Settings). */
export function partOfPath(pathname: string): NavPart | null {
  return NAV_PART_ORDER.find((part) => NAV_PARTS[part].items.some((item) => isCurrent(pathname, item.href))) ?? null;
}
