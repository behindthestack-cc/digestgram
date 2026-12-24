/** The measurement of comments (#124): see scripts/commentJudgement/command.ts, or --help. */
import 'dotenv/config';
import { run } from './commentJudgement/command.js';

process.exit(await run(process.argv.slice(2), (line) => console.error(line)));
