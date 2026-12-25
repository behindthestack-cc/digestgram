import React from 'react';

/** Letters written from right to left: a name with one keeps to a direction of its own. */
const RIGHT_TO_LEFT = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;

/** The names of a post's origins, where one is written from right to left each keeping to its own direction (#162). */
export const OriginNames = ({ names }: { names: string[] }) =>
  names.some((name) => RIGHT_TO_LEFT.test(name)) ? (
    <>
      {names.map((name, i) => (
        <React.Fragment key={i}>
          {i > 0 ? ', ' : null}
          <bdi>{name}</bdi>
        </React.Fragment>
      ))}
    </>
  ) : (
    <bdi>{names.join(', ')}</bdi>
  );
