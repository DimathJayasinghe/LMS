import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentStatus, Prisma } from '@prisma/client';

const mockEnv = vi.hoisted(() => ({
  PAYHERE_DRIVER: 'mock',
  NODE_ENV: 'development',
  PORT: 5000,
  JWT_ACCESS_SECRET: 'payhere-service-test-secret-0123456789',
  PAYHERE_MERCHANT_ID: '',
  PAYHERE_MERCHANT_SECRET: '',
  PAYHERE_BASE_URL: 'https://sandbox.payhere.lk',
  PAYHERE_RETURN_URL: '',
  PAYHERE_CANCEL_URL: '',
  PAYHERE_NOTIFY_URL: '',
}));
const db = vi.hoisted(() => ({
  enrollment: { findFirst: vi.fn() },
  payment: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
}));
const dispatch = vi.hoisted(() => vi.fn());
vi.mock('@/config/env', () => ({ env: mockEnv }));
vi.mock('@/config/database', () => ({ prisma: db }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/services/notification.service', () => ({ dispatch }));
vi.mock('@/services/access.service', () => ({ getCurrentPaymentMonth: vi.fn() }));
vi.mock('@/services/clock.service', () => ({ getNow: vi.fn() }));
vi.mock('@/services/outstanding.service', () => ({ countOutstanding: vi.fn() }));
vi.mock('@/services/organization-clock.service', () => ({ organizationClockForUser: vi.fn() }));

import { handlePayhereNotify, initiatePayherePayment } from './payment.service';
import { buildMockNotifyBody, isMockCheckoutHashValid } from '@/utils/payhere-mock';
import { payhereNotifySchema } from '@/schemas/payment.schema';

const PAYMENT_ID = '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
const ENROLLMENT_ID = '7f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a22';
const USER_ID = '8f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a33';

const pending = (status: PaymentStatus = PaymentStatus.PENDING) => ({
  id: PAYMENT_ID,
  amount: new Prisma.Decimal('1500.00'),
  status,
  paymentMonth: '2026-12',
  payhereId: null,
  enrollment: { userId: USER_ID, course: { name: 'A/L Physics' } },
});
const notify = (body: URLSearchParams) => payhereNotifySchema.parse(Object.fromEntries(body));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(mockEnv, {
    PAYHERE_DRIVER: 'mock',
    PAYHERE_MERCHANT_ID: '',
    PAYHERE_MERCHANT_SECRET: '',
    PAYHERE_RETURN_URL: '',
    PAYHERE_CANCEL_URL: '',
    PAYHERE_NOTIFY_URL: '',
  });
  db.payment.findUnique.mockResolvedValue(pending());
  db.payment.update.mockImplementation(async ({ data }: { data: object }) => ({ ...pending(), ...data }));
});

describe('initiating a payment with PAYHERE_DRIVER=mock', () => {
  beforeEach(() => {
    db.enrollment.findFirst.mockResolvedValue({
      id: ENROLLMENT_ID,
      user: { name: 'Demo Student', email: 'student@example.test', phone: '0770000005', address: null, city: null },
      course: { isActive: true, name: 'A/L Physics', year: 2026, monthlyFee: new Prisma.Decimal('1500.00') },
    });
    db.payment.upsert.mockResolvedValue(pending());
  });

  it('needs no PayHere account and points checkout at the local mock page', async () => {
    db.payment.findUnique.mockResolvedValue(null);
    const result = await initiatePayherePayment(USER_ID, { enrollmentId: ENROLLMENT_ID, paymentMonth: '2026-12' });
    expect(result.checkoutUrl).toBe('/api/dev/payhere/pay/checkout');
    expect(result.payload).toMatchObject({ merchant_id: 'LMS_MOCK', order_id: PAYMENT_ID, amount: '1500.00', currency: 'LKR', return_url: '/payments' });
  });

  it('issues a hash the mock checkout accepts, so a tampered amount is caught there', async () => {
    db.payment.findUnique.mockResolvedValue(null);
    const { payload } = await initiatePayherePayment(USER_ID, { enrollmentId: ENROLLMENT_ID, paymentMonth: '2026-12' });
    const fields = { merchant_id: payload.merchant_id, order_id: payload.order_id, amount: payload.amount, currency: payload.currency, hash: payload.hash };
    expect(isMockCheckoutHashValid(fields)).toBe(true);
    expect(isMockCheckoutHashValid({ ...fields, amount: '1.00' })).toBe(false);
  });

  it('takes no money for an archived course', async () => {
    db.enrollment.findFirst.mockResolvedValue({ id: ENROLLMENT_ID, user: { phone: '0770000005' }, course: { isActive: false, monthlyFee: new Prisma.Decimal('1500.00') } });
    await expect(initiatePayherePayment(USER_ID, { enrollmentId: ENROLLMENT_ID, paymentMonth: '2026-12' })).rejects.toMatchObject({ code: 'COURSE_ARCHIVED', statusCode: 409 });
    expect(db.payment.upsert).not.toHaveBeenCalled();
  });

  it('still refuses a payment that is already paid', async () => {
    db.payment.findUnique.mockResolvedValue({ id: PAYMENT_ID, status: PaymentStatus.SUCCESS });
    await expect(initiatePayherePayment(USER_ID, { enrollmentId: ENROLLMENT_ID, paymentMonth: '2026-12' })).rejects.toMatchObject({ code: 'PAYMENT_ALREADY_PAID' });
  });
});

