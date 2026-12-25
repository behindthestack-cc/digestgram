import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectBody } from '../src/client/project/ProjectBody.js';
import { emptyStats } from '../src/server/db/runs.js';
import { recorded } from '../src/server/snapshot.js';
import type { CollectionSummary, ProjectCollections } from '../src/shared/collections.js';
import type { ProjectBrief, RunSummary } from '../src/shared/types.js';

/** What a project's page puts first (#93). */

const brief: ProjectBrief = {
  description: 'Rock pools', answers: [], keywords: ['crab'], topicStatement: 'Life in rock pools', coverage: ['Anemones and their neighbours'],
  sections: ['Tides'], filterRules: ['Drop posts about boats'],
};

const collection: CollectionSummary = {
  id: 'col_1', name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: 'run_1', posts: 5_496, channelCount: 3,
  window: { hours: recorded(24), sinceUnix: recorded(1) }, selections: [],
};

const running: RunSummary = {
  id: 'run_2', projectId: 'prj_1', projectName: 'Rock pools', status: 'running', phase: 'crawl', stats: emptyStats(), error: null, digestId: null,
  createdAt: '2026-03-02T10:00:00.000Z', collectionId: 'col_2', selectionId: 'sel_2', analysisId: null, kind: 'walk',
};

const page = (data: ProjectCollections, hasWalkTopic = false, editing = false) =>
  renderToStaticMarkup(
    <ProjectBody brief={brief} data={data} runs={[running]} editing={editing} briefEditor={<p>Brief editor</p>} walkTopic={<p>Walk topic block</p>}
      hasWalkTopic={hasWalkTopic} seeds={<p>Seed channels</p>} settings={<p>Walk settings</p>} />,
  );
const order = (html: string, texts: string[]) => {
  const at = texts.map((t) => html.indexOf(t));
  expect(at.filter((i) => i < 0), `missing among ${texts.join(' | ')}`).toEqual([]);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};

describe('a project with a collection', () => {
  const html = page({ collections: [collection], digestsWithoutSelection: [] });

  it('shows what is running and its collections first, then the brief and the walk settings', () => {
    order(html, ['Running now', '>Collections<', '>Brief<', 'Walk settings']);
  });

  it('folds the brief to its topic statement, with the way to the rest', () => {
    expect(html).toContain('Life in rock pools');
    expect(html).toContain('Show all');
    for (const rest of ['Anemones and their neighbours', 'Drop posts about boats']) expect(html).not.toContain(rest);
  });

  it('never folds away the seed channels, which the next run starts from (#165)', () => {
    expect(html).toContain('Seed channels');
  });

  it('keeps the seed channels beside the open editor of the brief, or a change of them would be lost (#165)', () => {
    order(page({ collections: [collection], digestsWithoutSelection: [] }, false, true), ['Brief editor', 'Seed channels']);
  });

  it('folds away the offer of a walk topic, but never a walk topic it has', () => {
    expect(html).not.toContain('Walk topic block');
    expect(page({ collections: [collection], digestsWithoutSelection: [] }, true)).toContain('Walk topic block');
  });
});

describe('a project without a collection', () => {
  const html = page({ collections: [], digestsWithoutSelection: [] });

  it('keeps the brief and the settings first, the brief whole', () => {
    order(html, ['>Brief<', 'Anemones and their neighbours', 'Walk topic block', 'Seed channels', 'Walk settings', 'Running now', '>Collections<']);
    expect(html).not.toContain('Show all');
  });
});

describe('a count of one', () => {
  it('names one thing as one', () => {
    const html = page({ collections: [{ ...collection, posts: 1, channelCount: 1 }], digestsWithoutSelection: [] });
    expect(html).toContain('1 post · 1 channel reached');
  });
});
