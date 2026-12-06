/** The category bar at the bottom of YouTube pages, in its own shadow root. */

export interface BarState {
  total: number;
  sorting: number;
  error: string | null;
  active: string | null;
  chips: { name: string; count: number }[];
  canLoadMore: boolean;
  loadingMore: boolean;
  hidden: boolean;
}

export interface BarActions {
  pick: (category: string) => void;
  loadMore: () => void;
  openSetup: () => void;
}

const CSS = `
  :host { all: initial; position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%);
          z-index: 2147483000; max-width: calc(100vw - 32px); }
  :host([hidden]) { display: none; }
  .wrap { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 14px;
          background: rgba(22, 24, 21, 0.94); color: #f1f3ee; box-shadow: 0 8px 28px rgba(0,0,0,.35);
          font: 13px/1.3 Roboto, Arial, sans-serif; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .status { color: #b9beb3; font-size: 12px; }
  .status.err { color: #ffab91; }
  .status button { all: unset; cursor: pointer; text-decoration: underline; color: inherit; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip, .more { all: unset; cursor: pointer; border-radius: 999px; font: 500 13px Roboto, Arial, sans-serif; }
  .chip { padding: 5px 11px; background: #343831; color: #f1f3ee; }
  .chip:hover { background: #444a40; }
  .chip[aria-pressed="true"] { background: #e8f2e8; color: #14301f; }
  .chip .n { opacity: .6; margin-left: 5px; font-variant-numeric: tabular-nums; }
  .more { padding: 3px 10px; font-size: 12px; border: 1px solid #555b51; }
  .more[aria-disabled="true"] { opacity: .5; cursor: default; }
  .chip:focus-visible, .more:focus-visible, .status button:focus-visible { outline: 2px solid #8fd1a8; outline-offset: 2px; }
`;

let host: HTMLElement | null = null;
let statusEl: HTMLElement;
let chipsEl: HTMLElement;
let moreEl: HTMLButtonElement;
let actions: BarActions | null = null;
let lastChips = '';

function ensure(): boolean {
  if (host) return true;
  if (!document.body) return false;
  host = document.createElement('deliberate-focus-bar');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>
    <div class="wrap" role="toolbar" aria-label="Deliberate categories">
      <div class="top"><div class="status" aria-live="polite"></div><button class="more" hidden>Load more</button></div>
      <div class="chips"></div>
    </div>`;
  statusEl = root.querySelector('.status')!;
  chipsEl = root.querySelector('.chips')!;
  moreEl = root.querySelector('.more')!;
  chipsEl.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.chip');
    if (b?.dataset.cat) actions?.pick(b.dataset.cat);
  });
  moreEl.addEventListener('click', () => actions?.loadMore());
  statusEl.addEventListener('click', (e) => {
    if ((e.target as Element).closest('button')) actions?.openSetup();
  });
  document.body.appendChild(host);
  return true;
}

export function renderBar(state: BarState | null, act?: BarActions) {
  if (act) actions = act;
  if (!state) {
    host?.setAttribute('hidden', '');
    return;
  }
  if (!ensure() || !host) return;
  host.toggleAttribute('hidden', state.hidden);
  if (state.hidden) return;

  // Status line
  statusEl.classList.toggle('err', !!state.error);
  if (state.error) {
    statusEl.replaceChildren(`AI unavailable: ${state.error} `, button('Open setup'));
  } else if (state.sorting) {
    statusEl.textContent = `Sorting ${state.sorting} video${state.sorting === 1 ? '' : 's'}…`;
  } else if (state.active) {
    statusEl.textContent = `Showing ${state.active}. Click it again to hide.`;
  } else {
    statusEl.textContent = `${state.total} videos hidden. Pick what you came here for.`;
  }

  moreEl.hidden = !state.canLoadMore;
  moreEl.setAttribute('aria-disabled', String(state.loadingMore));
  moreEl.textContent = state.loadingMore ? 'Loading…' : 'Load more';

  const sig = JSON.stringify([state.chips, state.active]);
  if (sig === lastChips) return;
  lastChips = sig;
  chipsEl.replaceChildren(
    ...state.chips.map(({ name, count }) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.cat = name;
      b.setAttribute('aria-pressed', String(name === state.active));
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(count);
      b.append(name, n);
      return b;
    }),
  );
}

/** Removes the bar (when this copy of the script is replaced). */
export function destroyBar() {
  host?.remove();
  host = null;
  actions = null;
  lastChips = '';
}

function button(text: string) {
  const b = document.createElement('button');
  b.textContent = text;
  return b;
}
