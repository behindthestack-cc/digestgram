// The paragraph of the method note on the scope check (#148).

import { NOTE_HEADING, noteParagraph } from '../../shared/checkWords.js';
import type { LinkedCheck } from '../../shared/linkedCheck.js';
import type { CheckAbout } from '../../shared/wayOut.js';
import type { Block } from './doc.js';

export const checkBlocks = (of: LinkedCheck, about: CheckAbout, onlyCommented = false): Block[] => [{ h: 3, text: NOTE_HEADING[about] }, ...noteParagraph(of, onlyCommented).map((p): Block => ({ p }))];
