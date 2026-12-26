/**
 * How long `work` held the server at most, with the time and the processor time it took. Node's
 * monitor of the event loop misses a block that is read right after the work, or that starts right
 * after it is switched on: it needs a tick of its own on both sides.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

const TICK_MS = 30;

export async function longestBlock<T>(work: () => Promise<T>): Promise<{ result: T; blockMs: number; wallMs: number; cpuMs: number }> {
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  await sleep(TICK_MS);
  const cpu = process.cpuUsage();
  const started = performance.now();
  const result = await work();
  const wallMs = performance.now() - started;
  const used = process.cpuUsage(cpu);
  await sleep(TICK_MS);
  delay.disable();
  return { result, blockMs: delay.max / 1e6, wallMs, cpuMs: (used.user + used.system) / 1000 };
}
