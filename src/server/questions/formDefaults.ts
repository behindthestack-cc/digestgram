// What a form of a question starts with when nothing is chosen: the form of a selection and the one
// that changes a saved prompt.

import { getConfig } from '../config.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS, systemPrompt as reconcilerPrompt, type Stage } from '../reconciler/prompt.js';
import type { QuestionFormData } from '../../shared/questionForm.js';
import { DEFAULT_INSTRUCTIONS, FIXED } from './prompt.js';
import { defaultReader, defaultReconciler } from './snapshotFor.js';

/** Without instructions a prompt is the two line breaks before the fixed part, and that part. */
const fixedOf = (stage: Stage): string => reconcilerPrompt(stage, '').trimStart();

/** `projectLanguage` is the project's digest language, empty where there is no project. */
export function formDefaults(projectLanguage: string): QuestionFormData['defaults'] {
  const cfg = getConfig();
  return {
    instructions: { reader: DEFAULT_INSTRUCTIONS, reconciler: RECONCILER_INSTRUCTIONS },
    fixed: {
      reader: FIXED,
      reconciler: { answer: fixedOf('answer'), group: fixedOf('group'), names: fixedOf('names'), merge: fixedOf('merge'), check: fixedOf('check'), write: fixedOf('write') } satisfies Record<Stage, string>,
    },
    models: { reader: defaultReader(), reconciler: defaultReconciler() },
    partChars: cfg.analysis.partChars,
    projectLanguage: projectLanguage || cfg.digest.language,
  };
}
