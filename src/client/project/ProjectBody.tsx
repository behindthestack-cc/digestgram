// What a project's page shows below its title, in the order that matters: what the user has comes
// first once there is something.

import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button, Card, CardHeader, SectionTitle, Spinner } from '../ui';
import { BriefView } from '../BriefView';
import { ProjectCollectionsView, shownCollections } from '../collections/ProjectCollections';
import type { ProjectCollections } from '../../shared/collections';
import type { ProjectBrief, RunSummary } from '../../shared/types';

export function ProjectBody({
  brief,
  data,
  runs,
  editing,
  briefEditor,
  walkTopic,
  hasWalkTopic = false,
  seeds,
  settings,
  onEdit,
  onRefresh,
  onMerge,
}: {
  brief: ProjectBrief;
  /** Null while it loads. */
  data: ProjectCollections | null;
  runs: RunSummary[];
  editing: boolean;
  briefEditor: React.ReactNode;
  /** The walk topic's own block; folded away with the brief while there is none. */
  walkTopic?: React.ReactNode;
  hasWalkTopic?: boolean;
  seeds: React.ReactNode;
  settings: React.ReactNode;
  onEdit?: () => void;
  onRefresh?: () => void;
  onMerge?: () => void;
}) {
  const has = data !== null && shownCollections(data).length > 0;
  const [all, setAll] = useState(false);
  const folded = has && !all;
  const collections = data ? <ProjectCollectionsView runs={runs} data={data} onRefresh={onRefresh} onMerge={onMerge} /> : <Spinner />;
  const cards = (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader
          title="Brief"
          subtitle="What the classifier and the writer are held to."
          action={
            editing ? null : (
              <Button size="sm" variant="ghost" onClick={onEdit} icon={<Pencil className="h-3.5 w-3.5" />}>
                Edit brief
              </Button>
            )
          }
        />
        {editing ? (
          <div className="p-5">{briefEditor}</div>
        ) : (
          <div className="space-y-4 p-5">
            {folded ? (
              <div>
                <SectionTitle>Topic statement</SectionTitle>
                <p className="text-[13.5px] text-ink/90" dir="auto">
                  {brief.topicStatement || '—'}
                </p>
              </div>
            ) : (
              <>
                <BriefView brief={brief} />
                {walkTopic}
                {seeds}
              </>
            )}
            {folded && hasWalkTopic ? walkTopic : null}
            {/* What the next run starts from, and where it is changed (#165): never folded away. */}
            {folded ? seeds : null}
            {has ? (
              <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="cursor-pointer text-[13px] font-medium text-accent">
                {all ? 'Show less' : 'Show all'}
              </button>
            ) : null}
          </div>
        )}
      </Card>
      {settings}
    </div>
  );
  // Keyed, so that an open editor keeps its text when the first collection moves it down.
  const blocks = [
    <React.Fragment key="cards">{cards}</React.Fragment>,
    <React.Fragment key="collections">{collections}</React.Fragment>,
  ];
  return <>{has ? blocks.reverse() : blocks}</>;
}
