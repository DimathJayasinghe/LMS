import { createHash, createHmac } from 'node:crypto';
import { unscopedPrisma as db } from '@/config/database';
import { env } from '@/config/env';
import { at, type Target } from '../content';
import { zip } from '../zip';
import type { Cases } from './types';

const md5 = (text: string) => createHash('md5').update(text).digest('hex').toUpperCase();
const nextMonth = (month: string) => {
  const [year, index] = month.split('-').map(Number) as [number, number];
  return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
};
const pending = (w: Target) => db.payment.update({ where: { id: w.payment.id }, data: { status: 'PENDING', method: 'ONLINE', payhereId: null, collectedById: null, collectedAt: null, collectedAtInstituteId: null } });
const notify = (w: Target) => {
  const sent = { merchant_id: env.PAYHERE_MERCHANT_ID, order_id: w.payment.id, payhere_amount: '1000.00', payhere_currency: 'LKR', status_code: '2' };
  const md5sig = md5(`${sent.merchant_id}${sent.order_id}${sent.payhere_amount}${sent.payhere_currency}${sent.status_code}${md5(env.PAYHERE_MERCHANT_SECRET)}`);
  return new URLSearchParams({ ...sent, payment_id: `ph-${w.tag}`, md5sig }).toString();
};
const form = { 'content-type': 'application/x-www-form-urlencoded' };

/** The smallest .xlsx the importer reads: one sheet of inline strings. */
const sheet = (rows: string[][]) => {
  const ns = 'http://schemas.openxmlformats.org';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const cells = rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('');
  const xlsx = zip({
    '[Content_Types].xml': `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="p" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData>${cells}</sheetData></worksheet>`,
  });
  const data = new FormData();
  data.set('file', new Blob([xlsx], { type: `${type}.sheet` }), 'payments.xlsx');
  return data;
};

const zoom = (w: Target) => JSON.stringify({ event: 'meeting.participant_joined', payload: { object: { id: `z-${w.tag}`, participant: { email: w.student.email } } } });
const zoomHeaders = (w: Target) => {
  const sent = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.ZOOM_WEBHOOK_SECRET).update(`v0:${sent}:${zoom(w)}`).digest('hex');
  return { 'content-type': 'application/json', 'x-zm-request-timestamp': sent, 'x-zm-signature': `v0=${signature}` };
};
const live = (w: Target) => db.classSession.update({ where: { id: w.session.id }, data: { date: at(0), zoomMeetingId: `z-${w.tag}` } });

const met = (w: Target) => db.classSession.update({ where: { id: w.pastSession.id }, data: { zoomMeetingId: `past-${w.tag}` } });

const phone = (w: Target) => db.user.update({ where: { id: w.student.id }, data: { phone: '0771234567' } });

