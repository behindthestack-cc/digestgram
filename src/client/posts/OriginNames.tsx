import React from 'react';

/** The names of a post's origins, each keeping to its own direction (#162). */
export const OriginNames = ({ names }: { names: string[] }) => (
  <>
    {names.map((name, i) => (
      <React.Fragment key={i}>
        {i > 0 ? ', ' : null}
        <bdi>{name}</bdi>
      </React.Fragment>
    ))}
  </>
);
