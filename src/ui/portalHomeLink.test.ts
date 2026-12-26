import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../i18n';
import { PORTAL_HOME_LINK } from '../portalBuild';
import { MAIN_SITE_URL } from './portalHomeLink';

afterEach(() => setLocale('en'));

describe('the portal build link to the main site', () => {
  it('reads ONLINE RANKING in both languages, like the other buttons', () => {
    for (const locale of ['en', 'ja'] as const) {
      setLocale(locale);
      expect(t('portal.homeLink')).toBe('ONLINE RANKING');
    }
  });

  it('does not mention QIX', () => {
    expect(t('portal.homeLink')).not.toMatch(/QIX/i);
    expect(MAIN_SITE_URL).not.toMatch(/QIX/i);
  });

  it('is off outside the portal build', () => {
    expect(PORTAL_HOME_LINK).toBe(false);
  });
});
