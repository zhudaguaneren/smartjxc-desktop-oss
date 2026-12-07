import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

export type FormEnterKeyBehavior = 'next' | 'submit' | 'noop';

interface HandleFormBehaviorKeyDownOptions {
  enterKeyBehavior?: FormEnterKeyBehavior;
  onSubmit?: () => void;
}

const focusableSelector = [
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'button',
  '[tabindex]:not([tabindex="-1"])',
]
  .map((selector) => `${selector}:not([disabled])`)
  .join(', ');

const isTextArea = (element: HTMLElement | null): element is HTMLTextAreaElement =>
  element instanceof HTMLTextAreaElement;

const isEditableField = (element: HTMLElement | null) => {
  if (!element) {
    return false;
  }

  if (isTextArea(element)) {
    return false;
  }

  return (
    element instanceof HTMLInputElement
    || element instanceof HTMLSelectElement
    || element instanceof HTMLButtonElement
  );
};

const findScope = (
  event: ReactKeyboardEvent<HTMLElement>,
  target: HTMLElement,
): HTMLElement | null =>
  (event.currentTarget instanceof HTMLElement ? event.currentTarget : null)
  || target.closest<HTMLElement>('[data-form-behavior-scope="true"]');

const focusNextField = (scope: HTMLElement, currentTarget: HTMLElement) => {
  const focusableElements = Array.from(scope.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) => element.tabIndex !== -1 && !element.hasAttribute('aria-hidden'),
  );
  const currentIndex = focusableElements.indexOf(currentTarget);

  if (currentIndex === -1) {
    return;
  }

  const nextElement = focusableElements[currentIndex + 1];
  nextElement?.focus();
};

export function handleFormBehaviorKeyDown(
  event: ReactKeyboardEvent<HTMLElement>,
  options: HandleFormBehaviorKeyDownOptions,
) {
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }

  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!isEditableField(target) || target?.closest('.ant-select, .ant-picker, [contenteditable="true"]') || target instanceof HTMLButtonElement) {
    return;
  }

  const enterKeyBehavior = options.enterKeyBehavior || 'next';
  if (enterKeyBehavior === 'submit') {
    event.preventDefault();
    options.onSubmit?.();
    return;
  }

  if (enterKeyBehavior === 'noop') {
    return;
  }

  if (!target) {
    return;
  }

  const scope = findScope(event, target);
  if (!scope) {
    return;
  }

  event.preventDefault();
  focusNextField(scope, target);
}
