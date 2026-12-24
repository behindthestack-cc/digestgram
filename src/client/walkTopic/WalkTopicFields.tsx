// The walk topic of a project, closed under a line that says when it helps.

import React from 'react';
import { TextList } from '../BriefFields';
import { Input } from '../ui';
import type { WalkTopic } from '../../shared/walkTopic';

export const NO_WALK_TOPIC: WalkTopic = { topicStatement: '', coverage: [] };

export function WalkTopicFields({ value, onChange, children }: { value: WalkTopic; onChange: (value: WalkTopic) => void; children?: React.ReactNode }) {
  const statement = value.topicStatement.trim();
  return (
    <details className="rounded-md border border-rule px-4 py-3">
      <summary className="cursor-pointer text-[13px] font-medium break-words text-ink">
        {statement ? (
          <>
            Walk topic: <span dir="auto">{statement}</span>
          </>
        ) : (
          'Walk a broader topic than you keep posts by: helps when your subject is a small part of what the channels post about'
        )}
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-[12.5px] leading-relaxed text-muted">
          The walk topic decides which channels the walk goes to. Your criteria (topic, coverage and filter rules) decide which posts are
          kept. Leave this empty to use the criteria for both.
        </p>
        <p className="text-[12.5px] leading-relaxed text-muted">
          With a walk topic of its own, the walk asks Jev without your filter rules, and Jev is asked a second time after the walk.
        </p>
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Walk topic</span>
          <Input
            aria-label="Walk topic"
            dir="auto"
            maxLength={4000}
            placeholder="One sentence, broader than your topic"
            value={value.topicStatement}
            onChange={(e) => onChange({ ...value, topicStatement: e.target.value })}
          />
        </label>
        <TextList title="Walk coverage (optional)" noun="subject" items={value.coverage} reorder onChange={(coverage) => onChange({ ...value, coverage })} />
        {!statement && value.coverage.some((c) => c.trim()) ? (
          <p className="text-[12.5px] text-warn">Say what the walk topic is, or remove the subjects.</p>
        ) : null}
        {children}
      </div>
    </details>
  );
}
