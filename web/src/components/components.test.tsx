import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
import { LayersPanel } from './LayersPanel';
import { PastFires } from './PastFires';
import { Timeline } from './Timeline';
import { Legend } from './Chrome';
import { clearCache } from '../data/load';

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

  it('changes the time range, including 6 and 12 hours', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.click(screen.getByRole('radio', { name: '3 days' }));
    expect(useApp.getState().range).toBe('3d');
    await userEvent.click(screen.getByRole('radio', { name: '6 hours' }));
    expect(useApp.getState().range).toBe('6h');
    await userEvent.click(screen.getByRole('radio', { name: '12 hours' }));
    expect(useApp.getState().range).toBe('12h');
  });

  it('fills the coordinate fields from a chosen region', async () => {
    render(<AnalyticsPanel {...props} />);
    await userEvent.selectOptions(screen.getByLabelText('Region'), 'AB');
    expect(screen.getByLabelText('West')).toHaveValue('-120');
    expect(screen.getByLabelText('North')).toHaveValue('60');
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
    // the coordinate fields are open by default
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
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const hours = Array.from({ length: 26 }, (_, i) => new Date(Date.UTC(2025, 7, 17, i)).toISOString().slice(0, 16));
      if (url.includes('air-quality'))
        return new Response(JSON.stringify({ hourly: { time: hours, pm2_5: hours.map((_, i) => (i === 5 ? 80 : 10)) } }));
      if (url.includes('open-meteo'))
        return new Response(JSON.stringify({ hourly: { time: hours, temperature_2m: hours.map(() => 29), relative_humidity_2m: hours.map(() => 22),
          wind_speed_10m: hours.map(() => 30), wind_gusts_10m: hours.map(() => 55), wind_direction_10m: hours.map(() => 225) } }));
      if (url.includes('fdr_current')) return new Response(JSON.stringify({ features: [{ properties: { FDR: 4 } }] }));
      if (url.includes('fuel')) return new Response(JSON.stringify({ features: [{ properties: { Label_CFFDRS_FBP_Fuel_Type: 'C-2 Boreal Spruce' } }] }));
      return new Response('{}', { status: 404 });
    });
  });

  it('shows the official record, growth, conditions, smoke and nearby communities', async () => {
    render(<DetailDrawer event={d.events[0]!} breakdown={d.breakdown.a!} detections={d.raw.slice(0, 2)} now={NOW} t0={d.t0} />);
    expect(screen.getByRole('region', { name: 'Official record' })).toHaveTextContent('Matches agency fire MWF009 (Horse River), AB');
    expect(screen.getByRole('region', { name: 'Official record' })).toHaveTextContent('Final size 485,124 ha');
    expect(screen.getByText(/Moving/)).toHaveTextContent('Moving NE at about 6.2 km/day');
    expect(screen.getByRole('img', { name: /Growth over 3 satellite passes: about 610 hectares/ })).toBeInTheDocument();
    expect(await screen.findByText('30 km/h from SW')).toBeInTheDocument();
    expect(screen.getByText('dry: fire spreads easily')).toBeInTheDocument();
    expect(await screen.findByText('Extreme')).toBeInTheDocument();
    expect(await screen.findByText(/Fuel: C-2 Boreal Spruce/)).toBeInTheDocument();
    expect(await screen.findByText(/Peak in the next 48 h/)).toHaveTextContent('80 µg/m³');
    expect(screen.getByRole('region', { name: 'Nearby communities' })).toHaveTextContent('Fort McMurray, AB22 km S');
  });

  it('for a past fire uses archive weather and hides live-only sections', async () => {
    render(<DetailDrawer event={d.events[0]!} breakdown={d.breakdown.a!} detections={[]} now={NOW} t0={d.t0} historic />);
    expect(screen.getByRole('heading', { name: 'Weather at the time' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Smoke forecast' })).not.toBeInTheDocument();
    await screen.findByText('30 km/h from SW');
    expect(String(vi.mocked(fetch).mock.calls.find((c) => String(c[0]).includes('open-meteo'))![0])).toContain('archive-api');
  });

  it('keeps working when the weather services are down', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('offline'));
    render(<DetailDrawer event={d.events[0]!} breakdown={d.breakdown.a!} detections={[]} now={NOW} t0={d.t0} />);
    expect(await screen.findByText('Weather is unavailable right now.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Score breakdown' })).toBeInTheDocument();
  });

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
    expect(within(dialog).getByText('No data for 7+ days')).toBeInTheDocument();
  });

  it('a feed that is offline at NASA does not make the data look delayed', () => {
    render(<StatusPill mode="live" meta={meta({ mode: 'live', generated_at: '2025-08-17T23:53:59Z' })} now={NOW} />);
    expect(screen.getByRole('button', { name: /Live/ })).toBeInTheDocument();
  });
});

describe('Legend', () => {
  it('explains faded heat sources on the raw layer', () => {
    render(<Legend layer="raw" />);
    const legend = screen.getByLabelText('Map legend');
    expect(within(legend).getByText('Faded: known heat source')).toBeInTheDocument();
    expect(within(legend).queryByText('Confirmed')).not.toBeInTheDocument();
  });

  it('shows fire tiers on the validated layer', () => {
    render(<Legend layer="validated" />);
    expect(screen.getByText('Confirmed')).toBeInTheDocument();
  });
});

