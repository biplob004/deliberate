import { browser } from 'wxt/browser';
import { focusMode, hideShorts, redirectShorts } from '@/lib/settings';

const focusBox = document.querySelector<HTMLInputElement>('#focusMode')!;
const hideBox = document.querySelector<HTMLInputElement>('#hideShorts')!;
const redirectBox = document.querySelector<HTMLInputElement>('#redirectShorts')!;

async function render() {
  focusBox.checked = await focusMode.getValue();
  hideBox.checked = await hideShorts.getValue();
  redirectBox.checked = await redirectShorts.getValue();
  redirectBox.disabled = !hideBox.checked; // redirect only applies while Shorts are hidden
}

focusBox.addEventListener('change', () => focusMode.setValue(focusBox.checked));
hideBox.addEventListener('change', async () => {
  await hideShorts.setValue(hideBox.checked);
  await render();
});
redirectBox.addEventListener('change', () => redirectShorts.setValue(redirectBox.checked));
document.querySelector('#setup')!.addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
  window.close();
});

void render();
