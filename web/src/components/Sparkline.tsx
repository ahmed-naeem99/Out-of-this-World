export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  const w = 100 / Math.max(1, values.length);
  return (
    <figure className="spark">
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" role="img" aria-label={label}>
        {values.map((v, i) => {
          const h = v === 0 ? 0.8 : 2 + (v / max) * 26;
          return <rect key={i} x={i * w + w * 0.12} y={28 - h} width={w * 0.76} height={h} rx={0.6} />;
        })}
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}
