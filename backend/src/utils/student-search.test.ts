import { describe, expect, it } from 'vitest';
import { searchWords, studentSearchFilter } from './student-search';

const name = (word: string) => ({ name: { contains: word, mode: 'insensitive' } });

describe('studentSearchFilter', () => {
  it('requires every word, in any order', () => {
    expect(studentSearchFilter('  silva   nimali ')).toEqual({ AND: [{ OR: [name('silva')] }, { OR: [name('nimali')] }] });
  });

  it('also matches an index number, typed with or without the #', () => {
    expect(studentSearchFilter('12')).toEqual({ AND: [{ OR: [name('12'), { indexNumber: 12 }] }] });
    expect(studentSearchFilter('#12')).toEqual({ AND: [{ OR: [name('#12'), { indexNumber: 12 }] }] });
  });

  it('leaves a number too long for the column as text only, so it cannot fail the query', () => {
    expect(studentSearchFilter('0771110002')).toEqual({ AND: [{ OR: [name('0771110002')] }] });
  });

  it('never looks at contact or identity fields, which a teacher must not be able to confirm', () => {
    expect(JSON.stringify(studentSearchFilter('a@b.lk 0771110002 LMS-1'))).not.toMatch(/email|phone|nic|barcode|guardian|address/);
  });
});

describe('searchWords', () => {
  it('splits on any run of spaces and drops empties', () => {
    expect(searchWords(' a  b ')).toEqual(['a', 'b']);
  });
});
