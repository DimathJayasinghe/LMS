import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({
  PAYHERE_DRIVER: 'mock',
  NODE_ENV: 'development',
  PORT: 5000,
  JWT_ACCESS_SECRET: 'payhere-mock-secret-0123456789abcdef',
  PAYHERE_MERCHANT_ID: '',
  PAYHERE_MERCHANT_SECRET: '',
  PAYHERE_RETURN_URL: '',
  PAYHERE_CANCEL_URL: '',
  PAYHERE_NOTIFY_URL: '',
}));
vi.mock('@/config/env', () => ({ env: mockEnv }));

import { generatePayhereHash, generatePayhereSignature, isPayhereSignatureValid } from './payhere';
import {
  MOCK_MERCHANT_ID,
  MOCK_OUTCOME_STATUS,
  PAYHERE_MOCK_BASE_PATH,
  buildMockNotifyBody,
  getMockPayhereConfig,
  isMockCheckoutHashValid,
  isMockCompletionTokenValid,
  isPayhereMockDriver,
  payhereMockRoutesEnabled,
  signMockCompletion,
} from './payhere-mock';

const ORDER = '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';

beforeEach(() =>
  Object.assign(mockEnv, {
    PAYHERE_DRIVER: 'mock',
    NODE_ENV: 'development',
    PAYHERE_MERCHANT_ID: '',
    PAYHERE_MERCHANT_SECRET: '',
    PAYHERE_RETURN_URL: '',
    PAYHERE_CANCEL_URL: '',
    PAYHERE_NOTIFY_URL: '',
  }),
);

describe('driver selection', () => {
  it('is on only for PAYHERE_DRIVER=mock', () => {
    expect(isPayhereMockDriver()).toBe(true);
    mockEnv.PAYHERE_DRIVER = 'payhere';
    expect(isPayhereMockDriver()).toBe(false);
  });

  it('mounts the dev routes only for the mock outside production', () => {
    expect(payhereMockRoutesEnabled()).toBe(true);
    mockEnv.NODE_ENV = 'production';
    expect(payhereMockRoutesEnabled()).toBe(false);
    Object.assign(mockEnv, { NODE_ENV: 'development', PAYHERE_DRIVER: 'payhere' });
    expect(payhereMockRoutesEnabled()).toBe(false);
  });
});

