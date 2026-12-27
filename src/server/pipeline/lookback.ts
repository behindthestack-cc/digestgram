import { z } from 'zod';

/** The bounds of a project's lookback; a run's own window is held to the same ones. */
export const lookbackHoursSchema = z.number().int().min(1).max(24 * 90);
