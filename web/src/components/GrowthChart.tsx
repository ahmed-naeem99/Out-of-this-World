/** Per satellite pass: bars = fire radiative power (intensity), line = cumulative area of
 *  satellite pixels with fire. Not mapped burned area. */
export function GrowthChart({ series, t0 }: { series: [number, number, number, number][]; t0: number }) {
  if (series.length < 2) return null;
  const W = 300;
  const H = 86;
  const pad = 4;
  const ts = series.map((s) => s[0]);
  const tMin = Math.min(...ts);
  const tMax = Math.max(...ts) || tMin + 1;
  const frpMax = Math.max(1, ...series.map((s) => s[2]));
  const haMax = Math.max(1, ...series.map((s) => s[3]));
  const x = (t: number) => pad + ((t - tMin) / (tMax - tMin || 1)) * (W - 2 * pad);
  const line = series.map((s, i) => `${i ? 'L' : 'M'}${x(s[0]).toFixed(1)},${(H - pad - (s[3] / haMax) * (H - 2 * pad)).toFixed(1)}`).join('');
  const last = series[series.length - 1]!;
  const day = (m: number) => new Date(t0 + m * 60_000).toISOString().slice(5, 10).replace('-', '/');
  return (
    <figure className="growth">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Growth over ${series.length} satellite passes: about ${last[3].toLocaleString()} hectares of pixels with fire, peak intensity ${Math.round(frpMax)} megawatts`}>
        {series.map((s, i) => {
          const h = (s[2] / frpMax) * (H - 2 * pad);
          return <rect key={i} x={x(s[0]) - 2} y={H - pad - h} width={4} height={Math.max(h, 0.5)} className="g-bar" />;
        })}
        <path d={line} className="g-line" />
      </svg>
      <figcaption>
        <span><i className="g-key bar" />Fire intensity per pass</span>
        <span><i className="g-key line" />Area with fire, cumulative ({last[3].toLocaleString()} ha)</span>
        <span className="g-dates">{day(tMin)} to {day(tMax)}</span>
      </figcaption>
    </figure>
  );
}
