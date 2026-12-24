import { z } from 'zod';

/** The `?search=` of a list. The search box on the screens stops at the same length. */
export const searchParam = z.string().trim().min(1).max(100).optional();
