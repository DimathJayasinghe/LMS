import { unscopedPrisma as db } from '@/config/database';
import { previewMarkerAllocations } from '@/services/marker-allocation.service';
import { runAsOrganization } from '@/utils/tenant-context';
import { EXAM_PDF_KEY_PREFIX } from '@/utils/constants';
import { signLocalVideo, signLocalWebhookBody } from '@/utils/local-video-token';
import { at, type Target } from '../content';
import type { Cases } from './types';
import { actorOf } from '../world';

const PDF = { fileName: 'q.pdf', contentType: 'application/pdf', fileSizeBytes: 9 };
const onEnded = (w: Target) => ({ id: w.ended.id });
/** Makes an exam one that uses a paper revision, which the audience, allocation and hall-mark routes require. */
const scoped = (examId: (w: Target) => string) => (w: Target) => db.exam.update({ where: { id: examId(w) }, data: { paperRevisionId: w.revision.id } });
const upcoming = scoped((w) => w.upcoming.id);
const previews = new WeakMap<Target, Awaited<ReturnType<typeof previewMarkerAllocations>>>();
const later = () => ({ startTime: at(200).toISOString(), endTime: at(202).toISOString() });
const ungraded = (w: Target) => db.submission.update({ where: { id: w.submission.id }, data: { marks: null, gradedAt: null } });
const webhook = (w: Target) => JSON.stringify({ VideoLibraryId: 0, VideoGuid: w.video.bunnyVideoId, Status: 5 });
const allocation = (w: Target) => ({ allocations: [{ markerIds: [w.marker.id], groupIds: [], audienceIds: [], allAudiences: true }] });
const devQuery = (w: Target) => {
  const expires = Math.floor(Date.now() / 1000) + 600;
  return { expires: String(expires), token: signLocalVideo('play', w.video.bunnyVideoId, expires) };
};

