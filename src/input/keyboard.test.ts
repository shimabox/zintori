import { describe, it, expect } from 'vitest';
import { KeyboardInput } from './keyboard';

/** Dispatches a key event carrying `code` on the target (Node's Event has no key fields, so the code rides as an expando — KeyboardInput reads only `.code` and `.repeat`). */
function key(
  target: EventTarget,
  type: 'keydown' | 'keyup',
  code: string,
  init: Partial<KeyboardEvent> = {}
): Event {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { code, ...init });
  target.dispatchEvent(event);
  return event;
}

function keyFrom(target: EventTarget, source: EventTarget, type: 'keydown' | 'keyup', code: string): Event {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { code });
  Object.defineProperty(event, 'target', { value: source });
  target.dispatchEvent(event);
  return event;
}

class ElementTarget extends EventTarget {
  constructor(private readonly selector: string) {
    super();
  }

  closest(selector: string): ElementTarget | null {
    return selector.split(',').some((part) => part.trim() === this.selector) ? this : null;
  }
}

describe('KeyboardInput — confirm keys', () => {
  it('leaves Tab and Shift+Tab to browser focus navigation without confirming', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);

    const tab = key(target, 'keydown', 'Tab');
    expect(input.getInput().confirm).toBe(false);
    expect(tab.defaultPrevented).toBe(false);

    key(target, 'keyup', 'Tab');
    const shiftTab = key(target, 'keydown', 'Tab', { shiftKey: true });
    expect(input.getInput().confirm).toBe(false);
    expect(shiftTab.defaultPrevented).toBe(false);
    input.dispose();
  });

  it('continues treating other keys as confirm input', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);

    key(target, 'keydown', 'KeyA');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it.each(['button', 'a[href]', 'input'])('ignores keydown from a %s control', (selector) => {
    const target = new ElementTarget(selector);
    const input = new KeyboardInput(target);

    const event = key(target, 'keydown', 'ArrowRight');
    const state = input.getInput();

    expect(state.confirm).toBe(false);
    expect(state.dx).toBe(0);
    expect(event.defaultPrevented).toBe(false);
    input.dispose();
  });

  it('continues treating keydown from document.body as confirm input', () => {
    const document = { body: new ElementTarget('body') };
    const input = new KeyboardInput(document.body);

    key(document.body, 'keydown', 'ArrowRight');
    const state = input.getInput();

    expect(state.confirm).toBe(true);
    expect(state.dx).toBe(1);
    input.dispose();
  });

  it('releases a held key when keyup comes from an interactive element', () => {
    const body = new ElementTarget('body');
    const button = new ElementTarget('button');
    const input = new KeyboardInput(body);

    key(body, 'keydown', 'ArrowRight');
    expect(input.getInput().dx).toBe(1);

    keyFrom(body, button, 'keyup', 'ArrowRight');
    expect((input as unknown as { pressed: Set<string> }).pressed.has('ArrowRight')).toBe(false);
    expect(input.getInput().dx).toBe(0);
    input.dispose();
  });
});

