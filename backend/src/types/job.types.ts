export interface SmsJobData {
	to: string;
	message: string;
	senderId?: string;
	isUnicode?: boolean;
	smsLogId?: string;
	/** Set when queued. Absent only on jobs queued before the field existed. */
	organizationId?: string;
}
