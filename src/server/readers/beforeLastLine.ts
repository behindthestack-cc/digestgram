// Where an analysis reads comments too, what the models are told of them goes into the fixed text
// before its last line, which says the form of the answer: that stays the last word (#125).

export const withoutLastLine = (text: string): string => text.slice(0, text.lastIndexOf('\n'));

export const beforeLastLine = (text: string, more: string): string => `${withoutLastLine(text)}\n${more}${text.slice(text.lastIndexOf('\n'))}`;
