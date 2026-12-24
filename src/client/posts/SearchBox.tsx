// The search field of a list of posts. It searches when the typing pauses.

import React, { useEffect, useRef, useState } from 'react';
import { Field, Input } from '../ui';

const PAUSE_MS = 300;

export function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  // What this field searched for last. When it comes back as `value`, more may have been typed since.
  const sent = useRef(value);
  useEffect(() => {
    if (value === sent.current) return;
    // Cleared or set from outside.
    sent.current = value;
    setText(value);
  }, [value]);
  useEffect(() => {
    if (text === value) return;
    const pause = setTimeout(() => {
      sent.current = text;
      onSearch(text);
    }, PAUSE_MS);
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
