import { browser } from 'wxt/browser';
import type { PriorityLevel } from './scheduler';
import type { ToolStatus } from './companion';

/** A card's details sent for classification. */
export interface VideoInfo {
  id: string;
  kind: 'video' | 'playlist';
  title: string;
  channel: string;
}

/** Every message the background worker answers, with its response type. */
export interface Messages {
  classify: { req: { video: VideoInfo; priority: PriorityLevel }; res: { category: string } | { error: string; code?: string } };
  'speed-test': { req: Record<string, never>; res: { msPerVideo: number } | { error: string } };
  'clear-cache': { req: Record<string, never>; res: { ok: true } };
  'open-setup': { req: Record<string, never>; res: { ok: true } };
  'companion-status': {
    req: Record<string, never>;
    res:
      | { state: 'ok'; version: string; tools: ToolStatus }
      | { state: 'permission' | 'missing' | 'error'; msg: string };
  };
  'watch-time': { req: { day: string; category: string; seconds: number }; res: { ok: true } };
  'companion-prepare': { req: Record<string, never>; res: { tools: ToolStatus } | { error: string } };
}

/** Name of the long-lived connection a YouTube tab opens for one Ask. */
export const ASK_PORT = 'ask';

export type MessageType = keyof Messages;
export type Envelope = { [K in MessageType]: { type: K } & Messages[K]['req'] }[MessageType];

/** Send a typed message to the background worker. */
export function send<K extends MessageType>(type: K, req: Messages[K]['req']): Promise<Messages[K]['res']> {
  return browser.runtime.sendMessage({ type, ...req });
}

/** Register typed handlers in the background worker. */
export function handle(handlers: { [K in MessageType]: (req: Messages[K]['req']) => Promise<Messages[K]['res']> }) {
  browser.runtime.onMessage.addListener((msg: Envelope, _sender, sendResponse) => {
    const fn = handlers[msg?.type] as ((r: unknown) => Promise<unknown>) | undefined;
    if (!fn) return false;
    fn(msg).then(sendResponse, (e: Error) => sendResponse({ error: e.message }));
    return true; // keep the channel open for the async answer
  });
}
