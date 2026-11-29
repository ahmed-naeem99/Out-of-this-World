import type * as maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { windAt, type WindGrid } from '../lib/mapgeo';

const PARTICLES = 1400;
const MAX_AGE = 90;
const PX_PER_MS = 0.32; // screen pixels per frame per m/s of wind

/** Animated wind particles over the map. Reduced-motion users get static arrows instead. */
export function WindCanvas({ map, grid }: { map: maplibregl.Map; grid: WindGrid }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const dpr = window.devicePixelRatio || 1;
    let w = 0;
    let h = 0;
    const resize = () => {
      const r = map.getContainer().getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const vel = (x: number, y: number) => {
      const ll = map.unproject([x, y]);
      return windAt(grid, ll.lat, ll.lng);
    };

    if (still) {
      const draw = () => {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(35,27,26,0.55)';
        ctx.lineWidth = 1.2;
        for (let y = 30; y < h; y += 60)
          for (let x = 30; x < w; x += 60) {
            const v = vel(x, y);
            if (!v) continue;
            const len = Math.min(22, Math.hypot(v[0], v[1]) * 2.5);
            const a = Math.atan2(-v[1], v[0]);
            const ex = x + Math.cos(a) * len;
            const ey = y + Math.sin(a) * len;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(ex, ey);
            ctx.lineTo(ex - Math.cos(a - 0.5) * 5, ey - Math.sin(a - 0.5) * 5);
            ctx.stroke();
          }
      };
      draw();
      map.on('moveend', draw);
      map.on('resize', resize);
      return () => {
        map.off('moveend', draw);
        map.off('resize', resize);
      };
    }

    const px = new Float32Array(PARTICLES);
    const py = new Float32Array(PARTICLES);
    const age = new Uint16Array(PARTICLES);
    const seed = (i: number) => {
      px[i] = Math.random() * w;
      py[i] = Math.random() * h;
      age[i] = Math.floor(Math.random() * MAX_AGE);
    };
    for (let i = 0; i < PARTICLES; i++) seed(i);

    let raf = 0;
    let moving = false;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (moving) return;
      // fade previous trails
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(40,52,74,0.6)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < PARTICLES; i++) {
        const v = vel(px[i]!, py[i]!);
        if (!v || age[i]! > MAX_AGE) {
          seed(i);
          age[i] = 0;
          continue;
        }
        const nx = px[i]! + v[0] * PX_PER_MS;
        const ny = py[i]! - v[1] * PX_PER_MS;
        ctx.moveTo(px[i]!, py[i]!);
        ctx.lineTo(nx, ny);
        px[i] = nx;
        py[i] = ny;
        age[i] = age[i]! + 1;
        if (nx < 0 || ny < 0 || nx > w || ny > h) seed(i);
      }
      ctx.stroke();
    };
    const start = () => {
      moving = true;
      ctx.clearRect(0, 0, w, h);
    };
    const end = () => {
      moving = false;
      for (let i = 0; i < PARTICLES; i++) seed(i);
    };
    map.on('movestart', start);
    map.on('moveend', end);
    map.on('resize', resize);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      map.off('movestart', start);
      map.off('moveend', end);
      map.off('resize', resize);
    };
  }, [map, grid]);

  return <canvas ref={ref} className="wind-canvas" aria-hidden="true" />;
}
