import { describe, expect, it } from 'vitest';
import { Priority, Scheduler } from '@/lib/scheduler';

/** A job that finishes when `release()` is called, recording when it started. */
function gate(log: string[], name: string) {
  let release!: () => void;
  const done = new Promise<void>((r) => (release = r));
  return {
    run: async () => {
      log.push(name);
      await done;
      return name;
    },
    release: () => release(),
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Scheduler', () => {
  it('runs at most `concurrency` jobs, most urgent first', async () => {
    const s = new Scheduler(1);
    const log: string[] = [];
    const a = gate(log, 'first'), b = gate(log, 'offscreen'), c = gate(log, 'visible'), d = gate(log, 'ask');
    const pa = s.run('a', Priority.offscreen, a.run);
    void s.run('b', Priority.offscreen, b.run);
    void s.run('c', Priority.visible, c.run);
    void s.run('d', Priority.ask, d.run);
    await tick();
    expect(log).toEqual(['first']);
    a.release();
    await pa;
    await tick();
    d.release();
    await tick();
    c.release();
    await tick();
    b.release();
    await tick();
    expect(log).toEqual(['first', 'ask', 'visible', 'offscreen']);
  });

  it('shares one job between identical keys and moves it forward on a more urgent request', async () => {
    const s = new Scheduler(1);
    const log: string[] = [];
    const block = gate(log, 'block'), x = gate(log, 'x'), y = gate(log, 'y');
    void s.run('block', Priority.ask, block.run);
    void s.run('y', Priority.offscreen, y.run);
    const p1 = s.run('x', Priority.offscreen, x.run);
    const p2 = s.run('x', Priority.visible, async () => 'never runs');
    expect(p2).toBe(p1);
    block.release();
    await tick();
    x.release();
    expect(await p1).toBe('x');
    await tick();
    y.release();
    await tick();
    expect(log).toEqual(['block', 'x', 'y']); // x jumped ahead of y
  });

  it('holds back lower-priority jobs while paused', async () => {
    const s = new Scheduler(2);
    const log: string[] = [];
    s.pause(Priority.visible);
    const card = gate(log, 'card'), ask = gate(log, 'ask');
    void s.run('card', Priority.visible, card.run);
    void s.run('ask', Priority.ask, ask.run);
    await tick();
    expect(log).toEqual(['ask']);
    s.resume();
    await tick();
    expect(log).toEqual(['ask', 'card']);
  });

  it('passes errors to the caller and keeps going', async () => {
    const s = new Scheduler(1);
    await expect(s.run('bad', 1, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(s.run('good', 1, async () => 'ok')).resolves.toBe('ok');
  });
});
