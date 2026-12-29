/** The repo's test settings, narrowed to the test files of one part of a mistake run (#242). */
import { mergeConfig, type UserConfig } from 'vite';
import fs from 'node:fs';
import base from '../../vite.config.js';

const include: string[] = JSON.parse(fs.readFileSync(process.env.MISTAKES_TESTS ?? '', 'utf8'));

// Counting which tests reach a mistake slows them, and a test that only got slow must not be taken for a red one. A
// mistake that hangs is ended by Stryker's own limit (`timeoutMS` and `timeoutFactor`), which this doesn't move. Nor
// does it move a limit that a test sets itself.
const SLOW = 300_000;

export default mergeConfig(base as UserConfig, { test: { include, testTimeout: SLOW, hookTimeout: SLOW } } as object);
