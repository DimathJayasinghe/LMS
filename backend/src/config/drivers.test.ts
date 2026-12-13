import { describe, it, expect } from 'vitest';
import { findLocalDrivers } from './drivers';

describe('findLocalDrivers', () => {
	it('returns nothing when every driver is the real provider', () => {
		expect(findLocalDrivers({ STORAGE_DRIVER: 'r2', SMS_DRIVER: 'notify', CLOCK_DRIVER: 'system' })).toEqual([]);
	});

	it('lists each local or mock driver by variable and value', () => {
		expect(findLocalDrivers({ STORAGE_DRIVER: 'local', SMS_DRIVER: 'notify', CLOCK_DRIVER: 'system' })).toEqual(['STORAGE_DRIVER=local']);
		expect(findLocalDrivers({ STORAGE_DRIVER: 'local', SMS_DRIVER: 'log', CLOCK_DRIVER: 'system' })).toEqual([
			'STORAGE_DRIVER=local',
			'SMS_DRIVER=log',
		]);
	});

	it('treats a settable clock as a stand-in that production must refuse', () => {
		expect(findLocalDrivers({ STORAGE_DRIVER: 'r2', SMS_DRIVER: 'notify', CLOCK_DRIVER: 'offset' })).toEqual(['CLOCK_DRIVER=offset']);
	});
});
