// A post as the writer gets it, in full or as a gist. The request is made of these, and the budget
// of the writer is measured with them, so that what is counted is what is sent.

export interface WriterPost {
  key: string;
  channel: string;
  username: string | null;
  date: number;
  views: number;
  importance: number;
  gist: string;
  text: string;
  /** The text is longer than the writer's budget and was cut. */
  cut?: true;
}

/** A further post, which the writer gets as its gist alone. */
export interface WriterGist {
  key: string;
  channel: string;
  date: number;
  importance: number;
  gist: string;
}

const when = (date: number): string => new Date(date * 1000).toISOString().slice(0, 16).replace('T', ' ');

export const fullEntry = (p: WriterPost, id: string | undefined) => ({
  id,
  channel: p.channel,
  when: when(p.date),
  views: p.views,
  importance: p.importance,
  gist: p.gist,
  text: p.text,
  ...(p.cut ? { cut: 'the end of this post is missing' } : {}),
});

export const gistEntry = (p: WriterGist, id: string | undefined) => ({
  id,
  channel: p.channel,
  when: when(p.date),
  importance: p.importance,
  gist: p.gist,
});
