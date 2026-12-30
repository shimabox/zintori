// The Title screen's VS CPU button: framed and glowing, the one button of the
// Title menu that stands out. Its place is the menu's (src/ui/titleMenu.ts).
import { HUD_ACCENT_COLOR, HUD_FONT, TITLE_MENU_PRIMARY_HEIGHT_PX } from '../../config';
import { t } from '../../i18n';
import { stopKeyPropagation } from '../../ui/ranking';
import { markEnglishOnly } from '../../ui/sentenceFont';

export function buildVersusTitleButton(onPress: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  stopKeyPropagation(button);
  button.id = 'versus-button';
  button.type = 'button';
  button.textContent = t('versus.button');
  button.style.font = HUD_FONT;
  button.style.fontWeight = 'bold';
  button.style.lineHeight = '1';
  button.style.color = HUD_ACCENT_COLOR;
  button.style.background = 'rgba(0, 255, 65, 0.12)';
  button.style.border = `1px solid ${HUD_ACCENT_COLOR}`;
  button.style.borderRadius = '4px';
  button.style.boxShadow = '0 0 10px rgba(0, 255, 65, 0.55)';
  button.style.boxSizing = 'border-box';
  button.style.height = `${TITLE_MENU_PRIMARY_HEIGHT_PX}px`;
  button.style.whiteSpace = 'nowrap';
  button.style.cursor = 'pointer';
  button.style.userSelect = 'none';
  button.style.display = 'none';
  button.addEventListener('click', () => {
    button.blur();
    onPress();
  });
  markEnglishOnly(button);
  return button;
}
