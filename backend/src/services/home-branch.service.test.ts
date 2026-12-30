import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({ userFind: vi.fn(), userUpdate: vi.fn(), instituteFind: vi.fn(), log: vi.fn() }));

vi.mock('@/config/database', () => {
  const tx = { user: { findUnique: m.userFind, update: m.userUpdate }, institute: { findFirst: m.instituteFind } };
  return { prisma: { $transaction: async (run: (client: unknown) => Promise<unknown>) => run(tx) } };
});
vi.mock('@/services/audit.service', () => ({ logInTransaction: m.log }));

import { setHomeBranch } from './home-branch.service';

const OWNER = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const ctx = { actorId: 'owner-1', actorRole: 'SUPER_ADMIN' };
const desk = { id: 'desk-1', role: Role.ADMIN, deletedAt: null, homeInstituteId: null, organizationId: 'org-1' };

beforeEach(() => {
  m.userFind.mockReset().mockResolvedValue(desk);
  m.userUpdate.mockReset().mockResolvedValue({ id: 'desk-1' });
  m.instituteFind.mockReset().mockResolvedValue({ id: 'inst-1' });
  m.log.mockReset().mockResolvedValue(undefined);
});

describe('setHomeBranch', () => {
  it.each([Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses a %s before anything is read', async (role) => {
    await expect(setHomeBranch('desk-1', { instituteId: 'inst-1' }, { userId: 'x', role }, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.userFind).not.toHaveBeenCalled();
    expect(m.userUpdate).not.toHaveBeenCalled();
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('sets the branch of an active %s account and logs old and new', async (role) => {
    m.userFind.mockResolvedValue({ ...desk, role, homeInstituteId: 'inst-0' });
    await expect(setHomeBranch('desk-1', { instituteId: 'inst-1' }, OWNER, ctx)).resolves.toEqual({ id: 'desk-1', homeInstituteId: 'inst-1' });
    expect(m.userUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'desk-1' }, data: { homeInstituteId: 'inst-1' } }));
    expect(m.log).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'HOME_BRANCH_CHANGED', targetType: 'User', targetId: 'desk-1', organizationId: 'org-1',
      metadata: { from: 'inst-0', to: 'inst-1' }, context: ctx,
    }));
  });

  it('looks the branch up among the active branches of the target organization', async () => {
    await setHomeBranch('desk-1', { instituteId: 'inst-1' }, OWNER, ctx);
    expect(m.instituteFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'inst-1', isActive: true, organizationId: 'org-1' } }));
  });

  it('answers 404 for an unknown, inactive or foreign branch and writes nothing', async () => {
    m.instituteFind.mockResolvedValue(null);
    await expect(setHomeBranch('desk-1', { instituteId: 'inst-9' }, OWNER, ctx)).rejects.toMatchObject({ code: 'INSTITUTE_NOT_FOUND', statusCode: 404 });
    expect(m.userUpdate).not.toHaveBeenCalled();
    expect(m.log).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown user', async () => {
    m.userFind.mockResolvedValue(null);
    await expect(setHomeBranch('nobody', { instituteId: 'inst-1' }, OWNER, ctx)).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });
  });

  it.each([
    ['a teacher', { role: Role.TEACHER }],
    ['a marker', { role: Role.MARKER }],
    ['a student', { role: Role.STUDENT }],
    ['a deactivated desk account', { deletedAt: new Date() }],
  ])('refuses to set a branch on %s', async (_who, over) => {
    m.userFind.mockResolvedValue({ ...desk, ...over });
    await expect(setHomeBranch('desk-1', { instituteId: 'inst-1' }, OWNER, ctx)).rejects.toMatchObject({ code: 'HOME_BRANCH_NOT_APPLICABLE', statusCode: 400 });
    expect(m.userUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['a teacher', { role: Role.TEACHER }],
    ['a deactivated account', { deletedAt: new Date() }],
  ])('still clears a leftover branch on %s', async (_who, over) => {
    m.userFind.mockResolvedValue({ ...desk, homeInstituteId: 'inst-0', ...over });
    await expect(setHomeBranch('desk-1', { instituteId: null }, OWNER, ctx)).resolves.toEqual({ id: 'desk-1', homeInstituteId: null });
    expect(m.userUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { homeInstituteId: null } }));
    expect(m.instituteFind).not.toHaveBeenCalled();
  });

  it.each([[null, null], ['inst-1', 'inst-1']])('changes and logs nothing when the value is already %s', async (current, next) => {
    m.userFind.mockResolvedValue({ ...desk, homeInstituteId: current });
    await setHomeBranch('desk-1', { instituteId: next }, OWNER, ctx);
    expect(m.userUpdate).not.toHaveBeenCalled();
    expect(m.log).not.toHaveBeenCalled();
  });
});
