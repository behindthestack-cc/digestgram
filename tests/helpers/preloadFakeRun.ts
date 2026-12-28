/**
 * Loaded into the server process with `--import`: Telegram and the models are fakes, and the run
 * stops for good where `STOP_IN` says, `walk`, `writer` or `jev`. It then prints "STOPPED_THERE".
 * With `SIGNAL_BEFORE_LISTEN`, the server is sent SIGTERM just before it listens.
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

const REPLACED = ['telegram', 'llm'];

registerHooks({
  resolve(specifier, context, nextResolve) {
    const found = nextResolve(specifier, context);
    // The fakes themselves import the real modules they stand in for.
    if (context.parentURL?.includes('/tests/helpers/fake')) return found;
    const name = REPLACED.find((n) => found.url.endsWith(`/src/server/${n}.ts`));
    return name ? { ...found, url: new URL(`./fake-${name}.ts`, import.meta.url).href } : found;
  },
});
