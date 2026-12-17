import type { KeyboardEvent } from 'react';

/**
 * Tab moves to the next line inside a text box instead of jumping to the next button.
 * Shift+Tab still moves focus away, so keyboard users are never trapped in the box.
 * Returns the new text when it handled the key, or null when it did nothing.
 */
export function newlineOnTab(
  e: Pick<KeyboardEvent<HTMLTextAreaElement>, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'preventDefault'> & {
    currentTarget: Pick<HTMLTextAreaElement, 'selectionStart' | 'selectionEnd'> & { setSelectionRange?: HTMLTextAreaElement['setSelectionRange'] };
  },
  value: string,
  setValue: (next: string) => void
): string | null {
  if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return null;
  e.preventDefault();
  const el = e.currentTarget;
  const start = el.selectionStart ?? value.length;
  const end = el.selectionEnd ?? start;
  const next = `${value.slice(0, start)}\n${value.slice(end)}`;
  setValue(next);
  // put the cursor right after the new line once React has re-rendered the text
  requestAnimationFrame(() => el.setSelectionRange?.(start + 1, start + 1));
  return next;
}

/**
 * Phone keyboards that have a Tab key type a tab character instead of sending a Tab key press.
 * Run every change through this so those tabs become new lines too, with the cursor kept in place.
 */
export function tabsToNewlines(
  e: { target: { value: string; selectionStart: number | null; setSelectionRange?: HTMLTextAreaElement['setSelectionRange'] } },
  setValue: (next: string) => void
): void {
  const raw = e.target.value;
  if (!raw.includes('\t')) {
    setValue(raw);
    return;
  }
  const caret = e.target.selectionStart ?? raw.length;
  const el = e.target;
  setValue(raw.replace(/\t/g, '\n'));
  // a tab and a new line are both one character, so the cursor stays where it was
  requestAnimationFrame(() => el.setSelectionRange?.(caret, caret));
}

/**
 * A phone or tablet used with fingers only: no mouse, trackpad or other fine pointer.
 * (Laptops with a touch screen and phones with a Bluetooth mouse still count as having a fine pointer.)
 */
export function isTouchOnlyDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
}

/**
 * Should this key press send the message?
 * On a computer, Enter sends (Shift+Enter makes a new line). On a phone the box is a plain text box:
 * Enter makes a new line and the on-screen button sends. Enter while a keyboard is still composing a word
 * (predictive text, other alphabets) is never a send.
 */
export function sendsOnEnter(e: { key: string; shiftKey: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent?.isComposing) return false;
  return !isTouchOnlyDevice();
}

/** The hint at the end of a placeholder, e.g. "(Tab or Shift+Enter for a new line)", doesn't apply to a phone. */
export function placeholderForDevice(text: string): string {
  return isTouchOnlyDevice() ? text.replace(/\s*\([^)]*\)\s*$/, '') : text;
}