export const teaching: Cases = {
  'GET /api/exams': { as: 'owner', extra: [{ query: (w) => ({ courseId: w.course.id }) }] },
  'GET /api/exams/:id': { as: 'owner' },
  'POST /api/exams': {
    as: 'owner',
    body: (w) => ({ title: 'another exam', type: 'WRITTEN', courseId: w.course.id, totalMarks: 10, allowTypedAnswers: true, ...later() }),
    extra: [{ body: (w) => ({ title: 'from a paper', type: 'WRITTEN', courseId: w.course.id, paperRevisionId: w.revision.id, ...later() }) }],
  },
  'PATCH /api/exams/:id': { as: 'owner', body: () => ({ title: 'renamed exam' }) },
  'DELETE /api/exams/:id': { as: 'owner' },
  'POST /api/exams/:id/upload-url': { as: 'owner', body: () => PDF },
  'POST /api/exams/:id/paper/confirm': { as: 'owner', body: (w) => ({ key: `${EXAM_PDF_KEY_PREFIX}/${w.upcoming.id}/x.pdf` }), a: 500, why: 'no object store in this test' },
  'GET /api/exams/:id/markers': { as: 'owner', params: onEnded },
  'GET /api/exams/:id/markers/history': {
    as: 'owner',
    given: async (w) => {
      await upcoming(w);
      await db.markerAllocationRevision.create({ data: { organizationId: w.organizationId, examId: w.upcoming.id, revision: 1, reason: `first ${w.tag}`, digest: w.tag, beforeState: {}, afterState: {}, actorId: w.owner.id } });
    },
  },
  'POST /api/exams/:id/assign-markers': { as: 'owner', body: (w) => ({ markerIds: [w.marker.id] }) },
  'PUT /api/exams/:id/markers': {
    as: 'owner',
    given: async (w) => {
      await upcoming(w);
      previews.set(w, await runAsOrganization(w.organizationId, () => previewMarkerAllocations(w.upcoming.id, allocation(w) as never, actorOf(w.owner))));
    },
    body: (w) => {
      const seen = previews.get(w)!;
      return { ...allocation(w), reason: 'allocate', expectedAudienceRevision: seen.audienceRevision, expectedRosterRevision: seen.rosterRevision, expectedAllocationRevision: seen.allocationRevision, digest: seen.digest };
    },
  },
  'POST /api/exams/:id/markers/preview': {
    as: 'owner',
    given: upcoming,
    body: allocation,
    noWrite: 'a preview',
    extra: [{ body: (w) => ({ allocations: [{ markerIds: [w.marker.id], groupIds: [w.group.id], audienceIds: [w.upcomingAudience.id], allAudiences: false }] }) }],
  },
  'PUT /api/exams/:id/hall-marks': {
    as: 'owner',
    params: onEnded,
    given: async (w) => {
      await scoped((x) => x.ended.id)(w);
      // Hall marks are for a student who has no online submission.
      await db.submission.delete({ where: { id: w.submission.id } });
      const made = await db.examAudience.create({ data: { organizationId: w.organizationId, examId: w.ended.id, label: `hall ${w.tag}`, deliveryMode: 'PHYSICAL', instituteId: w.institute.id } });
      await db.examParticipant.create({ data: { organizationId: w.organizationId, examId: w.ended.id, audienceId: made.id, userId: w.student.id } });
    },
    body: (w) => ({ rows: [{ indexNumber: w.student.indexNumber, marks: 30 }], dryRun: false }),
  },

  'POST /api/exam-papers': { as: 'owner', body: (w) => ({ courseId: w.course.id, title: 'another paper', revision: { type: 'WRITTEN', totalMarks: 10, allowTypedAnswers: true } }) },
  'POST /api/exam-papers/:id/revisions': { as: 'owner', body: () => ({ type: 'WRITTEN', totalMarks: 20, allowTypedAnswers: true }) },
  'GET /api/exam-audiences/:id/configuration': { as: 'owner', given: upcoming },
  'GET /api/exam-audiences/:id/eligible-students': { as: 'owner', given: upcoming },
  'PUT /api/exam-audiences/:id/audiences': {
    as: 'owner',
    given: upcoming,
    body: (w) => ({ audiences: [{ id: w.upcomingAudience.id, label: 'renamed', deliveryMode: 'PHYSICAL', instituteId: w.institute.id }], reason: 'rename', expectedRevision: 0, expectedRosterRevision: 0, participantAssignments: [{ userId: w.student.id, audienceId: w.upcomingAudience.id }] }),
  },
  'PUT /api/exam-audiences/:id/participants': {
    as: 'owner',
    given: upcoming,
    body: (w) => ({ assignments: [{ userId: w.student.id, audienceId: w.upcomingAudience.id }], reason: 'seat', expectedRevision: 0 }),
  },

  'GET /api/marker-groups': { as: 'owner' },
  'GET /api/marker-groups/:id': { as: 'owner' },
  'GET /api/marker-groups/:id/history': {
    as: 'owner',
    given: (w) => db.markerGroupMembershipEvent.create({ data: { organizationId: w.organizationId, groupId: w.group.id, markerId: w.marker.id, actorId: w.owner.id, action: 'ADDED', reason: `joined ${w.tag}` } }),
  },
  'POST /api/marker-groups': {
    as: 'owner',
    body: (w) => ({ scope: 'COURSE', courseId: w.course.id, name: 'another group' }),
    extra: [
      { body: (w) => ({ scope: 'SUBJECT', subjectId: w.subject.id, name: 'subject group' }) },
      { body: (w) => ({ scope: 'INSTITUTE', instituteId: w.institute.id, name: 'branch group' }) },
    ],
  },
  'PATCH /api/marker-groups/:id': { as: 'owner', body: () => ({ name: 'renamed group' }) },
  'PUT /api/marker-groups/:id/members': { as: 'owner', body: (w) => ({ markerIds: [w.marker.id], reason: 'again' }) },

  'GET /api/submissions/mine': { as: 'student', extra: [{ query: (w) => ({ examId: w.ended.id }) }] },
  'GET /api/submissions/exam/:examId': { as: 'owner' },
  'POST /api/submissions': {
    as: 'student',
    given: (w) => db.examParticipant.deleteMany({ where: { examId: w.open.id } }),
    body: (w) => ({ examId: w.open.id, writtenAnswers: { q1: 'answer' } }),
    extra: [
      {
        given: async (w) => {
          await db.exam.update({ where: { id: w.open.id }, data: { paperRevisionId: w.revision.id } });
          await db.examParticipant.deleteMany({ where: { examId: w.open.id } });
          const made = await db.examAudience.create({ data: { id: w.material.id, organizationId: w.organizationId, examId: w.open.id, label: 'open hall', deliveryMode: 'ONLINE' } });
          await db.examParticipant.create({ data: { organizationId: w.organizationId, examId: w.open.id, audienceId: made.id, userId: w.student.id } });
        },
        body: (w) => ({ examId: w.open.id, audienceId: w.material.id, writtenAnswers: { q1: 'answer' } }),
      },
    ],
  },
  'PATCH /api/submissions/:id/complete': {
    as: 'student',
    given: (w) => db.submission.update({ where: { id: w.submission.id }, data: { status: 'UPLOADING', examId: w.open.id } }),
    body: () => ({}),
    a: 400,
    why: 'finishing needs the uploaded file; being asked for it shows the submission was found',
  },
  'PATCH /api/submissions/:id/marks': { as: 'marker', given: ungraded, body: () => ({ marks: 70 }) },
  'PATCH /api/submissions/:id/result-correction': {
    as: 'owner',
    given: async (w) => {
      await db.submission.update({ where: { id: w.submission.id }, data: { marks: 60, gradedById: w.marker.id, gradedAt: new Date() } });
      await db.exam.update({ where: { id: w.ended.id }, data: { isPublished: true } });
    },
    body: () => ({ marks: 72, reason: 'added a mark' }),
  },
  'POST /api/submissions/exam/:examId/publish': {
    as: 'owner',
    given: (w) => db.submission.update({ where: { id: w.submission.id }, data: { marks: 60, gradedById: w.marker.id, gradedAt: new Date() } }),
  },

  'GET /api/videos/:id': { as: 'owner' },
  'GET /api/videos/class/:classId': { as: 'owner' },
  'GET /api/videos/:id/stream': { as: 'owner' },
  'POST /api/videos': { as: 'owner', body: (w) => ({ title: 'linked', classSessionId: w.pastSession.id, bunnyVideoId: `linked-${Math.random()}` }) },
  'POST /api/videos/uploads': { as: 'owner', body: (w) => ({ title: 'upload', classSessionId: w.pastSession.id }) },
  'PATCH /api/videos/:id': { as: 'owner', body: () => ({ title: 'renamed video' }) },
  'DELETE /api/videos/:id': { as: 'owner' },
  'POST /api/videos/bunny-webhook': {
    as: 'public',
    given: (w) => db.videoRecording.update({ where: { id: w.video.id }, data: { status: 'UPLOADING' } }),
    body: webhook,
    headers: (w) => ({ 'content-type': 'application/json', 'x-bunnystream-signature': signLocalWebhookBody(webhook(w)) }),
  },

  // Development-only stand-ins for Bunny: never mounted in production, and they read files, not organization rows.
  'GET /api/dev/video/embed/:id': { as: 'public', query: devQuery, a: 404, why: 'no file was uploaded' },
  'GET /api/dev/video/file/:id': { as: 'public', query: devQuery, a: 404, why: 'no file was uploaded' },
  'POST /api/dev/video-tus': { as: 'public', a: 412, b: 412, why: 'TUS headers are checked before anything is read' },
  'PATCH /api/dev/video-tus/:id': { as: 'public', a: 412, b: 412, why: 'TUS headers are checked before anything is read' },
  'HEAD /api/dev/video-tus/:id': { as: 'public', a: 412, b: 412, why: 'TUS headers are checked before anything is read' },
  'OPTIONS /api/dev/video-tus': { as: 'public', why: 'protocol discovery' },
};
