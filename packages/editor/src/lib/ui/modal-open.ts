/**
 * Whether a modal window (the explorer's drawer, a dialog) is open. The page
 * behind it must not take the focus then: the window takes it back at once
 * and selects the text of its field, so the next letter typed would replace
 * the ones before.
 */
export const modalOpen = (): boolean => document.querySelector('[aria-modal="true"]') !== null;
