import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { unscopedPrisma as db } from '@/config/database';
import { env } from '@/config/env';
import { COOKIE_REFRESH_TOKEN } from '@/utils/constants';
import type { Target } from '../content';
import type { Cases } from './types';

export const PASSWORD = 'Passw0rdTest1';
const check = { identityCheck: 'IN_PERSON_CARD' as const };
const confirm = { reason: 'agreed with them', currentPassword: PASSWORD };

/** A refresh token the target's owner really holds. */
const refreshToken = (w: Target) =>
  jwt.sign({ userId: w.owner.id, role: 'SUPER_ADMIN', email: w.owner.email, organizationId: w.organizationId, tokenVersion: 0, jti: w.tag }, env.JWT_REFRESH_SECRET, { expiresIn: '1d' });
const holdRefreshToken = (w: Target) =>
  db.refreshToken.create({ data: { organizationId: w.organizationId, userId: w.owner.id, token: createHash('sha256').update(refreshToken(w)).digest('hex'), expiresAt: new Date(Date.now() + 3_600_000) } });
const asRefreshCookie = (w: Target) => ({ cookie: `${COOKIE_REFRESH_TOKEN}=${refreshToken(w)}` });

/** A second teacher to hand classes to, under an id the body can name before the row exists. */
const secondTeacher = (w: Target) =>
  db.user.create({ data: { id: w.material.id, organizationId: w.organizationId, email: `second-${w.tag}@example.test`, name: `second ${w.tag}`, password: 'x', role: 'TEACHER' } });

