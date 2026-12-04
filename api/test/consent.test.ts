import { describe, expect, it } from 'vitest';
import { checkConsentContent, consentContentSchema, STARTER_CONSENT } from '../src/lib/consent/content.js';

describe('consent content', () => {
  it('accepts the starter wording', () => {
    const content = consentContentSchema.parse(STARTER_CONSENT);
    expect(checkConsentContent(content)).toEqual([]);
  });

  it('reports missing Hausa translations when Hausa is added', () => {
    const content = consentContentSchema.parse({ ...STARTER_CONSENT, languages: ['en', 'ha'] });
    const issues = checkConsentContent(content);
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('12 texts are missing a Hausa translation');
  });
});