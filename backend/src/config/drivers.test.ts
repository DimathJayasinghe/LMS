import { describe, it, expect } from 'vitest';
import { findLocalDrivers } from './drivers';

const real = { STORAGE_DRIVER: 'r2', SMS_DRIVER: 'notify', CLOCK_DRIVER: 'system', VIDEO_DRIVER: 'bunny', PAYHERE_DRIVER: 'payhere' } as const;

describe('findLocalDrivers', () => {
	it('returns nothing when every driver is the real provider', () => {
		expect(findLocalDrivers(real)).toEqual([]);
	});

	it('lists each local or mock driver by variable and value', () => {
		expect(findLocalDrivers({ ...real, STORAGE_DRIVER: 'local' })).toEqual(['STORAGE_DRIVER=local']);
		expect(findLocalDrivers({ ...real, STORAGE_DRIVER: 'local', SMS_DRIVER: 'log' })).toEqual([
			'STORAGE_DRIVER=local',
			'SMS_DRIVER=log',
		]);
	});

	it('treats a settable clock as a stand-in that production must refuse', () => {
		expect(findLocalDrivers({ ...real, CLOCK_DRIVER: 'offset' })).toEqual(['CLOCK_DRIVER=offset']);
	});

	it('treats the local video service as a stand-in that production must refuse', () => {
		expect(findLocalDrivers({ ...real, VIDEO_DRIVER: 'local' })).toEqual(['VIDEO_DRIVER=local']);
	});

	it('treats the PayHere mock checkout as a stand-in that production must refuse', () => {
		expect(findLocalDrivers({ ...real, PAYHERE_DRIVER: 'mock' })).toEqual(['PAYHERE_DRIVER=mock']);
	});

	it('reports every stand-in at once, in a stable order', () => {
		expect(
			findLocalDrivers({ STORAGE_DRIVER: 'local', SMS_DRIVER: 'log', CLOCK_DRIVER: 'offset', VIDEO_DRIVER: 'local', PAYHERE_DRIVER: 'mock' }),
		).toEqual(['STORAGE_DRIVER=local', 'SMS_DRIVER=log', 'CLOCK_DRIVER=offset', 'VIDEO_DRIVER=local', 'PAYHERE_DRIVER=mock']);
	});
});