export const money: Cases = {
  'GET /api/payments': { as: 'owner', extra: [{ query: (w) => ({ courseId: w.course.id }) }, { query: (w) => ({ userId: w.student.id }) }, { query: (w) => ({ enrollmentId: w.enrollment.id }) }] },
  'GET /api/payments/my': { as: 'student', extra: [{ query: (w) => ({ enrollmentId: w.enrollment.id }) }] },
  'GET /api/payments/:id': { as: 'owner' },
  'GET /api/payments/:id/adjustments': {
    as: 'owner',
    given: (w) =>
      db.paymentAdjustment.create({ data: { organizationId: w.organizationId, paymentId: w.payment.id, createdById: w.owner.id, type: 'REFUND', amount: 1, statusBefore: 'SUCCESS', statusAfter: 'SUCCESS', paymentAmountBefore: 1000, paymentAmountAfter: 999, reason: `refund ${w.tag}` } }),
  },
  'GET /api/payments/summary': { as: 'owner', query: (w) => ({ month: w.month }), blank: 'counts only' },
  'GET /api/payments/reports': { as: 'owner', extra: [{ query: (w) => ({ teacherId: w.teacher.id }) }, { query: (w) => ({ courseId: w.course.id }) }] },
  'GET /api/payments/outstanding': { as: 'owner', given: (w) => db.payment.delete({ where: { id: w.payment.id } }), extra: [{ query: (w) => ({ courseId: w.course.id }) }] },
  'GET /api/payments/outstanding/export': {
    as: 'owner',
    given: (w) => db.payment.delete({ where: { id: w.payment.id } }),
    extra: [{ query: (w) => ({ courseId: w.course.id }) }],
  },
  'POST /api/payments/outstanding/reminders': { as: 'owner', given: (w) => db.payment.delete({ where: { id: w.payment.id } }), body: (w) => ({ month: w.month, courseId: w.course.id }),
    extra: [{ body: (w) => ({ month: w.month, enrollmentIds: [w.enrollment.id] }) }] },
  'GET /api/payments/cash': { as: 'owner', extra: [{ query: (w) => ({ collectorId: w.desk.id }) }, { query: (w) => ({ instituteId: w.institute.id }) }] },
  'GET /api/payments/cash-tally': {
    as: 'owner',
    given: (w) => db.cashTally.update({ where: { id: w.tally.id }, data: { day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date()) } }),
    extra: [{ query: (w) => ({ collectorId: w.desk.id }) }, { query: (w) => ({ instituteId: w.institute.id }) }],
  },
  'POST /api/payments/cash-tally': { as: 'desk', body: (w) => ({ instituteId: w.institute.id, countedAmount: 1000 }) },
  'PATCH /api/payments/cash-tally/:id/reconcile': { as: 'owner', params: (w) => ({ id: w.tally.id }) },
  'GET /api/payments/payhere/status/:id': { as: 'student' },
  'POST /api/payments/payhere/checkout': { as: 'student', given: phone, body: (w) => ({ enrollmentId: w.enrollment.id, paymentMonth: nextMonth(w.month) }) },
  'POST /api/payments/initiate': { as: 'student', given: phone, body: (w) => ({ enrollmentId: w.enrollment.id, paymentMonth: nextMonth(w.month) }) },
  'POST /api/payments/collect-entrance': {
    as: 'desk',
    given: (w) => db.payment.delete({ where: { id: w.payment.id } }),
    body: (w) => ({ enrollmentId: w.enrollment.id, paymentMonth: w.month, collectedAtInstituteId: w.institute.id }),
  },
  'POST /api/payments/bulk-upload': {
    as: 'owner',
    given: (w) => db.payment.delete({ where: { id: w.payment.id } }),
    body: (w) => sheet([['enrollmentId', 'paymentMonth'], [w.enrollment.id, w.month]]),
  },
  'PATCH /api/payments/:id/override': { as: 'owner', given: pending, body: () => ({ status: 'SUCCESS', note: 'checked' }) },
  'POST /api/payments/:id/refunds': { as: 'owner', body: () => ({ amount: 100, reason: 'part refund', externalReference: 'REF-1' }) },
  'POST /api/payments/payhere/notify': { as: 'public', given: pending, body: notify, headers: () => form },
  'POST /api/dev/payhere/pay/checkout': { as: 'public', a: 400, b: 400, why: 'the signed checkout fields are checked first' },
  'POST /api/dev/payhere/pay/complete': { as: 'public', a: 400, b: 400, why: 'the signed checkout fields are checked first' },

  'GET /api/attendance/class/:classId': { as: 'owner' },
  'GET /api/attendance/session/:sessionId': { as: 'owner' },
  'GET /api/attendance/session/:sessionId/reconciliation': { as: 'owner', given: met, a: 503, why: 'no Zoom account offline' },
  'POST /api/attendance/session/:sessionId/reconciliation': { as: 'owner', given: met, a: 503, why: 'no Zoom account offline' },
  'GET /api/attendance/student/:userId': { as: 'owner' },
  'POST /api/attendance/:id/void': { as: 'owner', body: () => ({ reason: 'wrong student' }) },
  'POST /api/attendance/manual': { as: 'desk', body: (w) => ({ userId: w.student.id, classSessionId: w.session.id, instituteId: w.institute.id }), given: (w) => db.classSession.update({ where: { id: w.session.id }, data: { date: at(0) } }) },
  'POST /api/attendance/scan': { as: 'desk', body: (w) => ({ barcode: w.cardCode, instituteId: w.institute.id, classSessionId: w.session.id }), given: (w) => db.classSession.update({ where: { id: w.session.id }, data: { date: at(0) } }) },
  'POST /api/attendance/video': { as: 'student', body: (w) => ({ classSessionId: w.pastSession.id }) },
  'POST /api/attendance/zoom-webhook': { as: 'public', given: live, body: zoom, headers: zoomHeaders },
};
