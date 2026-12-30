import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { env } from '@/config/env';
import { scopeClient } from '@/config/scoped-client';

const pool = new Pool({ connectionString: env.DATABASE_URL });
const adapter = new PrismaPg(pool);

/** Sees every organization. Only for platform tooling such as the tenant integrity check. */
export const unscopedPrisma = new PrismaClient({ adapter });

/** What services use: limited to the organization of the running request, job or script. */
export const prisma = scopeClient(unscopedPrisma);
