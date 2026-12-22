import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';

const mockEnv = vi.hoisted(() => ({
  PAYHERE_DRIVER: 'mock',
  NODE_ENV: 'test',
  PORT: 5000,
  JWT_ACCESS_SECRET: 'dev-payhere-http-secret-0123456789ab',
  PAYHERE_MERCHANT_ID: '',
  PAYHERE_MERCHANT_SECRET: '',
  PAYHERE_RETURN_URL: '',
  PAYHERE_CANCEL_URL: '',
  PAYHERE_NOTIFY_URL: '',
}));
const postNotify = vi.hoisted(() => vi.fn());
vi.mock('@/config/env', () => ({ env: mockEnv }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/config/sentry', () => ({ captureException: vi.fn() }));
vi.mock('@/utils/payhere-mock-notify', () => ({ postNotify }));

import { devPayhereRoutes } from './dev-payhere.routes';
import { errorHandler } from '@/middleware/error.middleware';
import { generatePayhereHash, generatePayhereSignature, isPayhereSignatureValid } from '@/utils/payhere';
import { MOCK_MERCHANT_ID, getMockPayhereConfig, signMockCompletion } from '@/utils/payhere-mock';

const ORDER = '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
let server: Server;
let base: string;

const checkoutFields = (over: Record<string, string> = {}): Record<string, string> => {
  const fields = { merchant_id: MOCK_MERCHANT_ID, order_id: ORDER, amount: '1500.00', currency: 'LKR', items: 'A/L Physics 2026 - 2026-12' };
  const hash = generatePayhereHash({
    merchantId: fields.merchant_id,
    orderId: fields.order_id,
    amount: fields.amount,
    currency: fields.currency,
    merchantSecret: getMockPayhereConfig().merchantSecret,
  });
  return { ...fields, hash, ...over };
};
const form = (path: string, fields: Record<string, string>) =>
  fetch(`${base}/api/dev/payhere${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
const complete = (outcome: string, over: Record<string, string> = {}) =>
  form('/pay/complete', {
    order_id: ORDER,
    amount: '1500.00',
    currency: 'LKR',
    token: signMockCompletion(ORDER, '1500.00', 'LKR'),
    outcome,
    ...over,
  });

beforeAll(async () => {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use('/api/dev/payhere', devPayhereRoutes);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  vi.clearAllMocks();
  postNotify.mockResolvedValue({ ok: true, status: 200 });
});

describe('the mock checkout page', () => {
  it('shows the order and three outcome buttons, with no script', async () => {
    const res = await form('/pay/checkout', checkoutFields());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain(ORDER);
    expect(html).toContain('LKR 1500.00');
    expect(html).toContain('A/L Physics 2026 - 2026-12');
    for (const outcome of ['succeed', 'fail', 'chargeback']) expect(html).toContain(`name="outcome" value="${outcome}"`);
    expect(html).toContain(`name="token" value="${signMockCompletion(ORDER, '1500.00', 'LKR')}"`);
    expect(html).toContain('action="/api/dev/payhere/pay/complete"');
    expect(html).not.toContain('<script');
    expect(html).toContain('name="viewport"');
  });

  it('escapes whatever the payer-controlled fields contain', async () => {
    const res = await form('/pay/checkout', checkoutFields({ items: '<img src=x onerror=alert(1)>' }));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it.each([
    ['a changed amount', { amount: '1.00' }],
    ['a changed order', { order_id: 'another-order' }],
    ['another merchant', { merchant_id: 'SOMEONE_ELSE' }],
    ['a bad hash', { hash: 'ABC' }],
    ['an amount that is not money', { amount: '15e2' }],
    ['no hash', { hash: '' }],
  ])('refuses %s', async (_label, over) => {
    const res = await form('/pay/checkout', checkoutFields(over));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('value="succeed"');
  });
});

describe('completing the mock payment', () => {
  it('posts a signed success to the notify URL and returns the payer to the return page', async () => {
    const res = await complete('succeed');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/payments');

    expect(postNotify).toHaveBeenCalledTimes(1);
    const [body, url] = postNotify.mock.calls[0] as [URLSearchParams, string];
    expect(url).toBe('http://127.0.0.1:5000/api/payments/payhere/notify');
    expect(body.get('order_id')).toBe(ORDER);
    expect(body.get('status_code')).toBe('2');
    expect(body.get('payhere_amount')).toBe('1500.00');
    const config = getMockPayhereConfig();
    const expected = generatePayhereSignature({
      merchantId: config.merchantId,
      orderId: ORDER,
      payhereAmount: '1500.00',
      payhereCurrency: 'LKR',
      statusCode: 2,
      merchantSecret: config.merchantSecret,
    });
    expect(isPayhereSignatureValid(expected, body.get('md5sig') ?? '')).toBe(true);
  });

  it.each([
    ['fail', '-2'],
    ['chargeback', '-3'],
  ])('posts status %s as code %s and sends the payer to the cancel page', async (outcome, code) => {
    mockEnv.PAYHERE_CANCEL_URL = '/payments?cancelled=1';
    try {
      const res = await complete(outcome);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/payments?cancelled=1');
      expect((postNotify.mock.calls[0] as [URLSearchParams])[0].get('status_code')).toBe(code);
    } finally {
      mockEnv.PAYHERE_CANCEL_URL = '';
    }
  });

  it('never redirects anywhere the request names', async () => {
    const res = await complete('succeed', { return_url: 'https://evil.example', cancel_url: 'https://evil.example' });
    expect(res.headers.get('location')).toBe('/payments');
  });

  it.each([
    ['a changed amount', { amount: '1.00' }],
    ['a changed order', { order_id: 'another-order' }],
    ['a changed currency', { currency: 'USD' }],
    ['a missing token', { token: '' }],
    ['a forged token', { token: 'a'.repeat(64) }],
  ])('refuses %s without notifying anyone', async (_label, over) => {
    const res = await complete('succeed', over);
    expect(res.status).toBe(403);
    expect(postNotify).not.toHaveBeenCalled();
  });

  it('refuses an outcome that is not one of the three buttons', async () => {
    expect((await complete('refund')).status).toBe(400);
    expect(postNotify).not.toHaveBeenCalled();
  });

  it('shows the refusal instead of pretending success when the API rejects the notification', async () => {
    postNotify.mockResolvedValue({ ok: false, status: 400 });
    const res = await complete('succeed');
    expect(res.status).toBe(502);
    expect(res.headers.get('location')).toBeNull();
    expect(await res.text()).toContain('400');
  });

  it('shows the failure when the API cannot be reached', async () => {
    postNotify.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const res = await complete('succeed');
    expect(res.status).toBe(502);
    expect(res.headers.get('location')).toBeNull();
  });
});
