import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { assertNotifyScriptAllowed, loadPaymentAmount, parseNotifyArgs, sendMockNotify } from './dev-payhere-notify-lib';

/**
 * Posts the notification PayHere would post for one order, signed with the mock merchant, to the real notify route:
 *   npm run dev:payhere-notify -- <order id> succeed            (or 2, fail, -2, chargeback, -3)
 *   npm run dev:payhere-notify -- <order id> succeed --amount 1.00    a wrong amount, to see it refused
 * In the compose stack: `docker compose exec backend node dist/scripts/dev-payhere-notify.js <order id> succeed`.
 * The order id is the payment id. Set API_ORIGIN to post somewhere other than this container's own API.
 */
const run = async (): Promise<void> => {
  assertNotifyScriptAllowed();
  const args = parseNotifyArgs(process.argv.slice(2));
  let amount = args.amount;
  if (amount === undefined) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required to read the amount (or pass --amount).');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const db = new PrismaClient({ adapter: new PrismaPg(pool) });
    try {
      amount = await loadPaymentAmount(db, args.orderId);
    } finally {
      await db.$disconnect();
      await pool.end();
    }
  }
  await sendMockNotify({ orderId: args.orderId, statusCode: args.statusCode, amount, currency: args.currency }, process.env.API_ORIGIN);
  console.log(`Posted status ${args.statusCode} for order ${args.orderId} (amount ${amount}); the API accepted it.`);
};

run().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
