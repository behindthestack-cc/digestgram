// nspell ships no types; this is the part the writer A/B script uses.
declare module 'nspell' {
  interface NSpell {
    correct(word: string): boolean;
  }
  export default function nspell(aff: Uint8Array | string, dic?: Uint8Array | string): NSpell;
}
