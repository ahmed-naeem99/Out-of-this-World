/** Live context for a fire: weather, smoke forecast, fire danger and fuel. All free, keyless,
 *  and called from the browser only when someone opens a fire. */

export interface Conditions {
  time: string;
  temperature: number;
  humidity: number;
  windKmh: number;
  gustKmh: number | null;
  windFrom: number;
  /** next 24 h (or that day, for past fires): [iso hour, wind km/h, from-direction deg] every 3 h */
  outlook: [string, number, number][];
  historical: boolean;
}

export interface Smoke { now: number | null; peak: number; peakTime: string; series: [string, number][] }

const OM = 'https://api.open-meteo.com/v1/forecast';
const OM_ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const OM_AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const CWFIS = 'https://cwfis.cfs.nrcan.gc.ca/geoserver/public/wms';
const HOURLY = 'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m';

async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

interface OmHourly { hourly: Record<string, (number | string | null)[]> }

/** Weather at the fire. `at` = event time for past fires (ERA5 archive), omitted for live. */
export async function fetchConditions(lat: number, lon: number, at?: number, signal?: AbortSignal): Promise<Conditions> {
  const ll = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`;
  let url: string;
  if (at) {
    const day = new Date(at).toISOString().slice(0, 10);
    url = `${OM_ARCHIVE}?${ll}&start_date=${day}&end_date=${day}&hourly=${HOURLY}&timezone=GMT`;
  } else {
    url = `${OM}?${ll}&hourly=${HOURLY}&forecast_hours=25&past_hours=1&timezone=GMT`;
  }
  const d = await json<OmHourly>(url, signal);
  const h = d.hourly;
  const times = h.time as string[];
  const target = at ?? Date.now();
  let k = 0;
  times.forEach((t, i) => {
    if (Math.abs(Date.parse(`${t}Z`) - target) < Math.abs(Date.parse(`${times[k]}Z`) - target)) k = i;
  });
  const num = (key: string, i: number) => Number(h[key]?.[i] ?? NaN);
  const outlook: [string, number, number][] = [];
  const start = at ? 0 : k;
  for (let i = start; i < times.length && outlook.length < 8; i += 3)
    outlook.push([times[i]!, Math.round(num('wind_speed_10m', i)), Math.round(num('wind_direction_10m', i))]);
  const gust = num('wind_gusts_10m', k);
  return {
    time: `${times[k]}Z`,
    temperature: Math.round(num('temperature_2m', k)),
    humidity: Math.round(num('relative_humidity_2m', k)),
    windKmh: Math.round(num('wind_speed_10m', k)),
    gustKmh: Number.isFinite(gust) ? Math.round(gust) : null,
    windFrom: Math.round(num('wind_direction_10m', k)),
    outlook,
    historical: !!at,
  };
}

/** Surface PM2.5 forecast (µg/m³) for the next 48 h (CAMS via Open-Meteo). */
export async function fetchSmoke(lat: number, lon: number, signal?: AbortSignal): Promise<Smoke> {
  const d = await json<OmHourly>(
    `${OM_AQ}?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=pm2_5&forecast_hours=48&timezone=GMT`,
    signal,
  );
  const series = (d.hourly.time as string[]).map((t, i) => [`${t}Z`, Number(d.hourly.pm2_5?.[i] ?? 0)] as [string, number]);
  const peak = series.reduce((a, b) => (b[1] > a[1] ? b : a), series[0] ?? ['', 0]);
  return { now: series[0]?.[1] ?? null, peak: peak[1], peakTime: peak[0], series };
}

/** Canada's AQHI-style plain words for PM2.5 (µg/m³, hourly). */
export function smokeLabel(pm25: number): string {
  if (pm25 < 12) return 'Clean air';
  if (pm25 < 35) return 'Some smoke';
  if (pm25 < 55) return 'Smoky: sensitive people should limit time outside';
  if (pm25 < 150) return 'Very smoky: limit time outside';
  return 'Hazardous smoke';
}

const DANGER = ['Low', 'Moderate', 'High', 'Very high', 'Extreme'];

function featureInfoUrl(layer: string, lat: number, lon: number) {
  const d = 0.01;
  return `${CWFIS}?service=WMS&version=1.1.1&request=GetFeatureInfo&layers=public:${layer}&query_layers=public:${layer}&srs=EPSG:4326&bbox=${lon - d},${lat - d},${lon + d},${lat + d}&width=3&height=3&x=1&y=1&info_format=application/json`;
}

interface FeatureInfo { features: { properties: Record<string, unknown> }[] }

/** Today's national fire danger rating at a point; null when not rated (e.g. off season). */
export async function fetchDanger(lat: number, lon: number, signal?: AbortSignal): Promise<string | null> {
  const d = await json<FeatureInfo>(featureInfoUrl('fdr_current', lat, lon), signal);
  const v = Number(d.features[0]?.properties.FDR);
  return Number.isInteger(v) && v >= 0 && v <= 4 ? DANGER[v]! : null;
}

/** Fire Behaviour Prediction fuel type at a point, e.g. "C-2 Boreal Spruce". */
export async function fetchFuel(lat: number, lon: number, signal?: AbortSignal): Promise<string | null> {
  const d = await json<FeatureInfo>(featureInfoUrl('cffdrs_fbp_fuel_types', lat, lon), signal);
  const label = d.features[0]?.properties.Label_CFFDRS_FBP_Fuel_Type;
  return typeof label === 'string' && label.trim() ? label.trim() : null;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
