import bcrypt from 'bcryptjs';
import { unscopedPrisma as db } from '@/config/database';
import { PASSWORD } from './cases/people';
import type { Case } from './cases/types';
import { seedContent, type Target } from './content';
import { tokenFor, type Sent } from './harness';
import { seedOrganization } from './world';

let hash: Promise<string> | undefined;

/** Only the organizations of the running test exist, so a leaked row cannot hide on a later page of older rows. */
export const clear = () => db.$executeRawUnsafe(`
  DO $$ DECLARE t text; BEGIN
    -- Replica role skips the foreign keys and the triggers that keep history rows from being deleted.
    SET LOCAL session_replication_role = replica;
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('Organization', '_prisma_migrations') LOOP
      EXECUTE format('DELETE FROM %I', t);
    END LOOP;
  END $$`);

/** A whole organization of its own, whose users can sign in with the fixture password. */
export const seed = async (label: string): Promise<Target> => {
  const world = await seedOrganization(label);
  await db.user.updateMany({ where: { organizationId: world.organizationId }, data: { password: await (hash ??= bcrypt.hash(PASSWORD, 4)) } });
  return { ...world, ...(await seedContent(world)) };
};

/** The id behind each `:name`, by the area the route is in. */
const ids = (w: Target): Array<[string, Record<string, string>]> => [
  ['/api/classes', { classId: w.course.id, moduleId: w.module.id, materialId: w.material.id, sessionId: w.session.id, kind: 'banner' }],
  ['/api/enrollments', { id: w.enrollment.id, courseId: w.course.id }],
  ['/api/exam-papers', { id: w.paper.id }],
  ['/api/exam-audiences', { id: w.upcoming.id }],
  ['/api/exams', { id: w.upcoming.id }],
  ['/api/marker-groups', { id: w.group.id }],
  ['/api/submissions', { id: w.submission.id, examId: w.ended.id }],
  ['/api/subjects', { id: w.subject.id }],
  ['/api/institutes', { id: w.institute.id }],
  ['/api/timetable', { id: w.slot.id }],
  ['/api/users', { id: w.student.id, barcodeId: w.card.id, cardId: w.card.id }],
  ['/api/videos', { id: w.video.id, classId: w.course.id }],
  ['/api/attendance', { classId: w.course.id, sessionId: w.pastSession.id, userId: w.student.id, id: w.attendance.id }],
  ['/api/payments', { id: w.payment.id }],
  ['/api/notifications', { notificationId: w.notification.id }],
  ['/api/settings', { key: 'fees.graceDays' }],
  ['/api/dev', { id: w.video.bunnyVideoId }],
];

/** The case's request with `target`'s ids, signed in as `caller`'s user and run for `caller`'s organization. */
export const request = (route: string, c: Case, target: Target, caller: Target): Sent => {
  const [method, pattern] = route.split(' ') as [string, string];
  const known = { ...ids(target).find(([prefix]) => pattern.startsWith(prefix))?.[1], ...c.params?.(target) };
  const path = pattern.replace(/:(\w+)/g, (_, name: string) => {
    if (!known[name]) throw new Error(`No id for :${name} in ${route}`);
    return known[name];
  });
  const query = c.query ? `?${new URLSearchParams(c.query(target))}` : '';
  const body = c.body?.(target);
  return {
    method,
    url: path + query,
    organizationId: caller.organizationId,
    token: c.as === 'public' ? undefined : tokenFor(caller[c.as]),
    body,
    headers: c.headers?.(target, body),
  };
};
