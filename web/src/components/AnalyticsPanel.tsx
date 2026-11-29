import type { CSSProperties } from 'react';
import { useId, useState } from 'react';
import { PRESETS, formatBbox, isPreset, presetFor, validateAoi, type AoiInputs } from '../lib/aoi';
import { CONF, TIER } from '../lib/labels';
import { RANGE_LABELS, RANGE_LONG } from '../lib/time';
import { RANGES } from '../lib/url';
import type { RangeKey } from '../data/types';
import { useApp } from '../state/store';
import { Sparkline } from './Sparkline';

interface Props {
  counts: Record<1 | 2 | 3, number>;
  shown: number;
  spark: number[];
  unit: 'fires' | 'detections';
}

const EMPTY: AoiInputs = { latMin: '', latMax: '', lonMin: '', lonMax: '' };
const fromBbox = (b: [number, number, number, number] | null): AoiInputs =>
  b ? { lonMin: String(b[0]), latMin: String(b[1]), lonMax: String(b[2]), latMax: String(b[3]) } : EMPTY;

export function AnalyticsPanel({ counts, shown, spark, unit }: Props) {
  const { range, tiers, aoi, drawing, setRange, toggleTier, setAoi, setDrawing } = useApp();
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 720);
  const [typing, setTyping] = useState(true);
  const [inputs, setInputs] = useState<AoiInputs>(() => fromBbox(aoi));
  const [lastAoi, setLastAoi] = useState(aoi);
  if (aoi !== lastAoi) {
    // keep the coordinate fields in step with presets and drawn boxes
    setLastAoi(aoi);
    setInputs(fromBbox(aoi));
  }
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const preset = presetFor(aoi);

  const apply = () => {
    const r = validateAoi(inputs);
    if (!r.ok) return setError(r.error);
    setError(null);
    setAoi(r.bbox);
  };
  const field = (name: keyof AoiInputs, label: string, placeholder: string) => (
    <label className="coord">
      <span>{label}</span>
      <input
        inputMode="decimal"
        placeholder={placeholder}
        value={inputs[name]}
        onChange={(e) => setInputs((v) => ({ ...v, [name]: e.target.value }))}
      />
    </label>
  );

  return (
    <section className={`panel analytics ${open ? '' : 'is-collapsed'}`} aria-labelledby={`${id}-count`}>
      <header className="analytics-head">
        <p id={`${id}-count`} className="count-line">
          <strong className="count">{shown.toLocaleString()}</strong>
          <span>{unit === 'fires' ? (shown === 1 ? 'fire in view' : 'fires in view') : 'detections in view'}</span>
        </p>
        <button className="icon-btn" aria-label={open ? 'Collapse panel' : 'Expand panel'} aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className={open ? '' : 'flip'}>
            <path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      {open && (
        <>
          <Sparkline values={spark} label={`${unit === 'fires' ? 'Fires' : 'Detections'} over the last ${RANGE_LONG[range]}`} />

          <fieldset className="group">
            <legend>Time range</legend>
            <div className="segmented" role="radiogroup" aria-label="Time range">
              <span className="seg-thumb" aria-hidden="true" style={{ '--i': RANGES.indexOf(range), '--n': RANGES.length } as CSSProperties} />
              {RANGES.map((r: RangeKey) => (
                <label key={r} className="seg">
                  <input type="radio" name={`${id}-range`} aria-label={RANGE_LONG[r]} checked={range === r} onChange={() => setRange(r)} />
                  <span aria-hidden="true">{RANGE_LABELS[r]}</span>
                  <span className="visually-hidden">{RANGE_LONG[r]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {unit === 'fires' ? (
            <fieldset className="group">
              <legend>Confidence tier</legend>
              <ul className="tiers">
                {([3, 2, 1] as const).map((t) => (
                  <li key={t}>
                    <label className="tier-row">
                      <input type="checkbox" checked={tiers.includes(t)} onChange={() => toggleTier(t)} />
                      <span className="swatch" style={{ background: TIER[t].color }} aria-hidden="true" />
                      <span className="tier-name">
                        {TIER[t].label}
                        <small>{TIER[t].range}</small>
                      </span>
                      <span className="tier-count">{counts[t].toLocaleString()}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : (
            <fieldset className="group">
              <legend>Satellite confidence</legend>
              <ul className="tiers static">
                {([3, 2, 1] as const).map((c) => (
                  <li key={c} className="tier-row">
                    <span className="swatch round" style={{ background: CONF[c].color }} aria-hidden="true" />
                    <span className="tier-name">{CONF[c].label}</span>
                  </li>
                ))}
              </ul>
              <p className="hint">Every thermal detection NASA reported, before FireWatch validation.</p>
            </fieldset>
          )}

          <fieldset className="group">
            <legend>Area</legend>
            <label className="select">
              <span className="visually-hidden">Region</span>
              <select
                aria-label="Region"
                value={preset ?? (aoi ? 'custom' : '')}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '') setAoi(null);
                  else if (isPreset(v)) setAoi(PRESETS[v].bbox);
                }}
              >
                <option value="">Everywhere</option>
                {Object.entries(PRESETS).map(([k, p]) => (
                  <option key={k} value={k}>{p.label}</option>
                ))}
                {aoi && !preset && <option value="custom">Custom area</option>}
              </select>
            </label>
            {aoi && !preset && <p className="hint">{formatBbox(aoi)}</p>}
            <div className="row-actions">
              <button className={`btn ${drawing ? 'is-active' : ''}`} aria-pressed={drawing} onClick={() => setDrawing(!drawing)}>
                {drawing ? 'Drag a box on the map' : 'Draw on map'}
              </button>
              <button className="btn" aria-expanded={typing} onClick={() => setTyping(!typing)}>{typing ? 'Hide coordinates' : 'Enter coordinates'}</button>
              {aoi && <button className="btn quiet" onClick={() => setAoi(null)}>Clear area</button>}
            </div>
            {typing && (
              <div className="coords">
                {field('latMin', 'South', '49.0')}
                {field('latMax', 'North', '60.0')}
                {field('lonMin', 'West', '-120.0')}
                {field('lonMax', 'East', '-110.0')}
                {error && <p role="alert" className="field-error">{error}</p>}
                <button className="btn primary" onClick={apply}>Apply area</button>
              </div>
            )}
          </fieldset>
        </>
      )}
    </section>
  );
}
