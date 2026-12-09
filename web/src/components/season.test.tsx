import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Season, SeasonFire } from '../data/season';
import { Legend } from './Chrome';
import { SeasonCard, SeasonPanel } from './Season';

const fire = (o: Partial<SeasonFire> = {}): SeasonFire => ({
  id: 'a', lat: 56.37, lon: -110.95, firstSeen: Date.UTC(2026, 4, 1, 9), lastSeen: Date.UTC(2026, 4, 7, 21), tier: 3, score: 100,
  nDet: 4998, frp: 3693.5, areaHa: 224700, place: '11 km SE of Anzac, AB', prov: 'AB', live: null, record: null, ...o,
});
const season = (fires: SeasonFire[], trackedSince: number | null = Date.UTC(2026, 10, 20)): Season => ({ year: 2026, trackedSince, fires });

describe('SeasonPanel', () => {
  const noop = () => {};

  it('sums the season, lists the largest fires and picks one', async () => {
    const onPick = vi.fn();
    const fires = [fire(), fire({ id: 'b', tier: 2, areaHa: 500, place: '35 km N of Kenora, ON', prov: 'ON', firstSeen: Date.UTC(2026, 4, 3), lastSeen: Date.UTC(2026, 4, 3) })];
    render(<SeasonPanel season={season(fires)} years={[{ year: 2026, fires: 2 }]} status="ready" onYear={noop} onPick={onPick} onClose={noop} />);
    const stats = screen.getByText('Fires').closest('dl')!;
    expect(within(stats).getByText('2')).toBeInTheDocument();
    expect(within(stats).getByText('225k ha')).toBeInTheDocument();
    expect(screen.getByText('Tracked since Nov 20, 2026.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Fires by week started/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /35 km N of Kenora, ON\s*500 ha\s*May 3$/ }));
    expect(onPick).toHaveBeenCalledWith('b');
  });

  it('shows the largest 10 and expands to all', async () => {
    const fires = Array.from({ length: 12 }, (_, i) => fire({ id: `f${i}`, place: `Place ${i}`, areaHa: 1000 - i }));
    render(<SeasonPanel season={season(fires)} years={[]} status="ready" onYear={() => {}} onPick={() => {}} onClose={() => {}} />);
    expect(screen.getAllByRole('button', { name: /^Place / })).toHaveLength(10);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getAllByRole('button', { name: /^Place / })).toHaveLength(12);
  });

  it('switches years and returns to the live map', async () => {
    const onYear = vi.fn();
    const onClose = vi.fn();
    render(<SeasonPanel season={season([], null)} years={[{ year: 2027, fires: 0 }, { year: 2026, fires: 2 }]} status="ready" onYear={onYear} onPick={() => {}} onClose={onClose} />);
    expect(screen.getByText('No fires yet this season.')).toBeInTheDocument();
    expect(screen.queryByText(/Tracked since/)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Year'), '2027');
    expect(onYear).toHaveBeenCalledWith(2027);
    await userEvent.click(screen.getByRole('button', { name: 'Back to live map' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('says so when the season cannot load', () => {
    render(<SeasonPanel season={null} years={[]} status="error" onYear={() => {}} onPick={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the season");
  });
});

describe('SeasonCard', () => {
  it('summarises a fire and its official record', () => {
    render(<SeasonCard fire={fire({ record: { fire_id: 'MWF009', name: null, agency: 'AB', size_ha: 589552 } })} onClose={() => {}} onLive={() => {}} />);
    const card = screen.getByRole('complementary', { name: 'Season fire' });
    expect(within(card).getByText('11 km SE of Anzac, AB')).toBeInTheDocument();
    expect(within(card).getByText('MWF009')).toBeInTheDocument();
    expect(within(card).getByText('May 1, 2026')).toBeInTheDocument();
    expect(within(card).getByText('100 of 100')).toBeInTheDocument();
    expect(within(card).getByText('No longer on the live map (older than 8 days).')).toBeInTheDocument();
  });

  it('links to live details while the fire is still on the live map', async () => {
    const onLive = vi.fn();
    render(<SeasonCard fire={fire({ live: '2907f7034a03' })} onClose={() => {}} onLive={onLive} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show live details' }));
    expect(onLive).toHaveBeenCalledWith('2907f7034a03');
  });
});

describe('Legend in the season view', () => {
  it('explains dot size instead of pixel age', () => {
    render(<Legend layer="validated" season />);
    expect(screen.getByText('Dot size: pixel area')).toBeInTheDocument();
    expect(screen.queryByText(/3 days/)).not.toBeInTheDocument();
  });
});
