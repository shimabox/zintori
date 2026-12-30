import { afterEach, describe, expect, it, vi } from 'vitest';
import { VersusRecordStore, parseVersusRecord } from './versusRecord';

const KEY = 'zintori.versus.record';
const NONE = { win: 0, lose: 0, draw: 0 };

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => void values.delete(key),
    setItem: (key: string, value: string) => void values.set(key, String(value)),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the VS CPU record', () => {
  it('starts at 0 and counts each strength apart', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const store = new VersusRecordStore();
    expect(store.get('normal')).toEqual(NONE);
    store.add('normal', 'win');
    store.add('normal', 'win');
    store.add('normal', 'draw');
    store.add('hard', 'lose');
    expect(store.get('easy')).toEqual(NONE);
    expect(store.get('normal')).toEqual({ win: 2, lose: 0, draw: 1 });
    expect(store.get('hard')).toEqual({ win: 0, lose: 1, draw: 0 });
  });

  it('keeps the counts, with a version, under a key of its own and reads them back', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    new VersusRecordStore().add('easy', 'win');
    expect(storage.length).toBe(1);
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual({
      version: 1,
      levels: { easy: { win: 1, lose: 0, draw: 0 }, normal: NONE, hard: NONE },
    });
    expect(new VersusRecordStore().get('easy')).toEqual({ win: 1, lose: 0, draw: 0 });
  });

  it('reads whatever is damaged as 0 and keeps the rest', () => {
    const empty = { easy: NONE, normal: NONE, hard: NONE };
    for (const raw of [null, '', 'x', 'null', '3', '[]', '{}', '{"version":1}', '{"version":1,"levels":7}']) {
      expect(parseVersusRecord(raw), String(raw)).toEqual(empty);
    }
    expect(parseVersusRecord('{"version":2,"levels":{"easy":{"win":3,"lose":0,"draw":0}}}')).toEqual(empty);
    expect(
      parseVersusRecord('{"version":1,"levels":{"easy":{"win":3,"lose":-1,"draw":"4"},"normal":null,"hard":{"win":1.5,"lose":2}}}')
    ).toEqual({ easy: { win: 3, lose: 0, draw: 0 }, normal: NONE, hard: { win: 0, lose: 2, draw: 0 } });
  });

  it('adds to what another tab has stored meanwhile', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const first = new VersusRecordStore();
    const second = new VersusRecordStore();
    first.add('normal', 'win');
    second.add('normal', 'win');
    second.add('hard', 'lose');
    first.add('normal', 'draw');
    expect(first.get('normal')).toEqual({ win: 2, lose: 0, draw: 1 });
    expect(first.get('hard')).toEqual({ win: 0, lose: 1, draw: 0 });
    const reloaded = new VersusRecordStore();
    expect(reloaded.get('normal')).toEqual({ win: 2, lose: 0, draw: 1 });
    expect(reloaded.get('hard')).toEqual({ win: 0, lose: 1, draw: 0 });
  });

  it('keeps counting on top of what is stored when nothing can be written, and stores it all once it can', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    new VersusRecordStore().add('easy', 'win');
    let full = true;
    vi.stubGlobal('localStorage', {
      getItem: storage.getItem,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    });
    const store = new VersusRecordStore();
    store.add('easy', 'win');
    store.add('easy', 'lose');
    expect(store.get('easy')).toEqual({ win: 2, lose: 1, draw: 0 });
    expect(parseVersusRecord(storage.getItem(KEY)).easy).toEqual({ win: 1, lose: 0, draw: 0 });
    full = false;
    store.add('easy', 'draw');
    expect(store.get('easy')).toEqual({ win: 2, lose: 1, draw: 1 });
    expect(parseVersusRecord(storage.getItem(KEY)).easy).toEqual({ win: 2, lose: 1, draw: 1 });
    store.add('easy', 'draw');
    expect(store.get('easy')).toEqual({ win: 2, lose: 1, draw: 2 });
  });

  it('keeps counting for the page, without throwing, when storage is unavailable', () => {
    const fail = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { ...memoryStorage(), getItem: fail, setItem: fail });
    const store = new VersusRecordStore();
    expect(() => store.add('normal', 'lose')).not.toThrow();
    expect(store.get('normal')).toEqual({ win: 0, lose: 1, draw: 0 });
    store.add('normal', 'win');
    expect(store.get('normal')).toEqual({ win: 1, lose: 1, draw: 0 });
  });
});
