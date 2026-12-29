/** The repo's test settings, narrowed to the test files of one part of a mistake run (#242). */
import { mergeConfig, type UserConfig } from 'vite';
import fs from 'node:fs';
import base from '../../vite.config.js';

const include: string[] = JSON.parse(fs.readFileSync(process.env.MISTAKES_TESTS ?? '', 'utf8'));

export default mergeConfig(base as UserConfig, { test: { include } } as object);
