import type { Request, Response } from 'express';
import { asyncHandler } from '@/utils/async-handler';
import { AppError } from '@/utils/app-error';
import { mockCheckoutSchema, mockCompleteSchema } from '@/schemas/dev-payhere.schema';
import { postNotify } from '@/utils/payhere-mock-notify';
import {
  MOCK_OUTCOME_STATUS,
  PAYHERE_MOCK_BASE_PATH,
  buildMockNotifyBody,
  getMockPayhereConfig,
  isMockCheckoutHashValid,
  isMockCompletionTokenValid,
  signMockCompletion,
} from '@/utils/payhere-mock';

// Development-only pages for PAYHERE_DRIVER=mock. They are mounted only for that driver outside production.

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const BUTTONS: Array<{ outcome: keyof typeof MOCK_OUTCOME_STATUS; label: string }> = [
  { outcome: 'succeed', label: 'Succeed' },
  { outcome: 'fail', label: 'Fail' },
  { outcome: 'chargeback', label: 'Chargeback' },
];

/** What PayHere's hosted checkout does with the posted payload: verify it, show the order, take a decision. No script, so the default CSP holds. */
export const checkoutPage = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const fields = mockCheckoutSchema.parse(req.body);
  if (!isMockCheckoutHashValid(fields)) {
    throw new AppError('INVALID_CHECKOUT_HASH', 400, 'The checkout hash does not match this order, amount and merchant.');
  }
  const token = signMockCompletion(fields.order_id, fields.amount, fields.currency);
  const buttons = BUTTONS.map(({ outcome, label }) => `<button type="submit" name="outcome" value="${outcome}">${label}</button>`).join('');
  res.set('Cache-Control', 'no-store').type('html').send(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mock PayHere checkout</title>' +
      '<style>body{font:16px system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem}dt{color:#555}dd{margin:0 0 .75rem}button{margin-right:.5rem;padding:.5rem 1rem}</style></head><body>' +
      '<h1>Mock PayHere checkout</h1><p>Development only. No card is charged. Pick the result PayHere would report.</p>' +
      `<dl><dt>Order</dt><dd>${escapeHtml(fields.order_id)}</dd><dt>Items</dt><dd>${escapeHtml(fields.items ?? '')}</dd>` +
      `<dt>Amount</dt><dd>${escapeHtml(fields.currency)} ${escapeHtml(fields.amount)}</dd></dl>` +
      `<form method="post" action="${PAYHERE_MOCK_BASE_PATH}/pay/complete">` +
      `<input type="hidden" name="order_id" value="${escapeHtml(fields.order_id)}"><input type="hidden" name="amount" value="${escapeHtml(fields.amount)}">` +
      `<input type="hidden" name="currency" value="${escapeHtml(fields.currency)}"><input type="hidden" name="token" value="${token}">${buttons}</form></body></html>`,
  );
});

/**
 * Sends the notification PayHere would send (signed, form-encoded, to the notify URL), so the REAL handler decides what
 * the payment becomes, then returns the payer to the return page (success) or the cancel page (anything else).
 * The redirect target comes from configuration, never from the request.
 */
export const completePayment = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const input = mockCompleteSchema.parse(req.body);
  if (!isMockCompletionTokenValid(input.order_id, input.amount, input.currency, input.token)) {
    throw new AppError('INVALID_COMPLETION_TOKEN', 403, 'This result button does not belong to a verified checkout.');
  }
  const config = getMockPayhereConfig();
  const body = buildMockNotifyBody({ orderId: input.order_id, amount: input.amount, currency: input.currency, outcome: input.outcome });
  try {
    const result = await postNotify(body, config.notifyUrl);
    if (!result.ok) throw new AppError('MOCK_NOTIFY_REFUSED', 502, `The API refused the mock notification (HTTP ${result.status}${result.detail ? `: ${result.detail}` : ''}).`);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('MOCK_NOTIFY_UNREACHABLE', 502, `The API could not be reached at ${config.notifyUrl}.`);
  }
  res.redirect(303, input.outcome === 'succeed' ? config.returnUrl : config.cancelUrl);
});
