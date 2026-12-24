// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SettingsForm } from './SettingsForm';
const { patch } = vi.hoisted(() => ({ patch: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { patch }, ApiError: class ApiError extends Error {} }));
describe('settings form', () => {
  it('saves a typed setting', async () => {
    patch.mockResolvedValue({ data: { key: 'fees.graceDays', value: 4 } });
    render(<SettingsForm settings={[{ key: 'fees.graceDays', value: 10, default: 10 }]} />);
    fireEvent.change(screen.getByLabelText('Grace period (days)'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Grace period (days)' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/settings/fees.graceDays', { value: 4 }));
  });
});

it('lets the owner edit multiple step-up actions before saving', () => {
  render(<SettingsForm settings={[{ key: 'identity.stepUp.actions', value: ['ROLE_CHANGE'], default: ['ROLE_CHANGE'] }]} />);
  const field = screen.getByLabelText('Actions that ask for your password again') as HTMLInputElement;
  fireEvent.change(field, { target: { value: 'ROLE_CHANGE, ' } });
  expect(field.value).toBe('ROLE_CHANGE, ');
});

describe('finding a setting', () => {
  const settings = [
    { key: 'fees.graceDays', value: 10, default: 10 },
    { key: 'attendance.teacherMayMark', value: true, default: true },
  ];

  it('filters by words in the name or group, in any order, and says when nothing matches', () => {
    render(<SettingsForm settings={settings} />);
    const search = screen.getByRole('searchbox', { name: 'Search settings' });
    fireEvent.change(search, { target: { value: 'mark teacher' } });
    expect(screen.getByLabelText('Teachers can mark attendance')).toBeInTheDocument();
    expect(screen.getByLabelText('Grace period (days)')).not.toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Fees' })).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByRole('status')).toHaveTextContent('No setting matches');
  });

  it('keeps an unsaved value while the list is filtered', () => {
    render(<SettingsForm settings={settings} />);
    fireEvent.change(screen.getByLabelText('Grace period (days)'), { target: { value: '7' } });
    const search = screen.getByRole('searchbox', { name: 'Search settings' });
    fireEvent.change(search, { target: { value: 'teacher' } });
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByLabelText('Grace period (days)')).toHaveValue(7);
  });

  it('offers Save only once a value has changed', () => {
    render(<SettingsForm settings={settings} />);
    const save = screen.getByRole('button', { name: 'Save Grace period (days)' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Grace period (days)'), { target: { value: '7' } });
    expect(save).toBeEnabled();
  });
});

it('offers the month choices for hand-over, not warn or block, and saves the chosen one', async () => {
  patch.mockResolvedValue({});
  render(<SettingsForm settings={[{ key: 'handover.defaultEffectiveMonth', value: 'NEXT', default: 'NEXT' }]} />);
  const field = screen.getByLabelText('Hand-over takes effect');
  expect(field).toHaveDisplayValue('From next month');
  expect(screen.queryByRole('option', { name: 'Warn' })).not.toBeInTheDocument();
  fireEvent.change(field, { target: { value: 'CURRENT' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Hand-over takes effect' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/settings/handover.defaultEffectiveMonth', { value: 'CURRENT' }));
});
