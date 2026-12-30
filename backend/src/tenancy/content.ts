import { unscopedPrisma as db } from '@/config/database';
import { createLocalVideoId } from '@/utils/local-video-token';
import type { World } from './world';

const HOUR = 3_600_000;
export const at = (hours: number) => new Date(Date.now() + hours * HOUR);

/** A row behind every id a route can name, so a refusal means "not yours" and never "not there". */
export const seedContent = async (w: World) => {
  const own = { organizationId: w.organizationId };
  const module = await db.courseModule.create({ data: { ...own, courseId: w.course.id, title: `module ${w.tag}`, position: 1, status: 'PUBLISHED' } });
  const material = await db.courseMaterial.create({ data: { ...own, moduleId: module.id, title: `material ${w.tag}`, position: 1, objectKey: `materials/${w.tag}.pdf`, fileName: 'notes.pdf', contentType: 'application/pdf', sizeBytes: 9 } });
  const slot = await db.timetableSlot.create({ data: { ...own, courseId: w.course.id, dayOfWeek: 2, startTime: '15:00', durationMinutes: 60, instituteId: w.institute.id } });
  const session = await db.classSession.create({ data: { ...own, courseId: w.course.id, title: `next ${w.tag}`, date: at(48) } });
  const pastSession = await db.classSession.create({ data: { ...own, courseId: w.course.id, title: `past ${w.tag}`, date: at(-30) } });
  const attendance = await db.attendance.create({ data: { ...own, userId: w.student.id, classSessionId: pastSession.id, source: 'MANUAL' } });
  const video = await db.videoRecording.create({ data: { ...own, classSessionId: pastSession.id, title: `video ${w.tag}`, bunnyVideoId: createLocalVideoId(), status: 'READY' } });

  const exam = (title: string, start: number) =>
    db.exam.create({ data: { ...own, courseId: w.course.id, title: `${title} ${w.tag}`, type: 'WRITTEN', totalMarks: 100, allowTypedAnswers: true, startTime: at(start), endTime: at(start + 2) } });
  const [upcoming, open, ended] = await Promise.all([exam('upcoming', 100), exam('open', -1), exam('ended', -30)]);
  const audience = async (examId: string) => {
    const made = await db.examAudience.create({ data: { ...own, examId, label: `hall ${w.tag}`, deliveryMode: 'PHYSICAL', instituteId: w.institute.id } });
    await db.examParticipant.create({ data: { ...own, examId, audienceId: made.id, userId: w.student.id } });
    return made;
  };
  const upcomingAudience = await audience(upcoming.id);
  const submission = await db.submission.create({ data: { ...own, examId: ended.id, userId: w.student.id, status: 'COMPLETED', writtenAnswers: { q1: 'answer' } } });
  const assignment = await db.markerAssignment.create({ data: { ...own, examId: ended.id, markerId: w.marker.id, allAudiences: true } });

  const paper = await db.examPaper.create({ data: { ...own, courseId: w.course.id, title: `paper ${w.tag}`, createdById: w.teacher.id } });
  const revision = await db.examPaperRevision.create({ data: { ...own, paperId: paper.id, version: 1, type: 'WRITTEN', totalMarks: 100, allowTypedAnswers: true } });
  const group = await db.markerGroup.create({ data: { ...own, name: `group ${w.tag}`, scope: 'COURSE', courseId: w.course.id, createdById: w.owner.id } });
  await db.markerGroupMember.create({ data: { ...own, groupId: group.id, markerId: w.marker.id, addedById: w.owner.id } });
  const notification = await db.notification.create({ data: { ...own, userId: w.student.id, type: 'FEE_DUE', title: `notice ${w.tag}`, message: 'due' } });
  const tally = await db.cashTally.create({ data: { ...own, collectorId: w.desk.id, instituteId: w.institute.id, day: '2026-01-05', countedAmount: 1, systemAmount: 0, variance: 1, paymentCount: 0 } });

  return { module, material, slot, session, pastSession, attendance, video, upcoming, open, ended, upcomingAudience, submission, assignment, paper, revision, group, notification, tally };
};

export type Target = World & Awaited<ReturnType<typeof seedContent>>;
