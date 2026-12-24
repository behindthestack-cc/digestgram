import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field, Input } from '../src/client/ui.js';

describe('a field with an explanation', () => {
  it('names its input and not the “i” beside the name, for the keyboard and a screen reader', () => {
    const page = renderToStaticMarkup(
      <Field label="Posts per channel" info="How many posts are read.">
        <Input type="number" />
      </Field>,
    );
    // A label names the first control inside it that can be labelled; the “i” must not be one.
    const label = page.slice(page.indexOf('<label'), page.indexOf('</label>'));
    expect(label.match(/<(button|input|select|textarea)\b/g)).toEqual(['<input']);
    expect(label).toContain('aria-label="About Posts per channel"');
  });
});
