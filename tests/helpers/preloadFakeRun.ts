/**
 * Loaded into the server process with `--import`: Telegram and the models are fakes, and the run
 * stops for good where `STOP_IN` says, `walk`, `writer` or `jev`. It then prints "STOPPED_THERE".
 * With `SIGNAL_BEFORE_LISTEN`, the server is sent SIGTERM just before it listens. With `SIGINT_TWICE`,
 * a SIGINT is followed by another, as npm passes on a Ctrl-C; it prints "SECOND SIGINT" when that arrives.
 * `REAL` names one of the two that stays real, `telegram` or `llm`, and `LIBRARY` puts an invented
 * client of the Telegram library under the real telegram.ts (fakeLibrary.ts).
 */
import { registerHooks } from 'node:module';
import net from 'node:net';

if (process.env.SIGNAL_BEFORE_LISTEN) {
  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function (this: net.Server, ...args: unknown[]) {
    process.kill(process.pid, 'SIGTERM');
    // Late enough for the signal to be taken first.
    setTimeout(() => Reflect.apply(listen, this, args), 200);
    return this;
  } as typeof listen;
}

if (process.env.SIGINT_TWICE) {
  // Sent once the first has arrived: the system makes one of two that wait together.
  process.once('SIGINT', () => {
    process.prependOnceListener('SIGINT', () => console.log('SECOND SIGINT'));
    process.kill(process.pid, 'SIGINT');
  });
}

const REPLACED = ['telegram', 'llm'].filter((name) => name !== process.env.REAL);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const found = nextResolve(specifier, context);
    // The fakes themselves import the real modules they stand in for.
    if (context.parentURL?.includes('/tests/helpers/fake')) return found;
    const name = REPLACED.find((n) => found.url.endsWith(`/src/server/${n}.ts`));
    return name ? { ...found, url: new URL(`./fake-${name}.ts`, import.meta.url).href } : found;
  },
});

if (process.env.LIBRARY) await import('./fakeLibrary.js');