export const people: Cases = {
  'GET /api/health': { as: 'public' },
  'GET /api/auth/me': { as: 'owner' },
  'POST /api/auth/register': { as: 'public', body: () => ({ email: `reg-${randomUUID()}@example.test`, password: PASSWORD, name: 'New Person', dateOfBirth: '2000-01-01', phone: '0771234567' }) },
  'POST /api/auth/login': { as: 'public', body: (w) => ({ email: w.owner.email, password: PASSWORD }), b: 401, why: 'another organization account does not exist here' },
  'POST /api/auth/refresh': { as: 'public', given: holdRefreshToken, headers: asRefreshCookie, b: 403, why: 'the account does not exist in organization B' },
  'POST /api/auth/logout': { as: 'public', given: holdRefreshToken, headers: asRefreshCookie },

  'GET /api/users': { as: 'owner' },
  'GET /api/users/academic-staff': { as: 'owner', query: () => ({ role: 'TEACHER' }) },
  'GET /api/users/lookup': { as: 'desk', query: (w) => ({ q: w.tag }) },
  'GET /api/users/resolve-barcode': { as: 'desk', query: (w) => ({ code: w.cardCode }) },
  'GET /api/users/orphaned-classes': { as: 'owner' },
  'GET /api/users/me': { as: 'student' },
  'GET /api/users/:id': { as: 'owner' },
  'GET /api/users/:id/institute-cards': { as: 'desk' },
  'GET /api/users/me/institute-barcodes': { as: 'student' },
  'POST /api/users/students': { as: 'desk', body: () => ({ email: `walkin-${randomUUID()}@example.test`, name: 'Walk In', dateOfBirth: '2008-02-02', guardianMobile: '0715550002', phone: '0715550001' }) },
  'POST /api/users/staff': { as: 'owner', body: () => ({ name: 'New Marker', email: `marker-${randomUUID()}@example.test`, role: 'MARKER', currentPassword: PASSWORD }) },
  'POST /api/users/generate-missing-codes': { as: 'owner' },
  'PATCH /api/users/:id/barcode': { as: 'desk', body: () => ({ barcode: `NEW-${randomUUID().slice(0, 8)}` }) },
  'PATCH /api/users/:id/contact': { as: 'desk', body: () => ({ phone: '0771119991', ...check }) },
  'PATCH /api/users/:id/home-branch': { as: 'owner', params: (w) => ({ id: w.desk.id }), body: (w) => ({ instituteId: w.institute.id }) },
  'PATCH /api/users/:id/role': {
    as: 'owner',
    params: (w) => ({ id: w.desk.id }),
    body: () => ({ role: 'MARKER', ...confirm }),
    extra: [{ given: secondTeacher, body: (w) => ({ role: 'ADMIN', ...confirm, handoverAllTo: w.material.id }) }],
  },
  'PATCH /api/users/:id/status': { as: 'owner', params: (w) => ({ id: w.desk.id }), body: () => ({ isActive: false, ...confirm }) },
  'POST /api/users/:id/handover': {
    as: 'owner',
    params: (w) => ({ id: w.teacher.id }),
    given: async (w) => {
      await secondTeacher(w);
      await db.user.update({ where: { id: w.teacher.id }, data: { deletedAt: new Date() } });
    },
    body: (w) => ({ handoverAllTo: w.material.id }),
    extra: [{ body: (w) => ({ handover: [{ courseId: w.course.id, toTeacherId: w.material.id }] }) }],
  },
  'POST /api/users/:id/reset-password': { as: 'desk', body: () => check },
  'POST /api/users/:id/report-lost': { as: 'desk', body: () => ({ reason: 'LOST_PHONE', ...check }) },
  'POST /api/users/:id/institute-cards/:cardId/retire': { as: 'desk', body: () => ({ reason: 'LOST_CARD', ...check }) },
  'POST /api/users/me/institute-barcodes': {
    as: 'student',
    given: (w) => db.studentBarcode.deleteMany({ where: { userId: w.student.id } }),
    body: (w) => ({ instituteId: w.institute.id, barcode: `MINE-${w.tag}` }),
  },
  'DELETE /api/users/me/institute-barcodes/:barcodeId': { as: 'student' },
  'PATCH /api/users/me/profile': { as: 'student', body: () => ({ city: 'Kandy' }) },
  'PATCH /api/users/me/email': { as: 'student', body: () => ({ currentPassword: PASSWORD, newEmail: `moved-${randomUUID()}@example.test` }) },
  'PATCH /api/users/me/password': { as: 'student', body: () => ({ currentPassword: PASSWORD, newPassword: 'Passw0rdTest2' }) },
  'POST /api/users/me/avatar/upload-url': { as: 'student', noWrite: 'signs an upload only', body: () => ({ fileName: 'me.png', contentType: 'image/png', fileSizeBytes: 8 }) },
  'POST /api/users/me/avatar/confirm': { as: 'student', body: (w) => ({ key: `avatars/${w.student.id}/x.png` }), a: 500, b: 403, why: 'no object store in this test; a key names its owner' },
  'DELETE /api/users/me/avatar': { as: 'student', given: (w) => db.user.update({ where: { id: w.student.id }, data: { profileImage: 'http://x/a.png' } }) },

  'GET /api/notifications/me': { as: 'student' },
  'PATCH /api/notifications/:notificationId/read': { as: 'student' },
  'PATCH /api/notifications/me/read-all': { as: 'student' },
  'GET /api/notification-settings': { as: 'owner' },
  'PATCH /api/notification-settings/:id': {
    as: 'owner',
    // Unique across organizations until M3, so the target holds the only row for this case.
    given: async (w) => {
      await db.notificationSetting.deleteMany({});
      await db.notificationSetting.create({ data: { id: w.material.id, organizationId: w.organizationId, type: 'FEE_DUE', channel: 'SMS', enabled: true } });
    },
    params: (w) => ({ id: w.material.id }),
    body: () => ({ enabled: false }),
  },
  'GET /api/settings': { as: 'owner' },
  'PATCH /api/settings/:key': { as: 'owner', body: () => ({ value: 9 }) },
  'GET /api/audit-logs': { as: 'owner', extra: [{ query: (w) => ({ actorId: w.owner.id }) }, { query: (w) => ({ targetId: w.student.id }) }] },
  'GET /api/stream': { as: 'student' },

  'GET /api/console/attendance-today': { as: 'owner' },
  'GET /api/console/cash': { as: 'owner' },
  'GET /api/console/marking': { as: 'owner' },
  'GET /api/console/owing': { as: 'owner' },
  'GET /api/console/setup': { as: 'owner' },
  'GET /api/console/sms': { as: 'owner' },
};
