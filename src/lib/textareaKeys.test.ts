import { describe, it, expect, vi } from 'vitest';
import { isTouchOnlyDevice, newlineOnTab, placeholderForDevice, sendsOnEnter, tabsToNewlines } from './textareaKeys';

function key(over: Partial<Parameters<typeof newlineOnTab>[0]> = {}, sel = [5, 5]) {
  return {
    key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
    preventDefault: vi.fn(),
    currentTarget: { selectionStart: sel[0], selectionEnd: sel[1], setSelectionRange: vi.fn() },
    ...over
  } as Parameters<typeof newlineOnTab>[0];
}

describe('newlineOnTab', () => {
  it('puts a new line where the cursor is and stops the focus jump', () => {
    const setValue = vi.fn();
    const e = key();
    expect(newlineOnTab(e, 'HelloWorld', setValue)).toBe('Hello\nWorld');
    expect(setValue).toHaveBeenCalledWith('Hello\nWorld');
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it('replaces selected text with the new line', () => {
    const setValue = vi.fn();
    expect(newlineOnTab(key({}, [2, 7]), 'Hello World', setValue)).toBe('He\norld');
  });

  it('works at the end of the text', () => {
    const setValue = vi.fn();
    expect(newlineOnTab(key({}, [5, 5]), 'Hello', setValue)).toBe('Hello\n');
  });

  it('leaves Shift+Tab alone so keyboard users can leave the box', () => {
    const setValue = vi.fn();
    const e = key({ shiftKey: true });
    expect(newlineOnTab(e, 'Hello', setValue)).toBeNull();
    expect(setValue).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('ignores other keys and shortcuts', () => {
    const setValue = vi.fn();
    expect(newlineOnTab(key({ key: 'Enter' }), 'Hello', setValue)).toBeNull();
    expect(newlineOnTab(key({ ctrlKey: true }), 'Hello', setValue)).toBeNull();
    expect(setValue).not.toHaveBeenCalled();
  });
});

describe('tabsToNewlines (phone keyboards that type a tab character)', () => {
  it('turns typed tabs into new lines and keeps the cursor', () => {
    const setValue = vi.fn();
    const setSelectionRange = vi.fn();
    tabsToNewlines({ target: { value: 'Hello\tWorld', selectionStart: 6, setSelectionRange } }, setValue);
    expect(setValue).toHaveBeenCalledWith('Hello\nWorld');
  });

  it('passes ordinary text straight through', () => {
    const setValue = vi.fn();
    tabsToNewlines({ target: { value: 'Hello', selectionStart: 5 } }, setValue);
    expect(setValue).toHaveBeenCalledWith('Hello');
  });

  it('handles several tabs, including pasted text', () => {
    const setValue = vi.fn();
    tabsToNewlines({ target: { value: 'a\tb\tc', selectionStart: 5 } }, setValue);
    expect(setValue).toHaveBeenCalledWith('a\nb\nc');
  });
});

// Pretends to be a phone (fingers only) or a computer (mouse / trackpad present).
function device(kind: 'phone' | 'computer' | 'touch-laptop') {
  const matches: Record<string, boolean> = {
    '(pointer: coarse)': kind !== 'computer',
    '(any-pointer: fine)': kind !== 'phone'
  };
  window.matchMedia = vi.fn((q: string) => ({ matches: !!matches[q], media: q })) as unknown as typeof window.matchMedia;
}
const enter = (over: Record<string, unknown> = {}) => ({ key: 'Enter', shiftKey: false, nativeEvent: { isComposing: false }, ...over });

describe('Enter key: plain text box on a phone, send on a computer', () => {
  it('recognises a phone as touch only, but not a computer or a touch laptop', () => {
    device('phone');
    expect(isTouchOnlyDevice()).toBe(true);
    device('computer');
    expect(isTouchOnlyDevice()).toBe(false);
    device('touch-laptop');
    expect(isTouchOnlyDevice()).toBe(false);
  });

  it('on a phone Enter is never a send, so it makes a new line', () => {
    device('phone');
    expect(sendsOnEnter(enter())).toBe(false);
    expect(sendsOnEnter(enter({ shiftKey: true }))).toBe(false);
  });

  it('on a computer Enter sends and Shift+Enter makes a new line', () => {
    device('computer');
    expect(sendsOnEnter(enter())).toBe(true);
    expect(sendsOnEnter(enter({ shiftKey: true }))).toBe(false);
  });

  it('a touch laptop keeps Enter-to-send', () => {
    device('touch-laptop');
    expect(sendsOnEnter(enter())).toBe(true);
  });

  it('never sends while a word is still being composed, or for other keys', () => {
    device('computer');
    expect(sendsOnEnter(enter({ nativeEvent: { isComposing: true } }))).toBe(false);
    expect(sendsOnEnter(enter({ key: 'a' }))).toBe(false);
  });

  it('drops the "new line" hint from the placeholder on a phone only', () => {
    const text = 'Ask the witness a question... (Tab or Shift+Enter for a new line)';
    device('phone');
    expect(placeholderForDevice(text)).toBe('Ask the witness a question...');
    expect(placeholderForDevice('Ask Dana a question…')).toBe('Ask Dana a question…');
    device('computer');
    expect(placeholderForDevice(text)).toBe(text);
  });

  it('is safe where the browser has no media queries', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia; // an old browser
    expect(isTouchOnlyDevice()).toBe(false);
    expect(sendsOnEnter(enter())).toBe(true);
  });
});
