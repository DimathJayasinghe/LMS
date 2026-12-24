import type { Prisma } from '@prisma/client';

/** An index number is an `Int` column: only up to nine digits can be one. Screens show it as `#12`, so that is accepted too. */
const INDEX_NUMBER = /^#?(\d{1,9})$/;

export const searchWords = (search: string): string[] => search.split(/\s+/).filter(Boolean);

/**
 * A student by name or index number, for lists a teacher can also reach. Every word has to match, in any order. Contact and
 * identity fields are left out on purpose: matching a field the screen hides would let it be confirmed one try at a time.
 */
export const studentSearchFilter = (search: string): Prisma.UserWhereInput => ({
  AND: searchWords(search).map((word) => {
    const index = INDEX_NUMBER.exec(word)?.[1];
    return { OR: [{ name: { contains: word, mode: 'insensitive' } }, ...(index ? [{ indexNumber: Number(index) }] : [])] };
  }),
});
