// The server's app: every route there is. Routes lie in the module whose data they show, as routes.ts or *Routes.ts;
// ./api/ holds those of no such module. What every answer needs comes with appWith (./http/app.ts).

import type { FastifyInstance } from 'fastify';
import { appWith } from './http/app.js';
import { checkForRun } from './scopeCheck/attach.js';
import { registerAnalyses } from './analyses/routes.js';
import { registerCollections } from './api/collections.js';
import { registerCommentExport } from './export/commentRoutes.js';
import { registerCommentFinding } from './comments/findRoutes.js';
import { registerCommentJudging } from './comments/judgeRoutes.js';
import { registerComments } from './comments/routes.js';
import { registerChanges } from './changes/routes.js';
import { registerCombine } from './combined/routes.js';
import { registerCompare } from './selections/compareRoutes.js';
import { registerDeletion } from './api/deletion.js';
import { registerNames } from './api/names.js';
import { registerMerge } from './combine/routes.js';
import { registerFindingNews } from './findingNews/routes.js';
import { registerFindings } from './questions/findingRoutes.js';
import { registerDigestPrompt } from './analyses/digestPromptRoutes.js';
import { registerDigests } from './analyses/digestRoutes.js';
import { registerExport } from './export/routes.js';
import { registerFollowUp } from './questions/toSelectionRoutes.js';
import { registerNewSelection } from './api/newSelection.js';
import { registerPlanner } from './api/planner.js';
import { registerProjects } from './api/projects.js';
import { registerPrompts } from './api/prompts.js';
import { registerMissingParts } from './questions/missingRoutes.js';
import { registerQuestionForm } from './questions/formRoutes.js';
import { registerQuestions } from './questions/routes.js';
import { registerRefresh } from './refresh/routes.js';
import { registerRuns } from './api/runs.js';
import { registerStartRun } from './api/startRun.js';
import { registerScopeChecks } from './scopeCheck/routes.js';
import { registerWayOut } from './scopeCheck/wayOutRoutes.js';
import { registerSelections } from './selections/routes.js';
import { registerTrials } from './questions/trialRoutes.js';
import { registerWalkTopic } from './api/walkTopic.js';
import { registerSecretsMask, registerSetup } from './api/setup.js';
import { registerChatModels } from './api/chatModels.js';

export const buildApp = (): FastifyInstance =>
  appWith(
    registerSetup,
    registerChatModels,
    registerPlanner,
    registerProjects,
    registerStartRun,
    registerRuns,
    registerNewSelection,
    registerAnalyses,
    registerQuestions(checkForRun),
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
