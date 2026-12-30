import { unscopedPrisma as db } from '@/config/database';
import { at } from '../content';
import type { Cases } from './types';

const PNG = { kind: 'BANNER', fileName: 'b.png', contentType: 'image/png', fileSizeBytes: 100 };
const PDF = { fileName: 'a.pdf', contentType: 'application/pdf', fileSizeBytes: 9 };
const day = (hours: number) => at(hours).toISOString().slice(0, 10);
const NO_STORE = 'the test has no object store to confirm the upload against';

export const catalogue: Cases = {
  'GET /api/subjects': { as: 'owner' },
  'GET /api/subjects/mine': { as: 'teacher' },
  'GET /api/subjects/:id': { as: 'owner' },
  'GET /api/subjects/:id/teachers': { as: 'owner' },
  'POST /api/subjects': { as: 'owner', body: () => ({ name: `new ${Math.random()}` }) },
  'PATCH /api/subjects/:id': { as: 'owner', body: () => ({ description: 'changed' }) },
  'PUT /api/subjects/:id/teachers': { as: 'owner', body: (w) => ({ teacherIds: [w.teacher.id] }) },
  'GET /api/institutes': { as: 'owner' },
  'GET /api/institutes/:id': { as: 'owner' },
  'POST /api/institutes': { as: 'owner', body: () => ({ name: `new ${Math.random()}`, code: `N${Math.floor(Math.random() * 1e8)}` }) },
  'PATCH /api/institutes/:id': { as: 'owner', body: () => ({ city: 'Kandy' }) },

  'GET /api/classes/public': { as: 'public' },
  'GET /api/classes': { as: 'owner' },
  'GET /api/classes/:classId': { as: 'owner' },
  'GET /api/classes/:classId/roster': { as: 'owner' },
  'POST /api/classes': { as: 'owner', body: (w) => ({ name: 'another class', year: 2026, monthlyFee: 500, subjectId: w.subject.id, teacherId: w.teacher.id }) },
  'PATCH /api/classes/:classId': { as: 'owner', body: (w) => ({ description: 'changed', subjectId: w.subject.id, teacherId: w.teacher.id }) },
  'POST /api/classes/:classId/assets/upload-url': { as: 'owner', body: () => PNG, noWrite: 'signs an upload only' },
  'POST /api/classes/:classId/assets/confirm': { as: 'owner', body: (w) => ({ kind: 'BANNER', key: `courses/${w.course.id}/banner/x.png` }), a: 500, why: NO_STORE },
  'PATCH /api/classes/:classId/assets/:kind/alt': {
    as: 'owner',
    body: () => ({ altText: 'new' }),
    given: (w) => db.course.update({ where: { id: w.course.id }, data: { bannerUrl: 'http://x/b.png', bannerKey: 'b.png' } }),
  },
  'DELETE /api/classes/:classId/assets/:kind': {
    as: 'owner',
    given: (w) => db.course.update({ where: { id: w.course.id }, data: { bannerUrl: 'http://x/b.png', bannerKey: 'b.png' } }),
  },

  'GET /api/classes/:classId/modules': { as: 'owner' },
  'POST /api/classes/:classId/modules': { as: 'owner', body: () => ({ title: 'another module' }) },
  'PATCH /api/classes/:classId/modules/:moduleId': { as: 'owner', body: () => ({ title: 'renamed' }) },
  'DELETE /api/classes/:classId/modules/:moduleId': { as: 'owner' },
  'POST /api/classes/:classId/modules/:moduleId/materials/upload-url': { as: 'owner', body: () => PDF, noWrite: 'signs an upload only' },
  'POST /api/classes/:classId/modules/:moduleId/materials/confirm': {
    as: 'owner',
    body: (w) => ({ key: `course-materials/${w.course.id}/${w.module.id}/x.pdf`, title: 'notes', fileName: 'a.pdf' }),
    a: 500,
    why: NO_STORE,
  },
  'GET /api/classes/:classId/modules/:moduleId/materials/:materialId/download': { as: 'owner' },
  'PATCH /api/classes/:classId/modules/:moduleId/materials/:materialId': { as: 'owner', body: () => ({ title: 'renamed' }) },
  'DELETE /api/classes/:classId/modules/:moduleId/materials/:materialId': { as: 'owner' },

  'GET /api/classes/:classId/sessions': { as: 'owner' },
  'GET /api/classes/:classId/sessions/:sessionId': { as: 'owner' },
  'POST /api/classes/:classId/sessions': { as: 'owner', body: () => ({ title: 'extra lesson', date: at(72).toISOString() }) },
  'PATCH /api/classes/:classId/sessions/:sessionId': { as: 'owner', body: () => ({ title: 'renamed lesson' }) },
  'DELETE /api/classes/:classId/sessions/:sessionId': { as: 'owner' },
  'POST /api/classes/:classId/sessions/:sessionId/cancel': { as: 'owner', body: () => ({ reason: 'holiday' }) },
  'POST /api/classes/:classId/sessions/:sessionId/restore': {
    as: 'owner',
    body: () => ({ reason: 'on again' }),
    given: (w) => db.classSession.update({ where: { id: w.session.id }, data: { cancelledAt: new Date(), cancelReason: 'holiday', cancelledById: w.owner.id } }),
  },
  'POST /api/classes/:classId/sessions/:sessionId/live/schedule': { as: 'owner', a: 503, why: 'no Zoom account offline' },
  'POST /api/classes/:classId/sessions/:sessionId/live/token': {
    as: 'owner',
    given: (w) => db.classSession.update({ where: { id: w.session.id }, data: { date: at(0), zoomMeetingId: `z-${w.tag}`, zoomPassword: 'x' } }),
    a: 503,
    why: 'no Zoom account offline',
  },

  'GET /api/timetable/public/upcoming': { as: 'public' },
  'GET /api/timetable/sessions': { as: 'owner', query: () => ({ from: day(-48), to: day(72) }) },
  'GET /api/timetable/slots': { as: 'owner', extra: [{ query: (w) => ({ courseId: w.course.id }) }, { query: (w) => ({ instituteId: w.institute.id }) }] },
  'GET /api/timetable/slots/:id': { as: 'owner' },
  'POST /api/timetable/slots': { as: 'owner', body: (w) => ({ courseId: w.course.id, instituteId: w.institute.id, dayOfWeek: 3, startTime: '10:00' }) },
  'PATCH /api/timetable/slots/:id': { as: 'owner', body: (w) => ({ startTime: '16:00', instituteId: w.institute.id }) },
  'DELETE /api/timetable/slots/:id': { as: 'owner' },
  'POST /api/timetable/generate/preview': { as: 'owner', noWrite: 'a preview', body: () => ({ from: at(0).toISOString(), to: at(24 * 14).toISOString() }) },
  'POST /api/timetable/generate': { as: 'owner', body: () => ({ from: at(0).toISOString(), to: at(24 * 14).toISOString() }) },

  'GET /api/enrollments': { as: 'owner', extra: [{ query: (w) => ({ userId: w.student.id }) }, { query: (w) => ({ courseId: w.course.id }) }] },
  'GET /api/enrollments/my': { as: 'student', extra: [{ query: (w) => ({ courseId: w.course.id }) }] },
  'GET /api/enrollments/learning': { as: 'student' },
  'GET /api/enrollments/:id': { as: 'owner' },
  'POST /api/enrollments': {
    as: 'desk',
    given: async (w) => {
      await db.payment.deleteMany({ where: { enrollmentId: w.enrollment.id } });
      await db.enrollment.delete({ where: { id: w.enrollment.id } });
    },
    body: (w) => ({ courseId: w.course.id, userId: w.student.id, classType: 'ONLINE' }),
  },
  'POST /api/enrollments/learning/:courseId/seen': { as: 'student' },
  'DELETE /api/enrollments/:id': { as: 'owner' },
};
