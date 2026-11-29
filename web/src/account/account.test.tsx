import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { AlertsMenu } from '../components/AlertsMenu';
import { describeAlerts, describePlace, friendly } from './account';
import { unsubscribe } from './unsubscribe';

type Row = Record<string, unknown>;

/** A small in-memory stand-in for the parts of supabase-js the app uses. */
function fakeClient({ signedIn = false, failVerify = false } = {}) {
  let session: unknown = signedIn ? { user: { email: 'ahmed@example.test' } } : null;
  const listeners: ((e: string, s: unknown) => void)[] = [];
  const rows: Row[] = [];
  const emit = () => listeners.forEach((l) => l('change', session));
  const calls: { op: string; arg?: unknown }[] = [];
  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session } })),
      onAuthStateChange: vi.fn((cb: (e: string, s: unknown) => void) => {
        listeners.push(cb);
        return { data: { subscription: { unsubscribe: () => {} } } };
      }),
      signInWithOtp: vi.fn(async (arg: unknown) => (calls.push({ op: 'otp', arg }), { error: null })),
      verifyOtp: vi.fn(async (arg: unknown) => {
        calls.push({ op: 'verify', arg });
        if (failVerify) return { error: { message: 'Token has expired or is invalid' } };
        session = { user: { email: 'ahmed@example.test' } };
        emit();
        return { error: null };
      }),
      signOut: vi.fn(async () => ((session = null), emit(), { error: null })),
    },
    from: vi.fn(() => ({
      select: () => ({ order: async () => ({ data: [...rows], error: null }) }),
      insert: (row: Row) => ({
        select: () => ({
          single: async () => {
            calls.push({ op: 'insert', arg: row });
            const saved = { id: `p${rows.length + 1}`, created_at: '2026-11-29T00:00:00Z', ...row };
            rows.push(saved);
            return { data: saved, error: null };
          },
        }),
      }),
      delete: () => ({
        eq: async (_c: string, id: string) => {
          calls.push({ op: 'delete', arg: id });
          rows.splice(rows.findIndex((r) => r.id === id), 1);
          return { error: null };
        },
      }),
    })),
    rpc: vi.fn(async (name: string, arg?: unknown) => {
      calls.push({ op: `rpc:${name}`, arg });
      return { data: name === 'unsubscribe' ? 'Cabin' : null, error: null };
    }),
  };
  return { client: client as unknown as SupabaseClient, calls, rows };
}

const open = async () => userEvent.click(screen.getByRole('button', { name: 'Email alerts' }));

