import type { CSSProperties } from 'react';
import type { Layer } from '../data/types';
import { CONF } from '../lib/labels';
import { AGE_STOPS } from '../lib/mapgeo';
import { useApp } from '../state/store';

export function LayerSwitch({ layer }: { layer: Layer }) {
  const setLayer = useApp((s) => s.setLayer);
  return (
    <div className="switch" role="radiogroup" aria-label="Map layer">
      <span className="seg-thumb" aria-hidden="true" style={{ '--i': layer === 'raw' ? 1 : 0, '--n': 2 } as CSSProperties} />
      <label className="sw">
        <input type="radio" name="layer" aria-label="Validated fires" checked={layer === 'validated'} onChange={() => setLayer('validated')} />
        <span><span className="long">Validated fires</span><span className="short">Validated</span></span>
      </label>
      <label className="sw">
        <input type="radio" name="layer" aria-label="Raw detections" checked={layer === 'raw'} onChange={() => setLayer('raw')} />
        <span><span className="long">Raw detections</span><span className="short">Raw</span></span>
      </label>
    </div>
  );
}

const AGE_GRADIENT = `linear-gradient(90deg, ${AGE_STOPS.slice(0, 5).map(([, c]) => c).join(', ')})`;

export function Legend({ layer, season = false }: { layer: Layer; season?: boolean }) {
  // raw colours are listed in the left panel; the legend only explains the faded dots
  if (layer === 'raw')
    return (
      <div className="legend" aria-label="Map legend">
        <span title="Detections at gas flares, plants and mines that satellites see year after year">
          <i className="lg-dot lg-faded" style={{ background: CONF[3].color }} />Faded: known heat source
        </span>
      </div>
    );
  return (
    <div className="legend" aria-label="Map legend">
      <span><i className="lg-dot t3" />Confirmed</span>
      <span><i className="lg-dot t2" />Active</span>
      <span><i className="lg-dot t1" />Potential</span>
      <span><i className="lg-dot persistent" />Known heat source</span>
      {season ? (
        <span>Dot size: pixel area</span>
      ) : (
        <span className="lg-age" title="Satellite pixels (zoom in) are coloured by age">
          <i style={{ background: AGE_GRADIENT }} />new → 3 days
        </span>
      )}
    </div>
  );
}
