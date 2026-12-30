import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentStatus, Prisma } from '@prisma/client';

const mockEnv = vi.hoisted(() => ({
  PAYHERE_DRIVER: 'mock', NODE_ENV: 'development', PORT: 5000, JWT_ACCESS_SECRET: 'payment-fields-secret-0123456789abcdef',
  PAYHERE_MERCHANT_ID: '', PAYHERE_MERCHANT_SECRET: '', PAYHERE_RETURN_URL: '', PAYHERE_CANCEL_URL: '', PAYHERE_NOTIFY_URL: '',
}));
const db = vi.hoisted(() => ({
  enrollment: { findFirst: vi.fn() },
  payment: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
}));
vi.mock('@/config/env', () => ({ env: mockEnv }));
vi.mock('@/config/database', () => ({ prisma: db }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/services/notification.service', () => ({ dispatch: vi.fn() }));
vi.mock('@/services/access.service', () => ({ getCurrentPaymentMonth: vi.fn() }));
vi.mock('@/services/clock.service', () => ({ getNow: vi.fn() }));
vi.mock('@/services/outstanding.service', () => ({ countOutstanding: vi.fn() }));
vi.mock('@/services/organization-clock.service', () => ({ organizationClockForUser: vi.fn() }));

import { initiatePayherePayment } from './payment.service';

const payment = { id: 'p1', amount: new Prisma.Decimal('1500.00'), status: PaymentStatus.PENDING, paymentMonth: '2026-12' };

beforeEach(() => {
  vi.clearAllMocks();
  db.enrollment.findFirst.mockResolvedValue({
    id: 'e1',
    user: { name: 'Demo Student', email: 'student@example.test', phone: '0770000005', address: '12 Main St', city: 'Colombo' },
    course: { isActive: true, name: 'A/L Physics', year: 2026, monthlyFee: new Prisma.Decimal('1500.00') },
  });
  db.payment.findUnique.mockResolvedValue(null);
  db.payment.upsert.mockResolvedValue(payment);
});

describe('the payment record the API returns (to the front desk, the owner and the payer)', () => {
  it('names the student by id, name and index number only: no email, phone, address or city', async () => {
    await initiatePayherePayment('u1', { enrollmentId: 'e1', paymentMonth: '2026-12' });
    const select = (db.payment.upsert.mock.calls[0]?.[0] as { select: { enrollment: { select: { user: { select: Record<string, boolean> } } } } }).select;
    expect(Object.keys(select.enrollment.select.user.select).sort()).toEqual(['id', 'indexNumber', 'name']);
  });

  it("still sends the payer's own contact details to the checkout, which PayHere requires", async () => {
    const result = await initiatePayherePayment('u1', { enrollmentId: 'e1', paymentMonth: '2026-12' });
    expect(result.payload).toMatchObject({ email: 'student@example.test', phone: '0770000005', address: '12 Main St', city: 'Colombo', first_name: 'Demo' });
  });

  it('lets a student registered with only a guardian\'s mobile pay, sending the guardian number to the checkout', async () => {
    db.enrollment.findFirst.mockResolvedValue({
      id: 'e1',
      user: { name: 'Demo Student', email: 'student@example.test', phone: null, guardianMobile: '+94719876543', address: null, city: null },
      course: { isActive: true, name: 'A/L Physics', year: 2026, monthlyFee: new Prisma.Decimal('1500.00') },
    });
    const result = await initiatePayherePayment('u1', { enrollmentId: 'e1', paymentMonth: '2026-12' });
    expect(result.payload).toMatchObject({ phone: '+94719876543' });
  });

  it('still refuses when nobody has a mobile at all', async () => {
    db.enrollment.findFirst.mockResolvedValue({
      id: 'e1',
      user: { name: 'Demo Student', email: 'student@example.test', phone: null, guardianMobile: null, address: null, city: null },
      course: { isActive: true, name: 'A/L Physics', year: 2026, monthlyFee: new Prisma.Decimal('1500.00') },
    });
    await expect(initiatePayherePayment('u1', { enrollmentId: 'e1', paymentMonth: '2026-12' })).rejects.toMatchObject({ code: 'PHONE_REQUIRED' });
  });
});
