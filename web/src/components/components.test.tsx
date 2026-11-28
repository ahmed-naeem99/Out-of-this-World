import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decode } from '../data/decode';
import { PRESETS } from '../lib/aoi';
import { useApp } from '../state/store';
import { event, meta, payload } from '../test/fixtures';
import { AnalyticsPanel } from './AnalyticsPanel';
import { Bell } from './Bell';
import { DetailDrawer } from './DetailDrawer';
import { StatusPill } from './StatusPill';

const NOW = Date.parse('2025-08-17T23:59:59Z');

beforeEach(() => useApp.getState().reset());

describe('AnalyticsPanel', () => {
  const props = { counts: { 1: 5, 2: 7, 3: 2 }, shown: 14, spark: [0, 1, 2, 3, 2, 4, 2], unit: 'fires' as const };

  it('shows how many fires are in view and per tier', () => {
    render(<AnalyticsPanel {...props} />);
    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText(/fires in view/)).toBeInTheDocument();
    const confirmed = screen.getByRole('checkbox', { name: /Confirmed fire/ });
    expect(confirmed).toBeChecked();
    expect(within(confirmed.closest('label')!).getByText('2')).toBeInTheDocument();
  });

  it('changes the time range', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('radio', { name: '3 days' }));
    expect(useApp.getState().range).toBe('3d');
  });

  it('toggles a tier off and on', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('checkbox', { name: /Confirmed fire/ }));
    expect(useApp.getState().tiers).toEqual([1, 2]);
    await userEvent.click(screen.getByRole('checkbox', { name: /Confirmed fire/ }));
    expect(useApp.getState().tiers).toEqual([1, 2, 3]);
  });

  it('picks a region preset', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.selectOptions(screen.getByLabelText('Region'), 'SK');
    expect(useApp.getState().aoi).toEqual(PRESETS.SK.bbox);
  });

  it('validates typed coordinates and applies them', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
    await userEvent.type(screen.getByLabelText('South'), '61');
    await userEvent.type(screen.getByLabelText('North'), '60');
    await userEvent.type(screen.getByLabelText('West'), '-120');
    await userEvent.type(screen.getByLabelText('East'), '-110');
    await userEvent.click(screen.getByRole('button', { name: 'Apply area' }));
    expect(screen.getByRole('alert')).toHaveTextContent('South latitude must be below north latitude.');
    await userEvent.clear(screen.getByLabelText('South'));
    await userEvent.type(screen.getByLabelText('South'), '49');
    await userEvent.click(screen.getByRole('button', { name: 'Apply area' }));
    expect(useApp.getState().aoi).toEqual([-120, 49, -110, 60]);
  });

  it('starts drawing an area on the map', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Draw on map' }));
    expect(useApp.getState().drawing).toBe(true);
  });

  it('clears the area', async () => {
    useApp.getState().setAoi([-120, 49, -110, 60]);
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear area' }));
    expect(useApp.getState().aoi).toBeNull();
  });

  it('collapses', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse panel' }));
    expect(screen.queryByRole('radio', { name: '3 days' })).not.toBeInTheDocument();
  });
});

describe('Bell', () => {
  const alerts = [
    event({ id: 'a', tier: 3, place: 'near La Ronge, SK', firstSeen: NOW - 3_600_000 }),
    event({ id: 'b', tier: 2, place: null, lat: 56.5, lon: -111.25, firstSeen: NOW - 7_200_000 }),
  ];

  it('shows a badge and lists new alerts', async () => {
    const onSeen = vi.fn();
    render(<Bell alerts={alerts} now={NOW} onSeen={onSeen} />);
    const button = screen.getByRole('button', { name: '2 new alerts' });
    await userEvent.click(button);
    expect(onSeen).toHaveBeenCalledOnce();
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toHaveTextContent('near La Ronge, SK');
    expect(items[0]).toHaveTextContent('Confirmed fire');
    expect(items[1]).toHaveTextContent('56.50°N, 111.25°W');
  });

  it('selects a fire from the list', async () => {
    render(<Bell alerts={alerts} now={NOW} onSeen={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: '2 new alerts' }));
    await userEvent.click(screen.getAllByRole('menuitem')[1]!);
    expect(useApp.getState().selected).toBe('b');
  });

  it('says when there is nothing new', async () => {
    render(<Bell alerts={[]} now={NOW} onSeen={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'No new alerts' }));
    expect(screen.getByText(/No new Confirmed or Active fires/)).toBeInTheDocument();
  });
});

describe('DetailDrawer', () => {
  const d = decode(payload());

  it('explains the score with its evidence', () => {
    render(<DetailDrawer event={d.events[0]!} breakdown={d.breakdown.a!} detections={d.raw.slice(0, 2)} now={NOW} />);
    expect(screen.getByRole('heading', { name: '22 km N of Fort McMurray, AB' })).toBeInTheDocument();
    expect(screen.getByText('Confirmed fire')).toBeInTheDocument();
    expect(screen.getByText('96')).toBeInTheDocument();
    const evidence = screen.getByRole('list', { name: 'Score breakdown' });
    expect(within(evidence).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('VIIRS'),
      expect.stringContaining('MODIS'),
      expect.stringContaining('Repeat detections'),
      expect.stringContaining('Two satellite types agree'),
    ]);
    expect(screen.getByText(/capped at 100/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /NASA FIRMS/ })).toHaveAttribute('href', expect.stringContaining('firms.modaps.eosdis.nasa.gov'));
    expect(screen.getByText('VIIRS NOAA-20')).toBeInTheDocument();
  });

  it('flags persistent heat sources', () => {
    render(<DetailDrawer event={d.events[2]!} breakdown={d.breakdown.c!} detections={[]} now={NOW} />);
    expect(screen.getByText(/Known persistent heat source/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '53.50°N, 113.40°W' })).toBeInTheDocument();
  });

  it('closes', async () => {
    useApp.getState().select('a');
    render(<DetailDrawer event={d.events[0]!} breakdown={d.breakdown.a!} detections={[]} now={NOW} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(useApp.getState().selected).toBeNull();
  });
});

describe('StatusPill', () => {
  it('live and fresh', () => {
    render(<StatusPill mode="live" meta={meta({ mode: 'live', generated_at: '2025-08-17T23:53:59Z' })} now={NOW} />);
    expect(screen.getByRole('button', { name: /Live/ })).toHaveTextContent('Updated 6 min ago');
  });

  it('live and stale', () => {
    render(<StatusPill mode="live" meta={meta({ mode: 'live', generated_at: '2025-08-17T18:00:00Z' })} now={NOW} />);
    expect(screen.getByRole('button', { name: /Data delayed/ })).toBeInTheDocument();
  });

  it('replay', () => {
    render(<StatusPill mode="replay" meta={meta()} now={NOW} />);
    expect(screen.getByRole('button', { name: /Replay/ })).toHaveTextContent('Aug 10–17, 2025');
  });

  it('opens per-satellite status', async () => {
    render(<StatusPill mode="live" meta={meta({ mode: 'live', generated_at: '2025-08-17T23:53:59Z' })} now={NOW} />);
    await userEvent.click(screen.getByRole('button', { name: /Live/ }));
    const dialog = screen.getByRole('dialog', { name: 'Satellite feeds' });
    expect(within(dialog).getByText('MODIS Terra/Aqua')).toBeInTheDocument();
    expect(within(dialog).getByText('Not responding')).toBeInTheDocument();
  });
});
