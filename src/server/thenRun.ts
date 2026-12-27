// The choice “then run” of “Run now” (#114): read when the run is started, and a prompt asked once the
// selection is there, through the same job as asking it by hand. The digest is in pipeline/run.ts, through the
// same code as writing one by hand; its length (#112) belongs beside the choice here.

import { prepareQuestion, startQuestion } from './questions/job.js';
import { promptById } from './questions/prompts.js';
import { parseQuestion } from './questions/request.js';
import { checkForRun } from './scopeCheck/attach.js';
import { selectionReady } from './selections/ready.js';
import type { Id, Project } from '../shared/types.js';
import { DIGEST, NOTHING, UNSET_CHOICE, type RunThen } from '../shared/thenRun.js';
import type { RunLedger } from './runs.js';

/**
 * What a run runs: the request's choice, else the project's last one. Throws when the request names a
 * prompt that doesn't exist. Undefined for the digest, which a run records by saying nothing.
 */
export function chosenThen(project: Project, requested: unknown): { choice: string; then: RunThen | undefined } {
  const choice = requested ?? project.settings.thenRun ?? UNSET_CHOICE;
  const prompt = typeof choice === 'string' && choice !== DIGEST && choice !== NOTHING ? promptById(choice) : null;
  if (typeof choice !== 'string' || (requested !== undefined && choice !== DIGEST && choice !== NOTHING && !prompt)) {
    throw new Error('This prompt doesn’t exist any more. Choose what to run.');
  }
  return { choice, then: choice === DIGEST ? undefined : { choice, ...(prompt ? { name: prompt.name } : {}) } };
}

const SELECTED = 'The walk and the selection are finished';

/** Asks the chosen prompt of the selection and ends the run. */
export async function askThen(selectionId: Id, then: RunThen, ledger: RunLedger): Promise<void> {
  const prompt = promptById(then.choice);
  // A prompt deleted before the run started has no name any more.
  const which = then.name ? `the prompt “${then.name}”` : 'the prompt chosen for this project';
  if (!prompt) return ledger.fail(`${SELECTED}, but nothing was run on them: ${which} was deleted.`);
  const couldNot = (why: string) => ledger.fail(`${SELECTED}, but “${prompt.name}” couldn’t be asked: ${why}`);

  const parsed = parseQuestion({ ...prompt.values, basedOn: { prompt: prompt.id } });
  if (!parsed.ok) return couldNot(parsed.error);
  const prepared = await prepareQuestion(selectionId, parsed.question);
  // The wait is long enough for somebody to cancel: then no question starts.
  if (ledger.cancelRequested()) return ledger.cancelled();
  if (!prepared.ok) return couldNot(prepared.error);
  const started = startQuestion(prepared, checkForRun);
  if (!started.ok) return couldNot(started.error);
  ledger.count((stats) => {
    stats.thenRun = { ...stats.thenRun!, runId: started.runId, analysisId: started.analysisId };
  });
  ledger.event('llm', 'info', `Asking “${prompt.name}” of the selection, in a run of its own`);
  ledger.done(selectionReady(ledger.stats));
}