describe('Timeline', () => {
  const since = Date.UTC(2025, 7, 10);
  const until = Date.UTC(2025, 7, 17);
  const items = [{ t: since + 3_600_000 }, { t: until - 3_600_000 }];

  it('scrubs back in time and jumps to latest', async () => {
    render(<Timeline items={items} since={since} until={until} />);
    const slider = screen.getByLabelText('Time shown on the map');
    expect(screen.getByText('Latest')).toBeInTheDocument();
    const mid = since + (until - since) / 2;
    fireEvent.change(slider, { target: { value: String(mid) } });
    expect(Math.abs(useApp.getState().cursor! - mid)).toBeLessThan(2 * 3_600_000);
    await userEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(useApp.getState().cursor).toBeNull();
  });

  it('plays from the start of the range and stops at the end', async () => {
    vi.useFakeTimers();
    render(<Timeline items={items} since={since} until={until} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play the time range' }));
    expect(useApp.getState().playing).toBe(true);
    expect(useApp.getState().cursor).toBe(since);
    const advance = (ms: number) => {
      for (let t = 0; t < ms; t += 2000)
        act(() => {
          vi.advanceTimersByTime(2000);
        });
    };
    advance(8_000);
    const half = useApp.getState().cursor!;
    expect(half).toBeGreaterThan(since);
    expect(half).toBeLessThan(until);
    advance(10_000);
    expect(useApp.getState().playing).toBe(false);
    expect(useApp.getState().cursor).toBeNull();
    vi.useRealTimers();
  });

  it('draws a playhead at the time shown', () => {
    useApp.getState().setCursor(since + (until - since) / 4);
    const { container } = render(<Timeline items={items} since={since} until={until} />);
    const head = container.querySelector('.tl-head') as HTMLElement;
    expect(head.style.left).toBe('25%');
  });

  it('reads out the time and detection count under the pointer', () => {
    const { container } = render(<Timeline items={items} since={since} until={until} />);
    const track = container.querySelector('.tl-track') as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 720, top: 0, height: 30, right: 720, bottom: 30, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerMove(track, { clientX: 715 });
    expect(screen.getByRole('status', { name: 'Time under pointer' })).toHaveTextContent(/^Aug 16, \d\d:\d\d1 detection$/);
    fireEvent.pointerLeave(track);
    expect(screen.queryByRole('status', { name: 'Time under pointer' })).not.toBeInTheDocument();
  });
});

describe('Segmented controls', () => {
  it('slide a thumb to the chosen time range', async () => {
    const { container } = render(<AnalyticsPanel counts={{ 1: 0, 2: 0, 3: 0 }} shown={0} spark={[]} unit="fires" />);
    const thumb = () => (container.querySelector('.segmented .seg-thumb') as HTMLElement).style.getPropertyValue('--i');
    expect(thumb()).toBe('4');
    await userEvent.click(screen.getByRole('radio', { name: '24 hours' }));
    expect(thumb()).toBe('2');
  });
});

describe('LayersPanel', () => {
  it('turns map layers on and off and keeps them in the URL', async () => {
    render(<LayersPanel mode="live" />);
    await userEvent.click(screen.getByRole('button', { name: /Layers/ }));
    await userEvent.click(screen.getByRole('switch', { name: /Smoke forecast/ }));
    await userEvent.click(screen.getByRole('switch', { name: /Wind/ }));
    expect(useApp.getState().overlays).toEqual(['smoke', 'wind']);
    expect(window.location.search).toContain('layers=smoke,wind');
    expect(screen.getByRole('button', { name: 'Layers (2 on)' })).toBeInTheDocument();
  });

  it('steps the smoke forecast hours', async () => {
    useApp.getState().toggleOverlay('smoke');
    render(<LayersPanel mode="live" />);
    await userEvent.click(screen.getByRole('button', { name: /Layers/ }));
    fireEvent.change(screen.getByLabelText('Smoke forecast hour'), { target: { value: '12' } });
    expect(useApp.getState().smokeHour).toBe(12);
    expect(screen.getByText('+12 h')).toBeInTheDocument();
  });

  it('disables live-only layers for past fires', async () => {
    render(<LayersPanel mode="replay" />);
    await userEvent.click(screen.getByRole('button', { name: /Layers/ }));
    expect(screen.getByRole('switch', { name: /Smoke forecast/ })).toBeDisabled();
    expect(screen.getByRole('switch', { name: /Satellite imagery/ })).toBeEnabled();
    expect(screen.getByRole('switch', { name: /Wind/ })).toBeEnabled();
  });
});

describe('PastFires', () => {
  it('lists past fires and switches between them and live', async () => {
    clearCache();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([{ id: 'fort-mcmurray-2016', title: 'Fort McMurray, May 2016', summary: 's', window_end: 'x', days: 8, bbox: [0, 0, 1, 1] }])),
    );
    render(<PastFires />);
    await userEvent.click(screen.getByRole('button', { name: 'Past fires' }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Fort McMurray, May 2016/ }));
    expect(useApp.getState()).toMatchObject({ mode: 'replay', replayId: 'fort-mcmurray-2016' });
    await userEvent.click(screen.getByRole('button', { name: 'Fort McMurray, May 2016' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: /Live now/ }));
    expect(useApp.getState()).toMatchObject({ mode: 'live', replayId: null });
  });
});