describe('the real notify handler fed by the mock', () => {
  it('accepts a signed success and marks the payment paid', async () => {
    const updated = await handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' })));
    expect(db.payment.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: PAYMENT_ID }, data: expect.objectContaining({ status: PaymentStatus.SUCCESS }) }));
    expect(updated.status).toBe(PaymentStatus.SUCCESS);
  });

  it('refuses a body with a changed signature', async () => {
    const body = buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' });
    body.set('md5sig', 'A'.repeat(32));
    await expect(handlePayhereNotify(notify(body))).rejects.toMatchObject({ code: 'PAYHERE_SIGNATURE_INVALID', statusCode: 400 });
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it('refuses a signed body for the wrong amount', async () => {
    await expect(handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1.00', outcome: 'succeed' })))).rejects.toMatchObject({
      code: 'PAYHERE_AMOUNT_MISMATCH',
    });
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it('refuses a signed body in another currency', async () => {
    await expect(
      handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed', currency: 'USD' }))),
    ).rejects.toMatchObject({ code: 'PAYHERE_AMOUNT_MISMATCH' });
  });

  it('refuses a body for another merchant', async () => {
    const body = buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' });
    body.set('merchant_id', 'SOMEONE_ELSE');
    await expect(handlePayhereNotify(notify(body))).rejects.toMatchObject({ code: 'PAYHERE_MERCHANT_MISMATCH' });
  });

  it('answers 404 for an order that does not exist', async () => {
    db.payment.findUnique.mockResolvedValue(null);
    await expect(handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' })))).rejects.toMatchObject({
      code: 'PAYMENT_NOT_FOUND',
      statusCode: 404,
    });
  });

  it('keeps one payment row when the same success is posted twice', async () => {
    db.payment.findUnique.mockResolvedValue(pending(PaymentStatus.SUCCESS));
    await handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' })));
    await handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' })));
    for (const call of db.payment.update.mock.calls) expect(call[0].where).toEqual({ id: PAYMENT_ID });
    expect(db.payment.upsert).not.toHaveBeenCalled();
  });

  it.each(['fail', 'chargeback'] as const)('does not undo a payment that already succeeded when a %s arrives (current behaviour)', async (outcome) => {
    db.payment.findUnique.mockResolvedValue(pending(PaymentStatus.SUCCESS));
    const result = await handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome })));
    expect(result.status).toBe(PaymentStatus.SUCCESS);
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it('marks a pending payment failed on a failure', async () => {
    const result = await handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'fail' })));
    expect(result.status).toBe(PaymentStatus.FAILED);
  });
});

describe('the real provider path is unchanged', () => {
  it('still needs real credentials when PAYHERE_DRIVER=payhere', async () => {
    mockEnv.PAYHERE_DRIVER = 'payhere';
    await expect(handlePayhereNotify(notify(buildMockNotifyBody({ orderId: PAYMENT_ID, amount: '1500.00', outcome: 'succeed' })))).rejects.toMatchObject({
      code: 'PAYHERE_NOT_CONFIGURED',
    });
  });

  it('uses the configured PayHere host for checkout', async () => {
    Object.assign(mockEnv, {
      PAYHERE_DRIVER: 'payhere',
      PAYHERE_MERCHANT_ID: '1230000',
      PAYHERE_MERCHANT_SECRET: 'sandbox-secret',
      PAYHERE_RETURN_URL: 'https://site.test/return',
      PAYHERE_CANCEL_URL: 'https://site.test/cancel',
      PAYHERE_NOTIFY_URL: 'https://site.test/notify',
    });
    db.enrollment.findFirst.mockResolvedValue({
      id: ENROLLMENT_ID,
      user: { name: 'Demo Student', email: 'student@example.test', phone: '0770000005', address: null, city: null },
      course: { isActive: true, name: 'A/L Physics', year: 2026, monthlyFee: new Prisma.Decimal('1500.00') },
    });
    db.payment.findUnique.mockResolvedValue(null);
    db.payment.upsert.mockResolvedValue(pending());
    const result = await initiatePayherePayment(USER_ID, { enrollmentId: ENROLLMENT_ID, paymentMonth: '2026-12' });
    expect(result.checkoutUrl).toBe('https://sandbox.payhere.lk/pay/checkout');
    expect(result.payload.merchant_id).toBe('1230000');
  });
});
