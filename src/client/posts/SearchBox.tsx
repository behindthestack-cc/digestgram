// The search field of a list of posts. It searches when the typing pauses.

import React, { useEffect, useState } from 'react';
import { Field, Input } from '../ui';

const PAUSE_MS = 300;

export function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  // Cleared or set from outside.
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const pause = setTimeout(() => onSearch(text), PAUSE_MS);
    return () => clearTimeout(pause);
  }, [text, value, onSearch]);
  return (
    <Field
      label="Search the text"
      hint="Finds words and parts of words, also written another way (capitals, accents, the forms of a letter). Several words must all appear; put a phrase in “quotation marks”."
    >
      <Input type="search" dir="auto" value={text} placeholder="a word or a phrase" onChange={(e) => setText(e.target.value)} />
    </Field>
  );
}
