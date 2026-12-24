/**
 * Loaded into the server process with `--import`: Telegram and the models are fakes, and the run
 * stops for good where `STOP_IN` says, `walk`, `writer` or `jev`. It then prints "STOPPED_THERE".
 */
import { registerHooks } from 'node:module';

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
