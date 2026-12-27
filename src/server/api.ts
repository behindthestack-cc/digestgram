// The server's app: every route there is, in ./api/. What every answer needs comes with appWith (./http/app.ts).

import type { FastifyInstance } from 'fastify';
import { appWith } from './http/app.js';
import { registerAnalyses } from './api/analyses.js';
import { registerCollections } from './api/collections.js';
import { registerCommentExport } from './api/commentExport.js';
import { registerCommentFinding } from './api/commentFinding.js';
import { registerCommentJudging } from './api/commentJudging.js';
import { registerComments } from './api/comments.js';
import { registerChanges } from './api/changes.js';
import { registerCombine } from './api/combine.js';
import { registerCompare } from './api/compare.js';
import { registerDeletion } from './api/deletion.js';
import { registerNames } from './api/names.js';
import { registerMerge } from './api/merge.js';
import { registerFindingNews } from './api/findingNews.js';
import { registerFindings } from './api/findings.js';
import { registerDigestPrompt } from './api/digestPrompt.js';
import { registerDigests } from './api/digests.js';
import { registerExport } from './api/export.js';
import { registerFollowUp } from './api/followUp.js';
import { registerNewSelection } from './api/newSelection.js';
import { registerPlanner } from './api/planner.js';
import { registerProjects } from './api/projects.js';
import { registerPrompts } from './api/prompts.js';
import { registerMissingParts } from './api/missingParts.js';
import { registerQuestionForm } from './api/questionForm.js';
import { registerQuestions } from './api/questions.js';
import { registerRefresh } from './api/refresh.js';
import { registerRuns } from './api/runs.js';
import { registerScopeChecks } from './api/scopeChecks.js';
import { registerWayOut } from './api/wayOut.js';
import { registerSelections } from './api/selections.js';
import { registerTrials } from './api/trials.js';
import { registerWalkTopic } from './api/walkTopic.js';
import { registerSecretsMask, registerSetup } from './api/setup.js';

export const buildApp = (): FastifyInstance =>
  appWith(
    registerSetup,
    registerPlanner,
    registerProjects,
    registerRuns,
    registerNewSelection,
    registerAnalyses,
    registerQuestions,
    registerFindings,
    registerFollowUp,
    registerMissingParts,
    registerQuestionForm,
    registerPrompts,
    registerTrials,
    registerScopeChecks,
    registerWayOut,
    registerDigests,
    registerDigestPrompt,
    registerExport,
    registerCollections,
    registerSelections,
    registerCompare,
    registerCombine,
    registerChanges,
    registerFindingNews,
    registerMerge,
    registerWalkTopic,
    registerDeletion,
    registerComments,
    registerCommentFinding,
    registerCommentExport,
    registerCommentJudging,
    registerNames,
    registerRefresh,
    registerSecretsMask,
  );
