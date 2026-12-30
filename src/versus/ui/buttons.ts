// The look of the versus panels' buttons, that of the game's other panels.
import { HUD_ACCENT_COLOR, HUD_FONT } from '../../config';
import { markEnglishOnly } from '../../ui/sentenceFont';

/** Every button's tap target is at least this tall. */
const BUTTON_MIN_HEIGHT_PX = 44;

/** `main`: filled, for the one press that goes on with the game. */
export function panelButton(id: string, label: string, onPress: () => void, main = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = id;
  button.type = 'button';
  button.textContent = label;
  button.style.font = HUD_FONT;
  button.style.fontSize = main ? '16px' : '14px';
  button.style.fontWeight = main ? 'bold' : 'normal';
  button.style.color = main ? '#0a0e27' : HUD_ACCENT_COLOR;
  button.style.background = main ? HUD_ACCENT_COLOR : 'rgba(10, 14, 39, 0.7)';
  button.style.border = `1px solid ${HUD_ACCENT_COLOR}`;
  button.style.borderRadius = '4px';
  button.style.boxShadow = main ? `0 0 10px ${HUD_ACCENT_COLOR}` : 'none';
  button.style.textShadow = 'none';
  button.style.minHeight = `${BUTTON_MIN_HEIGHT_PX}px`;
  button.style.minWidth = '0';
  button.style.boxSizing = 'border-box';
  button.style.padding = '4px 8px';
  button.style.whiteSpace = 'nowrap';
  button.style.cursor = 'pointer';
  button.style.userSelect = 'none';
  button.style.touchAction = 'manipulation';
  button.addEventListener('click', () => {
    // The focus goes back to the page, so the next keys reach the game.
    button.blur();
    onPress();
  });
  markEnglishOnly(button);
  return button;
}
