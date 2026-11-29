const LEGAL_FORMS = new Set(['gmbh', 'ag', 'ltd', 'inc', 'llc', 'sa', 'sas', 'srl', 'bv', 'kg', 'ug', 'plc', 'co']);

/** The lower-case host without "www.", or null when the value has no dot-containing host. */
export function domainOf(website: string): string | null {
  const trimmed = website.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let host: string;
  try {
    host = new URL(withScheme).hostname.toLowerCase();
  } catch {
    return null;
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

/** The company name in lower case, without punctuation, spaces and legal forms. */
export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\./g, '') // "S.r.l." -> "srl"
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((word) => word && !LEGAL_FORMS.has(word))
    .join('');
}

/** Same domain when both have one; otherwise the same company name. */
export function sameCompany(a: { website: string; company: string }, b: { website: string; company: string }): boolean {
  const da = domainOf(a.website);
  const db = domainOf(b.website);
  if (da && db) return da === db;
  const ka = companyKey(a.company);
  return ka !== '' && ka === companyKey(b.company);
}

/** The trimmed value if it starts with http:// or https://, else null. */
export function safeHref(website: string): string | null {
  const trimmed = website.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

/** Mail providers anyone can sign up to: an address there says nothing about a company. */
export const FREE_MAIL_DOMAINS: readonly string[] = [
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com', 'icloud.com', 'me.com',
  'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch', 'web.de', 't-online.de', 'freenet.de',
  'mail.com', 'yandex.com', 'zoho.com',
];

/** The domain is a free mail provider's: any case, and a leading "www." ignored. */
export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL_DOMAINS.includes(domain.trim().toLowerCase().replace(/^www\./, ''));
}
