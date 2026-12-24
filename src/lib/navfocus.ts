// Focus handoff for navigations that start inside a temporary overlay (command
// palette or mobile knowledge drawer). Their normal close-to-trigger restoration
// would land keyboard users back in the header instead of the new article.
let contentFocusPending = false;
let suppressTriggerUntil = 0;

export function requestContentFocus() {
  contentFocusPending = true;
  suppressTriggerUntil = performance.now() + 600;
}

export function suppressTriggerFocus() {
  return performance.now() < suppressTriggerUntil;
}

export function consumeContentFocus() {
  const pending = contentFocusPending;
  contentFocusPending = false;
  return pending;
}
