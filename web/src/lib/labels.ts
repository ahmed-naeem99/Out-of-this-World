import type { Tier } from '../data/types';

export const TIER: Record<1 | 2 | 3, { label: string; range: string; color: string }> = {
  3: { label: 'Confirmed fire', range: 'score 85–100', color: '#a02019' },
  2: { label: 'Active alert', range: 'score 60–84', color: '#dc452a' },
  1: { label: 'Potential anomaly', range: 'score 40–59', color: '#e8962e' },
};
export const tierLabel = (t: Tier) => (t === 0 ? 'Below threshold' : TIER[t].label);

export const CONF: Record<1 | 2 | 3, { label: string; color: string }> = {
  3: { label: 'High confidence', color: '#ff6a3d' },
  2: { label: 'Nominal', color: '#f2a541' },
  1: { label: 'Low confidence', color: '#b8b4b4' },
};

export const SENSOR_LABELS: Record<string, string> = {
  VIIRS_NOAA20_NRT: 'VIIRS NOAA-20',
  VIIRS_NOAA21_NRT: 'VIIRS NOAA-21',
  VIIRS_SNPP_NRT: 'VIIRS S-NPP',
  MODIS_NRT: 'MODIS',
  LANDSAT_NRT: 'Landsat',
  GOES_NRT: 'GOES',
};

export const FAMILY_LABELS: Record<string, string> = { viirs: 'VIIRS', modis: 'MODIS', landsat: 'Landsat', goes: 'GOES' };

export const formatLatLon = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function replayLabel(from: string, to: string) {
  const a = new Date(Date.parse(from) + 1000);
  const b = new Date(Date.parse(to));
  const end = a.getUTCMonth() === b.getUTCMonth() ? `${b.getUTCDate()}` : `${MONTHS[b.getUTCMonth()]} ${b.getUTCDate()}`;
  return `${MONTHS[a.getUTCMonth()]} ${a.getUTCDate()}–${end}, ${b.getUTCFullYear()}`;
}
