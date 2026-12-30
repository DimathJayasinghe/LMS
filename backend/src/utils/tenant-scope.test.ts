import { describe, expect, it } from 'vitest';
import { scopeArgs } from './tenant-scope';

const scope = (operation: string, args: unknown, model = 'Subject') => scopeArgs(model, operation, args, 'org-a') as Record<string, never>;
const code = (c: string) => expect.objectContaining({ code: c }) as Error;

describe('scopeArgs — reads and changes are filtered', () => {
  it.each(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy', 'updateMany', 'deleteMany'])('%s', (operation) => {
    expect(scope(operation, { where: { name: 'x' } }).where).toEqual({ name: 'x', organizationId: 'org-a' });
    expect(scope(operation, undefined).where).toEqual({ organizationId: 'org-a' });
  });

  it.each(['findUnique', 'findUniqueOrThrow', 'update', 'delete'])('%s keeps the unique key and adds the organization', (operation) => {
    expect(scope(operation, { where: { id: 's1' } }).where).toEqual({ id: 's1', organizationId: 'org-a' });
  });

  it('keeps the other arguments and does not change the caller object', () => {
    const args = { where: { name: 'x' }, take: 5 };
    expect(scope('findMany', args)).toEqual({ where: { name: 'x', organizationId: 'org-a' }, take: 5 });
    expect(args).toEqual({ where: { name: 'x' }, take: 5 });
  });
});

describe('scopeArgs — new rows are stamped', () => {
  it('create', () => {
    expect(scope('create', { data: { name: 'x' } }).data).toEqual({ name: 'x', organizationId: 'org-a' });
  });

  it.each(['createMany', 'createManyAndReturn'])('%s stamps every row', (operation) => {
    expect(scope(operation, { data: [{ name: 'x' }, { name: 'y' }] }).data).toEqual([{ name: 'x', organizationId: 'org-a' }, { name: 'y', organizationId: 'org-a' }]);
    expect(scope(operation, { data: { name: 'x' } }).data).toEqual({ name: 'x', organizationId: 'org-a' });
  });

  it('upsert is filtered and stamped', () => {
    expect(scope('upsert', { where: { id: 's1' }, create: { name: 'x' }, update: {} })).toEqual({ where: { id: 's1', organizationId: 'org-a' }, create: { name: 'x', organizationId: 'org-a' }, update: {} });
  });
});

describe('scopeArgs — refusals', () => {
  it.each([
    ['findMany', { where: { organizationId: 'org-b' } }],
    ['create', { data: { name: 'x', organizationId: 'org-b' } }],
    ['createMany', { data: [{ name: 'x' }, { name: 'y', organizationId: 'org-b' }] }],
    ['update', { where: { id: 's1' }, data: { organizationId: 'org-b' } }],
    ['updateMany', { data: { organizationId: null } }],
    ['upsert', { where: { id: 's1' }, create: { name: 'x' }, update: { organizationId: 'org-b' } }],
  ])('%s naming another organization', (operation, args) => {
    expect(() => scope(operation, args)).toThrow(code('TENANT_MISMATCH'));
  });

  it('accepts the current organization named explicitly', () => {
    expect(scope('findMany', { where: { organizationId: 'org-a' } }).where).toEqual({ organizationId: 'org-a' });
  });

  it.each([
    ['create', { data: { name: 'x', courses: { create: { name: 'c' } } } }],
    ['create', { data: { name: 'x', organization: { connect: { id: 'org-a' } } } }],
    ['update', { where: { id: 's1' }, data: { courses: { connect: { id: 'c1' } } } }],
    ['upsert', { where: { id: 's1' }, create: { name: 'x', courses: { create: [] } }, update: {} }],
  ])('%s writing through a relation', (operation, args) => {
    expect(() => scope(operation, args)).toThrow(code('TENANT_NESTED_WRITE'));
  });

  it('does not take a JSON column for a relation', () => {
    expect(() => scope('create', { data: { action: 'x', metadata: { create: 1 } } }, )).not.toThrow();
    expect(() => scopeArgs('AuditLog', 'create', { data: { metadata: { connect: 1 } } }, 'org-a')).not.toThrow();
  });

  it('an operation nobody listed', () => {
    expect(() => scope('findRaw', {})).toThrow(code('TENANT_UNSUPPORTED_OPERATION'));
  });

  it('leaves the organization table alone', () => {
    const args = { where: { id: 'org-b' } };
    expect(scopeArgs('Organization', 'findUnique', args, 'org-a')).toBe(args);
  });
});
