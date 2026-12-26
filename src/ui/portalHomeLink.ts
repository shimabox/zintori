// The portal build's way to the main site, where the online ranking is: a
// button in the Title menu (src/ui/titleMenu.ts, which gives it its look, size
// and place), where the ranking's own button is on the main site. A press
// opens the main site in a new tab and leaves the game as it is.
//
// Its keys go on to the page's keyboard input, which knows them as keys that
// went down on a control (see src/ui/difficultyToggle.ts).
//
// DOM-only, like the rest of src/ui/.
import { t } from '../i18n';
import { markEnglishOnly } from './sentenceFont';

export const MAIN_SITE_URL = 'https://zintori.orukubami.sh/';

export class PortalHomeLink {
  private readonly button: HTMLButtonElement;
  private shown = false;

  /** `parent`: the Title menu's row. Hidden until setShown(true). */
  constructor(parent: HTMLElement) {
    const button = document.createElement('button');
    button.id = 'portal-home-link';
    button.type = 'button';
    button.style.display = 'none';
    button.textContent = t('portal.homeLink');
    button.addEventListener('click', (event) => {
      window.open(MAIN_SITE_URL, '_blank', 'noopener');
      (event.currentTarget as HTMLButtonElement).blur();
    });
    markEnglishOnly(button);
    parent.appendChild(button);
    this.button = button;
  }

  getButton(): HTMLButtonElement {
    return this.button;
  }

  /** Shown on the live Title screen only, like HOW TO PLAY and the MODE toggle. */
  setShown(shown: boolean): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.button.style.display = shown ? 'block' : 'none';
  }
}
