import { browser } from 'wxt/browser';
import { statsRange, trackWatchTime } from '@/lib/settings';
import { formatDuration, lastDays, summarize, watchLog } from '@/lib/watchtime';

type Range = 'today' | 'week' | 'month';
const RANGES: Record<Range, { days: number; label: string; empty: string }> = {
  today: { days: 1, label: 'watched today', empty: 'Nothing watched today yet.' },
  week: { days: 7, label: 'in the last 7 days', empty: 'Nothing watched in the last 7 days.' },
  month: { days: 30, label: 'in the last 30 days', empty: 'Nothing watched in the last 30 days.' },
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

async function render() {
  const range = await statsRange.getValue();
  for (const b of document.querySelectorAll<HTMLElement>('.range button')) {
    b.setAttribute('aria-selected', String(b.dataset.range === range));
  }
  const { total, rows } = summarize(await watchLog.getValue(), lastDays(RANGES[range].days));
  $('#total').textContent = formatDuration(total);
  $('#total-label').textContent = RANGES[range].label;

  const max = rows[0]?.seconds ?? 1;
  $('#bars').replaceChildren(
    ...rows.map(({ category, seconds }) => {
      const li = document.createElement('li');
      const share = Math.round((seconds / total) * 100);
      li.title = `${category}: ${formatDuration(seconds)}, ${share}% of your watch time`;
      const name = Object.assign(document.createElement('span'), { className: 'name', textContent: category });
      const value = Object.assign(document.createElement('span'), { className: 'value', textContent: formatDuration(seconds) });
      const bar = Object.assign(document.createElement('div'), { className: 'bar' });
      const fill = Object.assign(document.createElement('div'), { className: 'fill' });
      fill.style.width = `${(seconds / max) * 100}%`;
      bar.append(fill);
      li.append(name, value, bar);
      return li;
    }),
  );

  const empty = $('#empty');
  const tracking = await trackWatchTime.getValue();
  empty.hidden = rows.length > 0 && tracking;
  empty.textContent = tracking ? RANGES[range].empty : 'Watch time tracking is off. Turn it on in Setup and settings.';
}

for (const b of document.querySelectorAll<HTMLElement>('.range button')) {
  b.addEventListener('click', () => void statsRange.setValue(b.dataset.range as Range).then(render));
}
$('#setup').addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
  window.close();
});
watchLog.watch(render); // live while the popup is open
void render();
