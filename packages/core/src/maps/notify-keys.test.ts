import { describe, expect, it } from 'vitest';
import { notifyKeys } from './notify-keys';

describe('the registration emails’ keys', () => {
  it('hold the owner, the registration, an address hash or the answer’s state, and nothing else', () => {
    expect(notifyKeys.registrationIn('u_anna', 'dr_abc123', 'f00d')).toBe('registration_in:u_anna:dr_abc123:f00d');
    expect(notifyKeys.registrationAnswer('u_anna', 'dr_abc123', 'accepted')).toBe('registration_answer:u_anna:dr_abc123:accepted');
    expect(notifyKeys.registrationAnswer('u_anna', 'dr_abc123', 'declined')).toBe('registration_answer:u_anna:dr_abc123:declined');
  });
});
