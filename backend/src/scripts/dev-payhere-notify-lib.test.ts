import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';

const mockEnv = vi.hoisted(() => ({
  PAYHERE_DRIVER: 'mock',
  NODE_ENV: 'development',
  PORT: 5000,
  JWT_ACCESS_SECRET: 'payhere-notify-script-secret-0123456789',
  PAYHERE_MERCHANT_ID: '',
  PAYHERE_MERCHANT_SECRET: '',
  PAYHERE_RETURN_URL: '',
  PAYHERE_CANCEL_URL: '',
  PAYHERE_NOTIFY_URL: '',
}));
const postNotify = vi.hoisted(() => vi.fn());
vi.mock('../config/env', () => ({ env: mockEnv }));
vi.mock('../utils/payhere-mock-notify', () => ({ postNotify }));

import {
  assertNotifyScriptAllowed,
  loadPaymentAmount,
  parseNotifyArgs,
  sendMockNotify,
} from './dev-payhere-notify-lib';

const ORDER = '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';

beforeEach(() => {
  Object.assign(mockEnv, { PAYHERE_DRIVER: 'mock', NODE_ENV: 'development' });
  postNotify.mockResolvedValue({ ok: true, status: 200 });
});
afterEach(() => vi.clearAllMocks());

describe('parseNotifyArgs', () => {
  it('takes an order id and a status code', () => {
    expect(parseNotifyArgs([ORDER, '2'])).toEqual({ orderId: ORDER, statusCode: 2 });
    expect(parseNotifyArgs([ORDER, '-3'])).toEqual({ orderId: ORDER, statusCode: -3 });
  });

  it('knows the three outcomes by name', () => {
    expect(parseNotifyArgs([ORDER, 'succeed']).statusCode).toBe(2);
    expect(parseNotifyArgs([ORDER, 'fail']).statusCode).toBe(-2);
    expect(parseNotifyArgs([ORDER, 'chargeback']).statusCode).toBe(-3);
  });

  it('can override the amount and currency, to test the refusals', () => {
    expect(parseNotifyArgs([ORDER, '2', '--amount', '1.00', '--currency', 'USD'])).toEqual({
      orderId: ORDER,
      statusCode: 2,
      amount: '1.00',
      currency: 'USD',
    });
  });

  it.each([
    ['nothing', []],
    ['no status code', [ORDER]],
    ['a status that is not a number or an outcome', [ORDER, 'maybe']],
    ['a fractional status', [ORDER, '2.5']],
    ['an unknown flag', [ORDER, '2', '--force']],
    ['a flag without a value', [ORDER, '2', '--amount']],
    ['an amount that is not money', [ORDER, '2', '--amount', 'lots']],
    ['an extra argument', [ORDER, '2', 'x']],
  ])('refuses %s', (_label, args) => {
    expect(() => parseNotifyArgs(args)).toThrow();
  });
});

describe('assertNotifyScriptAllowed', () => {
  it('runs only for the mock driver outside production', () => {
    expect(() => assertNotifyScriptAllowed()).not.toThrow();
    mockEnv.PAYHERE_DRIVER = 'payhere';
    expect(() => assertNotifyScriptAllowed()).toThrow(/PAYHERE_DRIVER=mock/);
    Object.assign(mockEnv, { PAYHERE_DRIVER: 'mock', NODE_ENV: 'production' });
    expect(() => assertNotifyScriptAllowed()).toThrow(/production/);
  });
});

describe('loadPaymentAmount', () => {
  const dbWith = (row: { amount: { toFixed: (n: number) => string } } | null) =>
    ({ payment: { findUnique: vi.fn().mockResolvedValue(row) } }) as unknown as PrismaClient;

  it('reads the amount the real handler will compare against', async () => {
    expect(await loadPaymentAmount(dbWith({ amount: { toFixed: () => '1500.00' } }), ORDER)).toBe('1500.00');
  });

  it('says so when there is no such order', async () => {
    await expect(loadPaymentAmount(dbWith(null), ORDER)).rejects.toThrow(/no payment/i);
  });
});

describe('sendMockNotify', () => {
  it('posts a signed body to the API notify route', async () => {
    await sendMockNotify({ orderId: ORDER, statusCode: 2, amount: '1500.00' });
    const [body, url] = postNotify.mock.calls[0] as [URLSearchParams, string];
    expect(url).toBe('http://127.0.0.1:5000/api/payments/payhere/notify');
    expect(body.get('order_id')).toBe(ORDER);
    expect(body.get('status_code')).toBe('2');
    expect(body.get('md5sig')).toMatch(/^[0-9A-F]{32}$/);
  });

  it('can target another origin, for a script run outside the container', async () => {
    await sendMockNotify({ orderId: ORDER, statusCode: 2, amount: '1500.00' }, 'http://127.0.0.1:18080');
    expect((postNotify.mock.calls[0] as [URLSearchParams, string])[1]).toBe('http://127.0.0.1:18080/api/payments/payhere/notify');
  });

  it('reports what the API answered when it refuses', async () => {
    postNotify.mockResolvedValue({ ok: false, status: 400, detail: 'Payment amount mismatch.' });
    await expect(sendMockNotify({ orderId: ORDER, statusCode: 2, amount: '1.00' })).rejects.toThrow(/400.*Payment amount mismatch/);
  });
});