describe('KeyboardInput — a key that went down on a control', () => {
  /** A key-down from `source` (a focused control or the page) reaching `target`, the listened-to window. */
  function keyDownFrom(target: EventTarget, source: EventTarget, code: string, repeat = false): Event {
    const event = new Event('keydown', { cancelable: true });
    Object.assign(event, { code, repeat });
    Object.defineProperty(event, 'target', { value: source });
    target.dispatchEvent(event);
    return event;
  }

  function setUp() {
    const window = new EventTarget();
    const body = new ElementTarget('body');
    const button = new ElementTarget('button');
    const input = new KeyboardInput(window);
    return { window, body, button, input };
  }

  it('does not count its auto-repeat on the page once the button gave the focus back, nor a non-repeat key-down, until it is released', () => {
    const { window, body, button, input } = setUp();
    keyDownFrom(window, button, 'Enter');
    keyDownFrom(window, body, 'Enter', true);
    expect(input.getInput().confirm).toBe(false);
    keyDownFrom(window, body, 'Enter', false);
    expect(input.getInput().confirm).toBe(false);

    keyFrom(window, body, 'keyup', 'Enter');
    keyDownFrom(window, body, 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it('keeps a held draw key from drawing, and from scrolling the page', () => {
    const { window, body, button, input } = setUp();
    keyDownFrom(window, button, 'Space');
    const repeat = keyDownFrom(window, body, 'Space', true);
    const state = input.getInput();
    expect(state.drawHeld).toBe(false);
    expect(state.confirm).toBe(false);
    expect(repeat.defaultPrevented).toBe(true);

    keyFrom(window, body, 'keyup', 'Space');
    keyDownFrom(window, body, 'Space');
    expect(input.getInput().drawHeld).toBe(true);
    input.dispose();
  });

  it('leaves every other key alone', () => {
    const { window, body, button, input } = setUp();
    keyDownFrom(window, button, 'Enter');
    keyDownFrom(window, body, 'ArrowRight');
    const state = input.getInput();
    expect(state.dx).toBe(1);
    expect(state.confirm).toBe(true);
    input.dispose();
  });

  it('is let go on blur, as no key can still be held', () => {
    const { window, body, button, input } = setUp();
    keyDownFrom(window, button, 'Enter');
    window.dispatchEvent(new Event('blur'));
    keyDownFrom(window, body, 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it('agrees with the ignoresKeyDown filter: each keeps the key until it is released', () => {
    const window = new EventTarget();
    const body = new ElementTarget('body');
    const button = new ElementTarget('button');
    let ignoring = true;
    const input = new KeyboardInput(window, () => ignoring);
    keyDownFrom(window, button, 'Enter');
    keyDownFrom(window, body, 'Enter', true);
    ignoring = false;
    keyDownFrom(window, body, 'Enter', true);
    expect(input.getInput().confirm).toBe(false);
    keyFrom(window, body, 'keyup', 'Enter');
    keyDownFrom(window, body, 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });
});

describe('KeyboardInput — a key released over a control that stops its key events', () => {
  type Listener = (event: Event) => void;

  /**
   * The window, with a control in it that stops its key events from going on
   * (src/ui/ranking.ts's stopKeyPropagation()): of the window's listeners
   * only the capturing ones, asked before the control, hear those.
   */
  class WindowWithStoppingControl extends EventTarget {
    private readonly capturing = new Map<string, Set<Listener>>();

    override addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions): void {
      super.addEventListener(type, listener, options);
      if (isCapture(options)) this.capturing.set(type, (this.capturing.get(type) ?? new Set()).add(listener));
    }

    override removeEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions): void {
      super.removeEventListener(type, listener, options);
      if (isCapture(options)) this.capturing.get(type)?.delete(listener);
    }

    keyFromControl(type: 'keydown' | 'keyup', code: string): void {
      const event = new Event(type, { cancelable: true });
      Object.assign(event, { code });
      Object.defineProperty(event, 'target', { value: new ElementTarget('button') });
      for (const listener of this.capturing.get(type) ?? []) listener(event);
    }
  }

  const isCapture = (options?: boolean | EventListenerOptions): boolean =>
    typeof options === 'boolean' ? options : options?.capture === true;

  it('counts the key again once pressed afresh, after discardPressed() had it wait for its release', () => {
    const window = new WindowWithStoppingControl();
    const input = new KeyboardInput(window);
    key(window, 'keydown', 'ArrowRight');
    input.discardPressed();
    window.keyFromControl('keyup', 'ArrowRight');

    key(window, 'keydown', 'ArrowRight');
    expect(input.getInput()).toMatchObject({ dx: 1, confirm: true });
    input.dispose();
  });

  it('does so for a key the filter ignored too', () => {
    const window = new WindowWithStoppingControl();
    let ignoring = true;
    const input = new KeyboardInput(window, () => ignoring);
    key(window, 'keydown', 'KeyP');
    input.discardPressed();
    ignoring = false;
    window.keyFromControl('keyup', 'KeyP');

    key(window, 'keydown', 'KeyP');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it('lets go of a held direction, and of a key that went down on another control', () => {
    const window = new WindowWithStoppingControl();
    const input = new KeyboardInput(window);
    key(window, 'keydown', 'ArrowRight');
    keyFrom(window, new ElementTarget('button'), 'keydown', 'Enter');
    window.keyFromControl('keyup', 'ArrowRight');
    window.keyFromControl('keyup', 'Enter');
    expect(input.getInput().dx).toBe(0);

    key(window, 'keydown', 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it('still hears no key-down from that control', () => {
    const window = new WindowWithStoppingControl();
    const input = new KeyboardInput(window);
    window.keyFromControl('keydown', 'ArrowRight');
    expect(input.getInput()).toMatchObject({ dx: 0, confirm: false });
    input.dispose();
  });

  it('hears nothing once disposed of', () => {
    const window = new WindowWithStoppingControl();
    const input = new KeyboardInput(window);
    key(window, 'keydown', 'ArrowRight');
    input.dispose();
    window.keyFromControl('keyup', 'ArrowRight');
    key(window, 'keyup', 'ArrowRight');
    expect(input.getInput().dx).toBe(1);
  });
});

describe('KeyboardInput — ignored key-downs', () => {
  it('does not count a key-down the filter ignores, then counts the same key once it is pressed afresh', () => {
    const target = new EventTarget();
    let ignoring = true;
    const input = new KeyboardInput(target, () => ignoring);
    key(target, 'keydown', 'Enter');
    key(target, 'keydown', 'Enter', { repeat: true });
    expect(input.getInput().confirm).toBe(false);
    key(target, 'keyup', 'Enter');
    ignoring = false;
    key(target, 'keydown', 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });
});

describe('KeyboardInput — blur clears held state (GameOver release gate support, 2026-08-22)', () => {
  it('drops held keys on blur, so a keyup missed while unfocused cannot leave a key stuck down', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'ArrowRight');
    expect(input.getInput().dx).toBe(1);

    // Focus leaves; the physical release happens elsewhere and its keyup
    // never arrives here.
    target.dispatchEvent(new Event('blur'));
    expect(input.getInput().dx).toBe(0);
    input.dispose();
  });

  it('drops a pending confirm edge on blur rather than firing it on whatever screen shows at refocus', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'KeyX');
    target.dispatchEvent(new Event('blur'));
    expect(input.getInput().confirm).toBe(false);
    input.dispose();
  });

  it('treats the same key as a fresh edge after blur (the stale entry no longer swallows it)', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'ArrowRight');
    input.getInput(); // consume the first edge
    target.dispatchEvent(new Event('blur'));

    key(target, 'keydown', 'ArrowRight'); // re-pressed after refocus
    const state = input.getInput();
    expect(state.dx).toBe(1);
    expect(state.confirm).toBe(true);
    input.dispose();
  });

  it('takes the auto-repeat of a direction held through the blur as held again, but not as a confirm, until it is pressed afresh', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'ArrowRight');
    input.getInput();
    target.dispatchEvent(new Event('blur'));

    for (let i = 0; i < 2; i++) {
      const repeat = key(target, 'keydown', 'ArrowRight', { repeat: true });
      expect(input.getInput()).toMatchObject({ dx: 1, confirm: false });
      expect(repeat.defaultPrevented).toBe(true);
    }

    key(target, 'keyup', 'ArrowRight');
    expect(input.getInput()).toMatchObject({ dx: 0, confirm: false });
    key(target, 'keydown', 'ArrowRight');
    expect(input.getInput()).toMatchObject({ dx: 1, confirm: true });
    input.dispose();
  });

  it('does not confirm by the auto-repeat of a key that pressed a button and was held through the blur, until it is pressed afresh', () => {
    const window = new EventTarget();
    const input = new KeyboardInput(window);
    keyFrom(window, new ElementTarget('button'), 'keydown', 'Enter');
    window.dispatchEvent(new Event('blur'));
    key(window, 'keydown', 'Enter', { repeat: true });
    expect(input.getInput().confirm).toBe(false);

    key(window, 'keyup', 'Enter');
    key(window, 'keydown', 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });
});

describe('KeyboardInput — discardPressed()', () => {
  it('drops the pending confirm and the held direction', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'ArrowRight');
    input.discardPressed();
    expect(input.getInput()).toEqual({ dx: 0, dy: 0, drawHeld: false, slow: false, confirm: false });
    input.dispose();
  });

  it('does not count a key still down again, by auto-repeat or otherwise, until it is released and pressed afresh', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'ArrowRight');
    input.getInput();
    input.discardPressed();

    const repeat = key(target, 'keydown', 'ArrowRight', { repeat: true });
    key(target, 'keydown', 'ArrowRight');
    expect(input.getInput()).toMatchObject({ dx: 0, confirm: false });
    // Still kept from scrolling the page.
    expect(repeat.defaultPrevented).toBe(true);

    key(target, 'keyup', 'ArrowRight');
    key(target, 'keydown', 'ArrowRight');
    expect(input.getInput()).toMatchObject({ dx: 1, confirm: true });
    input.dispose();
  });

  it('drops a key that was pressed and released before anyone read it', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'Enter');
    key(target, 'keyup', 'Enter');
    input.discardPressed();
    expect(input.getInput().confirm).toBe(false);
    key(target, 'keydown', 'Enter');
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it.each(['KeyP', 'Escape'])('covers a key down that the filter ignored (%s): its auto-repeat does not count once the filter lets it by', (code) => {
    const target = new EventTarget();
    let ignoring = true;
    const input = new KeyboardInput(target, () => ignoring);
    key(target, 'keydown', code);
    input.discardPressed();
    ignoring = false;
    key(target, 'keydown', code, { repeat: true });
    key(target, 'keydown', code);
    expect(input.getInput().confirm).toBe(false);

    key(target, 'keyup', code);
    key(target, 'keydown', code);
    expect(input.getInput().confirm).toBe(true);
    input.dispose();
  });

  it('counts a key the filter ignored that was released, or that the page lost, before the call', () => {
    for (const release of [
      (target: EventTarget) => void key(target, 'keyup', 'KeyP'),
      (target: EventTarget) => void target.dispatchEvent(new Event('blur')),
    ]) {
      const target = new EventTarget();
      let ignoring = true;
      const input = new KeyboardInput(target, () => ignoring);
      key(target, 'keydown', 'KeyP');
      release(target);
      input.discardPressed();
      ignoring = false;
      key(target, 'keydown', 'KeyP');
      expect(input.getInput().confirm).toBe(true);
      input.dispose();
    }
  });

  it('leaves the other keys alone', () => {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    key(target, 'keydown', 'ArrowRight');
    input.discardPressed();
    key(target, 'keydown', 'ArrowDown');
    expect(input.getInput()).toMatchObject({ dx: 0, dy: 1, confirm: true });
    input.dispose();
  });
});
