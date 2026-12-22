import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { env } from '@/config/env';
import { PAYHERE_CURRENCY } from '@/utils/constants';
import { formatPayhereAmount, generatePayhereHash, generatePayhereSignature, isPayhereSignatureValid } from '@/utils/payhere';

/**
 * The local stand-in for PayHere's checkout (`PAYHERE_DRIVER=mock`, development only, refused in production).
 * It never replaces the real notify handler: it only produces the input that handler expects, signed the way PayHere
 * signs it, so the real signature, amount and idempotency checks run on a laptop.
 */
export const PAYHERE_MOCK_BASE_PATH = '/api/dev/payhere';
export const MOCK_MERCHANT_ID = 'LMS_MOCK';

export type MockOutcome = 'succeed' | 'fail' | 'chargeback';
/** PayHere status codes: 2 success, -2 failed, -3 charged back. */
export const MOCK_OUTCOME_STATUS: Record<MockOutcome, number> = { succeed: 2, fail: -2, chargeback: -3 };

export const isPayhereMockDriver = (): boolean => env.PAYHERE_DRIVER === 'mock';

/** The dev routes exist only for the mock and never in production (a second guard behind the boot check in env.ts). */
export const payhereMockRoutesEnabled = (): boolean => isPayhereMockDriver() && env.NODE_ENV !== 'production';

const derive = (label: string, message = ''): string => createHmac('sha256', env.JWT_ACCESS_SECRET).update(`${label}:${message}`).digest('hex');

/**
 * Credentials the mock signs and verifies with. A developer's own sandbox values win when set, so a `.env` that
 * already holds them keeps working; otherwise the merchant is `LMS_MOCK` and the secret is derived from the deployment secret.
 * Return and cancel pages are paths on the same site, so the mock needs no account, tunnel or public host.
 */
export const getMockPayhereConfig = () => ({
  merchantId: env.PAYHERE_MERCHANT_ID || MOCK_MERCHANT_ID,
  merchantSecret: env.PAYHERE_MERCHANT_SECRET || derive('payhere-mock-merchant-secret'),
  baseUrl: PAYHERE_MOCK_BASE_PATH,
  returnUrl: env.PAYHERE_RETURN_URL || '/payments',
  cancelUrl: env.PAYHERE_CANCEL_URL || '/payments',
  notifyUrl: env.PAYHERE_NOTIFY_URL || `http://127.0.0.1:${env.PORT}/api/payments/payhere/notify`,
});

interface MockNotifyInput {
  orderId: string;
  amount: string | number;
  currency?: string;
  /** Either a named outcome or a raw status code (to test refusals). */
  outcome?: MockOutcome;
  statusCode?: number;
}

/** The form-encoded body PayHere posts to the notify URL, with a valid `md5sig`. */
export const buildMockNotifyBody = (input: MockNotifyInput): URLSearchParams => {
  const config = getMockPayhereConfig();
  const statusCode = input.statusCode ?? MOCK_OUTCOME_STATUS[input.outcome ?? 'succeed'];
  const payhereAmount = formatPayhereAmount(input.amount);
  const currency = input.currency ?? PAYHERE_CURRENCY;
  const md5sig = generatePayhereSignature({
    merchantId: config.merchantId,
    orderId: input.orderId,
    payhereAmount,
    payhereCurrency: currency,
    statusCode,
    merchantSecret: config.merchantSecret,
  });
  return new URLSearchParams({
    merchant_id: config.merchantId,
    order_id: input.orderId,
    payment_id: `MOCK-${randomUUID().slice(0, 8)}`,
    payhere_amount: payhereAmount,
    payhere_currency: currency,
    status_code: String(statusCode),
    md5sig,
    status_message: statusCode === MOCK_OUTCOME_STATUS.succeed ? 'Successfully received the payment' : 'Mock outcome',
    method: 'VISA',
  });
};

/** Checks the `hash` the API put in the checkout payload, the way PayHere does before it shows a payment page. */
export const isMockCheckoutHashValid = (fields: { merchant_id: string; order_id: string; amount: string; currency: string; hash: string }): boolean => {
  const config = getMockPayhereConfig();
  if (fields.merchant_id !== config.merchantId) return false;
  const expected = generatePayhereHash({
    merchantId: config.merchantId,
    orderId: fields.order_id,
    amount: fields.amount,
    currency: fields.currency,
    merchantSecret: config.merchantSecret,
  });
  return isPayhereSignatureValid(expected, fields.hash);
};

/** Ties an outcome button to the order, amount and currency the checkout page verified. */
export const signMockCompletion = (orderId: string, amount: string, currency: string): string =>
  derive('payhere-mock-complete', `${orderId}:${amount}:${currency}`);

export const isMockCompletionTokenValid = (orderId: string, amount: string, currency: string, token: string | undefined): boolean => {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(signMockCompletion(orderId, amount, currency)), Buffer.from(token));
};
