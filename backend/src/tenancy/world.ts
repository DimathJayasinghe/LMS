import { randomUUID } from 'node:crypto';
import { Role } from '@prisma/client';
import { unscopedPrisma as db } from '@/config/database';
import { getCurrentPaymentMonth } from '@/services/access.service';

/** One organization with a row of each thing a request can name, written straight to the database. */
export const seedOrganization = async (label: string) => {
  const organizationId = randomUUID();
  const tag = organizationId.slice(0, 8);
  const own = { organizationId };
  await db.organization.create({ data: { id: organizationId, name: `${label}-${tag}`, slug: `${label}-${tag}`, code: `${label}${tag}` } });
  const person = (role: Role, name: string) =>
    db.user.create({ data: { ...own, email: `${label}-${name}-${tag}@example.test`, name: `${label} ${name} ${tag}`, password: 'x', role, setupCompleted: true, ...(role === Role.STUDENT ? { barcode: `${label}-USER-${tag}`.toUpperCase() } : {}) } });
  const [owner, desk, teacher, marker, student] = await Promise.all([
    person(Role.SUPER_ADMIN, 'owner'), person(Role.ADMIN, 'desk'), person(Role.TEACHER, 'teacher'), person(Role.MARKER, 'marker'), person(Role.STUDENT, 'student'),
  ]);
  const subject = await db.subject.create({ data: { ...own, name: `${label} subject ${tag}` } });
  await db.subjectTeacher.create({ data: { ...own, subjectId: subject.id, teacherId: teacher.id } });
  const institute = await db.institute.create({ data: { ...own, name: `${label} hall ${tag}`, code: `${label}H${tag}` } });
  const course = await db.course.create({ data: { ...own, name: `${label} class ${tag}`, year: 2026, monthlyFee: 1000, subjectId: subject.id, teacherId: teacher.id } });
  const enrollment = await db.enrollment.create({ data: { ...own, userId: student.id, courseId: course.id, classType: 'PHYSICAL' } });
  const month = getCurrentPaymentMonth(new Date(), 'Asia/Colombo');
  const payment = await db.payment.create({ data: { ...own, enrollmentId: enrollment.id, amount: 1000, paymentMonth: month, status: 'SUCCESS', method: 'ENTRANCE', collectedById: desk.id, collectedAt: new Date(), collectedAtInstituteId: institute.id } });
  const cardCode = `${label}-CARD-${tag}`.toUpperCase();
  const card = await db.studentBarcode.create({ data: { ...own, userId: student.id, instituteId: institute.id, barcode: cardCode } });
  return {
    organizationId, tag, month, owner, desk, teacher, marker, student, subject, institute, course, enrollment, payment, card,
    userCode: student.barcode!, cardCode,
  };
};

export type World = Awaited<ReturnType<typeof seedOrganization>>;

/** A request's identity for calling a service directly. */
export const actorOf = (user: { id: string; role: Role; email: string; organizationId: string | null }) => ({
  userId: user.id, role: user.role, email: user.email, organizationId: user.organizationId ?? undefined,
});
