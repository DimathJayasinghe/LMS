import { z } from 'zod';

// Bodies of the development-only mock PayHere pages (PAYHERE_DRIVER=mock).
const money = z.string().regex(/^\d{1,9}\.\d{2}$/, 'Amount must look like 1500.00.');
const currency = z.string().regex(/^[A-Z]{3}$/, 'Currency must be a three letter code.');

export const mockCheckoutSchema = z.object({
  merchant_id: z.string().min(1).max(100),
  order_id: z.string().min(1).max(100),
  amount: money,
  currency,
  hash: z.string().min(1).max(100),
  items: z.string().max(300).optional(),
});

export const mockCompleteSchema = z.object({
  order_id: z.string().min(1).max(100),
  amount: money,
  currency,
  token: z.string().max(100),
  outcome: z.enum(['succeed', 'fail', 'chargeback']),
});