describe('AlertsMenu', () => {
  it('is hidden when accounts are not configured', () => {
    render(<AlertsMenu client={null} aoi={null} />);
    expect(screen.queryByRole('button', { name: 'Email alerts' })).not.toBeInTheDocument();
  });

  it('signs in with an emailed 6-digit code', async () => {
    const { client, calls } = fakeClient();
    render(<AlertsMenu client={client} aoi={null} />);
    await open();
    await userEvent.type(screen.getByLabelText('Email'), 'ahmed@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(calls[0]).toEqual({ op: 'otp', arg: { email: 'ahmed@example.test', options: { shouldCreateUser: true } } });
    expect(await screen.findByText(/sent a 6-digit code to ahmed@example.test/)).toBeInTheDocument();
    const code = screen.getByLabelText('Code');
    await userEvent.type(code, '12a3456');
    expect(code).toHaveValue('123456'); // digits only
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(calls[1]).toEqual({ op: 'verify', arg: { email: 'ahmed@example.test', token: '123456', type: 'email' } });
    expect(await screen.findByText('Your places')).toBeInTheDocument();
    expect(screen.getByText('Signed in as ahmed@example.test')).toBeInTheDocument();
  });

  it('explains a wrong or expired code in plain words', async () => {
    const { client } = fakeClient({ failVerify: true });
    render(<AlertsMenu client={client} aoi={null} />);
    await open();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await userEvent.type(await screen.findByLabelText('Code'), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is wrong or has expired');
  });

  it('saves a radius place with chosen tiers and cadence, then removes it', async () => {
    const { client, calls } = fakeClient({ signedIn: true });
    render(<AlertsMenu client={client} aoi={null} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add a place' }));
    const form = screen.getByRole('form', { name: 'Add a place' });
    await userEvent.type(within(form).getByLabelText('Name'), 'Cabin');
    await userEvent.type(within(form).getByLabelText('Latitude'), '55.28');
    await userEvent.type(within(form).getByLabelText('Longitude'), '-114.77');
    await userEvent.click(within(form).getByLabelText('Potential fires'));
    await userEvent.selectOptions(within(form).getByLabelText('How often'), 'daily');
    await userEvent.click(within(form).getByRole('button', { name: 'Save place' }));
    expect(calls.find((c) => c.op === 'insert')!.arg).toEqual({
      name: 'Cabin', kind: 'radius', tiers: [3, 2, 1], cadence: 'daily', bbox: null, lat: 55.28, lon: -114.77, radius_km: 50,
    });
    expect(await screen.findByText('Within 50 km of 55.3°N, 114.8°W')).toBeInTheDocument();
    expect(screen.getByText('Confirmed, Active, Potential; daily email')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Cabin' }));
    await waitFor(() => expect(screen.queryByText('Cabin')).not.toBeInTheDocument());
  });

  it('saves the area selected on the map', async () => {
    const { client, calls } = fakeClient({ signedIn: true });
    render(<AlertsMenu client={client} aoi={[-120, 49, -110, 60]} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add a place' }));
    const form = screen.getByRole('form', { name: 'Add a place' });
    await userEvent.type(within(form).getByLabelText('Name'), 'Alberta');
    await userEvent.click(within(form).getByRole('button', { name: 'Save place' }));
    expect(calls.find((c) => c.op === 'insert')!.arg).toMatchObject({ kind: 'bbox', bbox: [-120, 49, -110, 60], lat: null });
  });

  it('cannot save without a name or a valid point', async () => {
    const { client } = fakeClient({ signedIn: true });
    render(<AlertsMenu client={client} aoi={null} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add a place' }));
    const form = screen.getByRole('form', { name: 'Add a place' });
    expect(within(form).getByRole('button', { name: 'Save place' })).toBeDisabled();
    expect(within(form).getByLabelText(/area selected on the map/)).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('Name'), 'X');
    await userEvent.type(within(form).getByLabelText('Latitude'), '95');
    await userEvent.type(within(form).getByLabelText('Longitude'), '-114');
    expect(within(form).getByRole('button', { name: 'Save place' })).toBeDisabled();
  });

  it('deletes the account only after confirming', async () => {
    const { client, calls } = fakeClient({ signedIn: true });
    render(<AlertsMenu client={client} aoi={null} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    expect(calls.some((c) => c.op === 'rpc:delete_me')).toBe(false);
    await userEvent.click(within(screen.getByRole('group', { name: 'Confirm account deletion' })).getByRole('button', { name: 'Delete' }));
    expect(calls.some((c) => c.op === 'rpc:delete_me')).toBe(true);
    expect(await screen.findByRole('button', { name: 'Send code' })).toBeInTheDocument();
  });
});

describe('account helpers', () => {
  it('describes places and alert settings', () => {
    expect(describePlace({ kind: 'bbox', bbox: [-120, 49, -110, 60], lat: null, lon: null, radius_km: null })).toBe('49.0°N–60.0°N, 120.0°W–110.0°W');
    expect(describeAlerts({ tiers: [2, 3], cadence: 'instant' })).toBe('Confirmed, Active; email right away');
  });

  it('turns service errors into plain language', () => {
    expect(friendly('For security purposes, you can only request this after 42 seconds.')).toMatch(/Too many codes/);
    expect(friendly('You can save up to 10 places.')).toBe('You can save up to 10 places.');
    expect(friendly('TypeError: Failed to fetch')).toMatch(/connection/);
  });

  it('unsubscribes with a valid token and rejects malformed ones without calling the server', async () => {
    const { client, calls } = fakeClient();
    expect(await unsubscribe(client, 'not-a-token')).toEqual({ ok: false, reason: 'invalid' });
    expect(calls).toHaveLength(0);
    expect(await unsubscribe(client, '0b7c9a52-3f4e-4d6a-9b1c-2e8f7a6d5c4b')).toEqual({ ok: true, place: 'Cabin' });
  });
});
