import { describe, expect, it } from 'vitest';
import { scanBarcodeSchema } from './attendance.schema';

const scanWithoutSession = {
	barcode: 'INST-001',
	instituteId: '22222222-2222-4222-8222-222222222222',
};

const validScan = {
	barcode: 'INST-001',
	classSessionId: '11111111-1111-4111-8111-111111111111',
	instituteId: '22222222-2222-4222-8222-222222222222',
};

describe('scanBarcodeSchema', () => {
	it('defaults older clients to BARCODE when source is omitted', () => {
		expect(scanBarcodeSchema.parse(validScan).source).toBe('BARCODE');
	});

	it('accepts QR as the camera scan source', () => {
		expect(scanBarcodeSchema.parse({ ...validScan, source: 'QR' }).source).toBe('QR');
	});

	it('requires institute context', () => {
		const withoutInstitute: Partial<typeof validScan> = { ...validScan };
		delete withoutInstitute.instituteId;
		expect(scanBarcodeSchema.safeParse(withoutInstitute).success).toBe(false);
	});

	it('treats a missing classSessionId as auto mode', () => {
		expect(scanBarcodeSchema.parse(scanWithoutSession).classSessionId).toBeUndefined();
	});

	it('accepts an owner override reason with a chosen session, trimmed', () => {
		expect(scanBarcodeSchema.parse({ ...validScan, overrideReason: '  Power cut delayed the door  ' }).overrideReason).toBe('Power cut delayed the door');
	});

	it.each([
		['a reason without a chosen session', { ...scanWithoutSession, overrideReason: 'Power cut' }],
		['a reason that is blank', { ...validScan, overrideReason: '   ' }],
		['a reason that is too short', { ...validScan, overrideReason: 'ok' }],
		['a reason that is too long', { ...validScan, overrideReason: 'x'.repeat(301) }],
		['a session that is not a UUID', { ...validScan, classSessionId: 'not-a-uuid' }],
	])('rejects %s', (_label, body) => {
		expect(scanBarcodeSchema.safeParse(body).success).toBe(false);
	});

	it('rejects sources that are not physical scan modes', () => {
		expect(scanBarcodeSchema.safeParse({ ...validScan, source: 'MANUAL' }).success).toBe(false);
	});
});
