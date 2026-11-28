import type { Layer, Mode } from '../data/types';
import { useApp } from '../state/store';

export function ModeSwitch({ mode }: { mode: Mode }) {
  const setMode = useApp((s) => s.setMode);
  return (
    <div className="switch" role="radiogroup" aria-label="Data source">
      <label className="sw">
        <input type="radio" name="mode" checked={mode === 'live'} onChange={() => setMode('live')} />
        <span>Live</span>
      </label>
      <label className="sw">
        <input type="radio" name="mode" aria-label="Aug 2025 replay" checked={mode === 'replay'} onChange={() => setMode('replay')} />
        <span><span className="long">Aug 2025 replay</span><span className="short">Replay</span></span>
      </label>
    </div>
  );
}

export function LayerSwitch({ layer }: { layer: Layer }) {
  const setLayer = useApp((s) => s.setLayer);
  return (
    <div className="switch" role="radiogroup" aria-label="Map layer">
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

export function Legend({ layer }: { layer: Layer }) {
  if (layer === 'raw') return null;
  return (
    <div className="legend" aria-label="Map legend">
      <span><i className="lg-dot t3" />Confirmed</span>
      <span><i className="lg-dot t2" />Active</span>
      <span><i className="lg-dot t1" />Potential</span>
      <span><i className="lg-dot persistent" />Known heat source</span>
    </div>
  );
}
