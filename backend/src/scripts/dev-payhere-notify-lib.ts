import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { MOCK_OUTCOME_STATUS, buildMockNotifyBody, type MockOutcome } from '../utils/payhere-mock';
import { postNotify } from '../utils/payhere-mock-notify';

const USAGE = 'Usage: npm run dev:payhere-notify -- <order id> <2 | -2 | -3 | succeed | fail | chargeback> [--amount 1500.00] [--currency LKR]';

export interface NotifyArgs {
  orderId: string;
  statusCode: number;
  amount?: string;
  currency?: string;
}

export const parseNotifyArgs = (args: string[]): NotifyArgs => {
  const positional: string[] = [];
  const options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const value = args[i + 1];
    if (!['amount', 'currency'].includes(name) || value === undefined || value.startsWith('--')) throw new Error(`Unknown or incomplete option "${arg}". ${USAGE}`);
    options[name] = value;
    i += 1;
  }
  const [orderId, status, ...extra] = positional;
  if (!orderId || !/^[\w-]{1,100}$/.test(orderId) || status === undefined || extra.length > 0) throw new Error(`Give an order id and a status. ${USAGE}`);
  const statusCode = status in MOCK_OUTCOME_STATUS ? MOCK_OUTCOME_STATUS[status as MockOutcome] : /^-?\d+$/.test(status) ? Number(status) : Number.NaN;
  if (!Number.isInteger(statusCode)) throw new Error(`The status must be a whole number or an outcome name. ${USAGE}`);
  if (options.amount !== undefined && !/^\d{1,9}(\.\d{1,2})?$/.test(options.amount)) throw new Error(`The amount must look like 1500.00. ${USAGE}`);
  return { orderId, statusCode, ...(options.amount !== undefined ? { amount: options.amount } : {}), ...(options.currency !== undefined ? { currency: options.currency } : {}) };
};

export const assertNotifyScriptAllowed = (): void => {
  if (env.NODE_ENV === 'production') throw new Error('Refused: this script is for development and never runs in production.');
  if (env.PAYHERE_DRIVER !== 'mock') throw new Error('This script needs PAYHERE_DRIVER=mock; it signs with the mock merchant.');
};

/** The amount on the payment row, which is what the real handler compares the notification with. */
export const loadPaymentAmount = async (db: PrismaClient, orderId: string): Promise<string> => {
  const payment = await db.payment.findUnique({ where: { id: orderId }, select: { amount: true } });
  if (!payment) throw new Error(`No payment with id ${orderId}.`);
  return payment.amount.toFixed(2);
};

/** Posts the signed notification to the real route (`origin` defaults to this container's own API). */
export const sendMockNotify = async (input: Required<Pick<NotifyArgs, 'orderId' | 'statusCode' | 'amount'>> & { currency?: string }, origin = `http://127.0.0.1:${env.PORT}`): Promise<void> => {
  const body = buildMockNotifyBody({ orderId: input.orderId, amount: input.amount, statusCode: input.statusCode, currency: input.currency });
  const result = await postNotify(body, `${origin}/api/payments/payhere/notify`);
  if (!result.ok) throw new Error(`The API refused the notification (HTTP ${result.status}${result.detail ? `: ${result.detail}` : ''}).`);
};
