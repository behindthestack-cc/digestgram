// The numbers a text names, each in one form (#164): digits of every script read alike, and neither
// a sign between thousands nor the kind of decimal sign makes another number.

const DIGIT = /\p{Nd}/u;

/** Digits stand in runs from 0 to 9 in every script, so a digit's place in its run is its value. */
function digit(c: string): string {
  let before = 0;
  for (let at = c.codePointAt(0)! - 1; DIGIT.test(String.fromCodePoint(at)); at--) before++;
  return String(before % 10);
}

const APART = ' \u00a0\u2009\u202f\'’';
const SIGNS = ',.٫٬،/';
/** With a space or an apostrophe only before three digits: “2024 300” is two numbers, “12 300” is one. */
const NUMBER = new RegExp(`(?<!\\d)\\d{1,3}(?:[${APART}]\\d{3}(?!\\d))+(?:[${SIGNS}]\\d+)?(?![\\d])|\\d+(?:[${SIGNS}]\\d+)*`, 'gu');

const whole = (digits: string) => digits.replace(/^0+(?=\d)/, '');
const withDecimals = (before: string, after: string) => {
  const decimals = after.replace(/0+$/, '');
  return whole(before) + (decimals ? `.${decimals}` : '');
};

/** “1,234.5” is one number, “12.05.2024” is three. */
function oneForm(found: string): string[] {
  const parts = found.split(/\D/u);
  const signs = found.match(/\D/gu) ?? [];
  const [first, ...rest] = parts as [string, ...string[]];
  if (rest.length === 0) return [whole(first)];
  const last = rest.at(-1)!;
  const thousands = (groups: string[], between: string[]) =>
    groups.length > 0 && /^[1-9]\d{0,2}$/.test(first) && groups.every((g) => g.length === 3) && between.every((s) => s === between[0] && s !== '٫' && s !== '/');
  if (thousands(rest, signs)) return [first + rest.join('')];
  if (rest.length === 1) return [withDecimals(first, last)];
  if (thousands(rest.slice(0, -1), signs.slice(0, -1)) && signs.at(-1) !== signs[0]) return [withDecimals(first + rest.slice(0, -1).join(''), last)];
  return parts.map(whole);
}

export function numbersOf(text: string): Set<string> {
  // Most texts have none.
  if (!DIGIT.test(text)) return new Set();
  const read = text.replace(/[^\P{Nd}0-9]/gu, digit);
  return new Set((read.match(NUMBER) ?? []).flatMap(oneForm));
}
