import { z } from 'zod';
import { isRealCalendarDay } from '@/utils/org-time';
import { searchParam } from './search.schema';

const calendarDay = z.string().refine(isRealCalendarDay, 'Use a date written as YYYY-MM-DD.').optional();

export const listAuditLogsQuerySchema = z.object({
	page: z.coerce.number().int().positive().default(1),
	limit: z.coerce.number().int().positive().max(100).default(20),
	action: z.string().optional(),
	actorId: z.string().uuid().optional(),
	targetType: z.string().optional(),
	targetId: z.string().uuid().optional(),
	from: calendarDay,
	to: calendarDay,
	/** Who did it, or words of the description. */
	search: searchParam,
});

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
