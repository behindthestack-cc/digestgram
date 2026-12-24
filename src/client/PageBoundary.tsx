// Pages that are loaded when they are first opened can fail to load: after an update a tab that was
// open still asks for the files of the version before. Without this the whole window would go blank.

import React from 'react';
import { Button, Callout } from './ui';

export class PageBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Callout tone="bad" title="This page couldn’t be loaded">
        <p className="mb-2">Digestgram may have been updated or stopped since this tab was opened.</p>
        <Button size="sm" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </Callout>
    );
  }
}
