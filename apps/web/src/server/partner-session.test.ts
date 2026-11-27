import { describe, expect, it } from 'vitest';
import { PARTNER_COOKIE, PARTNER_PATH, partnerCookieOptions, partnerLinkUrl } from './partner-session';

describe('the personal link’s cookie and address', () => {
  it('is httpOnly, Lax and on /p only, Secure on https, for 400 days', () => {
    expect(PARTNER_COOKIE).toBe('pd_p');
    expect(PARTNER_PATH).toBe('/p');
    expect(partnerCookieOptions('https://desk.example')).toEqual({ httpOnly: true, sameSite: 'lax', secure: true, path: '/p', maxAge: 34_560_000 });
    expect(partnerCookieOptions('http://localhost:3000').secure).toBe(false);
  });

  it('puts the link on the app’s own address, without a doubled slash', () => {
    expect(partnerLinkUrl('https://desk.example', 'tok')).toBe('https://desk.example/p/tok');
    expect(partnerLinkUrl('https://desk.example/', 'tok')).toBe('https://desk.example/p/tok');
  });
});
