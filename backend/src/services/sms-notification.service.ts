// SMS notification service — template-based SMS orchestration.
// Renders templates from constants.ts, enqueues via BullMQ, and creates SmsLog rows.
// Adding a new event requires only: (1) add a template to NOTIFICATION_TEMPLATES,
// (2) add the matching NotificationType to schema.prisma, (3) call NotificationService.dispatch().
// Called by NotificationService.dispatch() — not directly by feature services, so the
// SmsLog-persisting + settings-gating behavior lives in exactly one place.

import { prisma } from '@/config/database';
import { logger } from '@/config/logger';
import { enqueueSmsJob } from '@/jobs/notification.queue';
import { NOTIFICATION_TEMPLATES } from '@/utils/constants';
import type { NotificationTemplateKey } from '@/utils/constants';

/**
 * Render a template by replacing `{placeholder}` tokens with values.
 * Example: renderTemplate('RESULTS_PUBLISHED', { examTitle: 'Math Final' })
 */
export const renderTemplate = (
	templateKey: NotificationTemplateKey,
	variables: Record<string, string>,
): string => {
	let message: string = NOTIFICATION_TEMPLATES[templateKey].sms;

	for (const [key, value] of Object.entries(variables)) {
		message = message.replace(new RegExp(`\\{${key}\\}`, 'g'), value);
	}

	return message;
};

interface SendSmsInput {
	phoneNumber: string;
	templateKey: NotificationTemplateKey;
	variables: Record<string, string>;
	userId?: string;
}

/**
 * Send a single SMS to a recipient.
 * 1. Renders template
 * 2. Creates SmsLog row with PENDING status
 * 3. Enqueues the BullMQ job (worker updates status on completion)
 *
 * Fire-and-forget — callers should not await this.
 */
export const sendSms = async (input: SendSmsInput): Promise<void> => {
	const { phoneNumber, templateKey, variables, userId } = input;

	if (!phoneNumber?.trim()) {
		logger.warn({ templateKey, userId }, 'SMS skipped — no phone number');
		return;
	}

	await deliver(phoneNumber, renderTemplate(templateKey, variables), userId);
};

interface SendNoticeInput {
	phoneNumber: string;
	message: string;
	userId?: string;
}

/**
 * A one-off notice with its own text (for example "your number was changed"), not tied to a notification type or an owner
 * toggle. Same log row and queue as `sendSms`; the caller decides whether to send it.
 */
export const sendNotice = async (input: SendNoticeInput): Promise<void> => {
	if (!input.phoneNumber?.trim()) {
		logger.warn({ userId: input.userId }, 'SMS notice skipped — no phone number');
		return;
	}
	await deliver(input.phoneNumber, input.message, input.userId);
};

const deliver = async (phoneNumber: string, message: string, userId?: string): Promise<void> => {
	// Persist the SmsLog row before enqueuing so we track every attempt
	const smsLog = await prisma.smsLog.create({
		data: {
			phoneNumber,
			message,
			status: 'PENDING',
			userId: userId ?? null,
		},
	});

	try {
		await enqueueSmsJob({
			to: phoneNumber,
			message,
			smsLogId: smsLog.id,
		});
	} catch (err) {
		// Mark the log as FAILED if we can't even enqueue
		await prisma.smsLog
			.update({
				where: { id: smsLog.id },
				data: { status: 'FAILED', errorDetail: 'Failed to enqueue SMS job' },
			})
			.catch(() => {
				/* non-blocking */
			});

		logger.error({ err, smsLogId: smsLog.id }, 'Failed to enqueue SMS job');
	}
};

/**
 * Send SMS to multiple recipients for the same event.
 * Each recipient gets their own SmsLog row and BullMQ job.
 */
export const sendBulkSms = async (
	recipients: Array<{ phoneNumber: string; userId?: string }>,
	templateKey: NotificationTemplateKey,
	variables: Record<string, string>,
): Promise<void> => {
	for (const recipient of recipients) {
		// Fire-and-forget per recipient — errors logged but don't stop batch
		sendSms({
			phoneNumber: recipient.phoneNumber,
			templateKey,
			variables,
			userId: recipient.userId,
		}).catch((err: unknown) => {
			logger.error(
				{ err, phoneNumber: recipient.phoneNumber, templateKey },
				'Bulk SMS send failed for recipient',
			);
		});
	}
};
