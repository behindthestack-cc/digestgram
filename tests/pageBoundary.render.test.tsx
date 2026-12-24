import React, { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PageBoundary } from '../src/client/PageBoundary.js';

/** An open tab asks for the page files of the version before, once the app was updated (#116). */
it('a page that can’t be loaded says so and offers to reload, instead of a blank window', () => {
  const boundary = new PageBoundary({ children: <p>The page</p> });
  expect(renderToStaticMarkup(boundary.render() as ReactElement)).toBe('<p>The page</p>');
  boundary.state = PageBoundary.getDerivedStateFromError();
  const page = renderToStaticMarkup(boundary.render() as ReactElement);
  expect(page).toContain('This page couldn’t be loaded');
  expect(page).toContain('Reload');
});
