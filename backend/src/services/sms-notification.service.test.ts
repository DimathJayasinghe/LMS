import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), enqueue: vi.fn() }));
vi.mock('@/config/database', () => ({ prisma: { smsLog: { create: m.create, update: m.update } } }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/jobs/notification.queue', () => ({ enqueueSmsJob: m.enqueue }));

import { sendNotice, sendSms } from './sms-notification.service';

beforeEach(() => {
  vi.clearAllMocks();
  m.create.mockResolvedValue({ id: 'log-1' });
  m.update.mockResolvedValue({});
  m.enqueue.mockResolvedValue(undefined);
});

describe('sendSms (template)', () => {
  it('renders the template, logs the attempt as PENDING and enqueues the job', async () => {
    await sendSms({ phoneNumber: '+94771110001', templateKey: 'PAYMENT_CONFIRMED', variables: { courseName: 'Physics', paymentMonth: '2026-12' }, userId: 'u1' });
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ phoneNumber: '+94771110001', status: 'PENDING', userId: 'u1', message: expect.stringContaining('Physics') }) });
    expect(m.enqueue).toHaveBeenCalledWith({ to: '+94771110001', message: expect.stringContaining('Physics'), smsLogId: 'log-1' });
  });

  it('skips a blank number without logging', async () => {
    await sendSms({ phoneNumber: '  ', templateKey: 'PAYMENT_CONFIRMED', variables: {} });
    expect(m.create).not.toHaveBeenCalled();
  });
});

describe('sendNotice (a security notice with its own text)', () => {
  it('logs and enqueues the message as given, to the number as given', async () => {
    await sendNotice({ phoneNumber: '+94771110001', message: 'Your number was changed.', userId: 'u1' });
    expect(m.create).toHaveBeenCalledWith({ data: { phoneNumber: '+94771110001', message: 'Your number was changed.', status: 'PENDING', userId: 'u1' } });
    expect(m.enqueue).toHaveBeenCalledWith({ to: '+94771110001', message: 'Your number was changed.', smsLogId: 'log-1' });
  });

  it('records a failure to enqueue on the log row instead of throwing', async () => {
    m.enqueue.mockRejectedValue(new Error('redis down'));
    await expect(sendNotice({ phoneNumber: '+94771110001', message: 'x' })).resolves.toBeUndefined();
    expect(m.update).toHaveBeenCalledWith({ where: { id: 'log-1' }, data: { status: 'FAILED', errorDetail: 'Failed to enqueue SMS job' } });
  });

  it('skips a blank number without logging', async () => {
    await sendNotice({ phoneNumber: '', message: 'x' });
    expect(m.create).not.toHaveBeenCalled();
  });
});