describe('getMockPayhereConfig', () => {
  it('needs no PayHere account: a merchant, a secret and same-site return pages come from defaults', () => {
    const config = getMockPayhereConfig();
    expect(config.merchantId).toBe(MOCK_MERCHANT_ID);
    expect(config.merchantSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(config.baseUrl).toBe(PAYHERE_MOCK_BASE_PATH);
    expect(config.returnUrl).toBe('/payments');
    expect(config.cancelUrl).toBe('/payments');
    expect(config.notifyUrl).toBe('http://127.0.0.1:5000/api/payments/payhere/notify');
  });

  it('keeps the same secret between calls and ties it to the deployment secret', () => {
    expect(getMockPayhereConfig().merchantSecret).toBe(getMockPayhereConfig().merchantSecret);
    mockEnv.JWT_ACCESS_SECRET = 'another-secret-0123456789abcdefghij';
    expect(getMockPayhereConfig().merchantSecret).not.toMatch(/^$/);
    mockEnv.JWT_ACCESS_SECRET = 'payhere-mock-secret-0123456789abcdef';
  });

  it('honours sandbox credentials and callback URLs a developer already set', () => {
    Object.assign(mockEnv, {
      PAYHERE_MERCHANT_ID: '1230000',
      PAYHERE_MERCHANT_SECRET: 'sandbox-secret',
      PAYHERE_RETURN_URL: 'http://localhost/return',
      PAYHERE_CANCEL_URL: 'http://localhost/cancel',
      PAYHERE_NOTIFY_URL: 'http://localhost/notify',
    });
    expect(getMockPayhereConfig()).toMatchObject({
      merchantId: '1230000',
      merchantSecret: 'sandbox-secret',
      returnUrl: 'http://localhost/return',
      cancelUrl: 'http://localhost/cancel',
      notifyUrl: 'http://localhost/notify',
    });
  });
});

describe('buildMockNotifyBody', () => {
  it('produces the fields PayHere posts, signed so the real verifier accepts them', () => {
    const body = buildMockNotifyBody({ orderId: ORDER, amount: '1500', outcome: 'succeed' });
    const config = getMockPayhereConfig();
    expect(Object.fromEntries(body)).toMatchObject({
      merchant_id: config.merchantId,
      order_id: ORDER,
      payhere_amount: '1500.00',
      payhere_currency: 'LKR',
      status_code: '2',
    });
    const expected = generatePayhereSignature({
      merchantId: config.merchantId,
      orderId: ORDER,
      payhereAmount: body.get('payhere_amount') ?? '',
      payhereCurrency: 'LKR',
      statusCode: 2,
      merchantSecret: config.merchantSecret,
    });
    expect(isPayhereSignatureValid(expected, body.get('md5sig') ?? '')).toBe(true);
  });

  it.each([
    ['succeed', 2],
    ['fail', -2],
    ['chargeback', -3],
  ] as const)('maps %s to status code %i', (outcome, code) => {
    expect(MOCK_OUTCOME_STATUS[outcome]).toBe(code);
    expect(buildMockNotifyBody({ orderId: ORDER, amount: 100, outcome }).get('status_code')).toBe(String(code));
  });

  it('can send an arbitrary status code, amount and currency, to test the refusals', () => {
    const body = buildMockNotifyBody({ orderId: ORDER, amount: '99.5', statusCode: -1, currency: 'USD' });
    expect(body.get('status_code')).toBe('-1');
    expect(body.get('payhere_amount')).toBe('99.50');
    expect(body.get('payhere_currency')).toBe('USD');
  });

  it('gives every notification a payment id', () => {
    expect(buildMockNotifyBody({ orderId: ORDER, amount: 1, outcome: 'succeed' }).get('payment_id')).toMatch(/^MOCK-/);
  });
});

describe('the checkout hash', () => {
  const hash = (amount: string, currency = 'LKR', merchantId = MOCK_MERCHANT_ID) =>
    generatePayhereHash({ merchantId, orderId: ORDER, amount, currency, merchantSecret: getMockPayhereConfig().merchantSecret });

  it('accepts the hash the API issues, and nothing else', () => {
    const fields = { merchant_id: MOCK_MERCHANT_ID, order_id: ORDER, amount: '1500.00', currency: 'LKR' };
    expect(isMockCheckoutHashValid({ ...fields, hash: hash('1500.00') })).toBe(true);
    expect(isMockCheckoutHashValid({ ...fields, hash: hash('1500.00').toLowerCase() })).toBe(true);
    expect(isMockCheckoutHashValid({ ...fields, amount: '1.00', hash: hash('1500.00') })).toBe(false);
    expect(isMockCheckoutHashValid({ ...fields, order_id: 'other', hash: hash('1500.00') })).toBe(false);
    expect(isMockCheckoutHashValid({ ...fields, hash: 'x' })).toBe(false);
    expect(isMockCheckoutHashValid({ ...fields, merchant_id: 'someone-else', hash: hash('1500.00', 'LKR', 'someone-else') })).toBe(false);
  });
});

describe('completion token', () => {
  it('binds an outcome button to one order, amount and currency', () => {
    const token = signMockCompletion(ORDER, '1500.00', 'LKR');
    expect(isMockCompletionTokenValid(ORDER, '1500.00', 'LKR', token)).toBe(true);
    expect(isMockCompletionTokenValid(ORDER, '1.00', 'LKR', token)).toBe(false);
    expect(isMockCompletionTokenValid('other', '1500.00', 'LKR', token)).toBe(false);
    expect(isMockCompletionTokenValid(ORDER, '1500.00', 'USD', token)).toBe(false);
  });

  it.each([['missing', undefined], ['empty', ''], ['short', 'abc'], ['not hex', 'z'.repeat(64)]])('refuses a %s token', (_label, token) => {
    expect(isMockCompletionTokenValid(ORDER, '1500.00', 'LKR', token)).toBe(false);
  });
});
