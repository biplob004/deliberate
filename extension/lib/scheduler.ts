/**
 * One queue for every AI request the extension makes.
 *
 * - Lower priority number runs first (Ask = 0, on-screen card = 1, off-screen card = 2).
 * - At most `concurrency` jobs run at once, so the model is never flooded.
 * - Jobs share a key: asking again for a queued or running key returns the
 *   same promise, and a more urgent request moves the queued job forward.
 * - pause()/resume() hold back jobs at or below a priority (Ask pauses card sorting).
 */
export const Priority = { ask: 0, visible: 1, offscreen: 2 } as const;
export type PriorityLevel = (typeof Priority)[keyof typeof Priority];

interface Job<T = unknown> {
  key: string;
  priority: number;
  seq: number;
  run: () => Promise<T>;
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}

export class Scheduler {
  private queue: Job[] = [];
  private byKey = new Map<string, Job>();
  private running = 0;
  private seq = 0;
  private pausedFrom = Infinity; // jobs with priority >= this wait

  constructor(private readonly concurrency = 2) {}

  run<T>(key: string, priority: number, run: () => Promise<T>): Promise<T> {
    const existing = this.byKey.get(key) as Job<T> | undefined;
    if (existing) {
      if (priority < existing.priority) existing.priority = priority; // still queued: move forward
      return existing.promise;
    }
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const job: Job<T> = { key, priority, seq: this.seq++, run, promise, resolve, reject };
    this.queue.push(job as Job);
    this.byKey.set(key, job as Job);
    this.pump();
    return promise;
  }

  /** Hold back queued jobs with priority >= `from` until resume(). Running jobs finish. */
  pause(from: number) {
    this.pausedFrom = from;
  }

  resume() {
    this.pausedFrom = Infinity;
    this.pump();
  }

  get size() {
    return { queued: this.queue.length, running: this.running };
  }

  private pump() {
    while (this.running < this.concurrency) {
      const ready = this.queue.filter((j) => j.priority < this.pausedFrom);
      if (!ready.length) return;
      ready.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      const job = ready[0]!;
      this.queue.splice(this.queue.indexOf(job), 1);
      this.running++;
      job
        .run()
        .then(job.resolve, job.reject)
        .finally(() => {
          this.running--;
          this.byKey.delete(job.key);
          this.pump();
        });
    }
  }
}
