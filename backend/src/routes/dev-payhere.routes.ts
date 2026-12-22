import { Router } from 'express';
import * as DevPayhereController from '@/controllers/dev-payhere.controller';
import { validateBody } from '@/middleware/validate.middleware';
import { mockCheckoutSchema, mockCompleteSchema } from '@/schemas/dev-payhere.schema';

/**
 * Development-only routes behind PAYHERE_DRIVER=mock: a stand-in for PayHere's hosted checkout page. index.ts mounts
 * this only when the mock driver is on and NODE_ENV is not production. The pages need no session: like PayHere's own,
 * they trust the signed payload, and the result buttons trust a token only the checkout page can issue.
 */
export const devPayhereRoutes = Router();

devPayhereRoutes.post('/pay/checkout', validateBody(mockCheckoutSchema), DevPayhereController.checkoutPage);
devPayhereRoutes.post('/pay/complete', validateBody(mockCompleteSchema), DevPayhereController.completePayment);
