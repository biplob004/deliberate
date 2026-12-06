import { browser } from 'wxt/browser';

/**
 * Content scripts can outlive their extension: when Deliberate is reloaded,
 * updated, or its permissions change, Chrome may start fresh copies while old
 * ones keep running without access to extension APIs. These helpers let a
 * script bail out quietly instead of crashing, and recognise the errors.
 */
export function extensionAlive(): boolean {
  try {
    return !!browser.runtime?.id;
  } catch {
    return false;
  }
}

/** True for errors that only mean "this copy's extension context is gone". */
export function isContextGone(e: unknown): boolean {
  const msg = String((e as Error)?.message ?? e);
  return !extensionAlive() || /context invalidated|web extension environment|Receiving end does not exist/i.test(msg);
}
