import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_PARAMS, generate } from './generator';
import type { Params } from './generator';
import { TILE_PX } from './atlas';
import { loadAtlas, renderWorld, drawScene } from './renderer';
import type { Camera } from './renderer';
import './App.css';

// ---------- small controls ----------

function Slider(props: {
  label: string; min: number; max: number; step?: number;
  value: number; onChange: (v: number) => void; format?: (v: number) => string;
}) {
  const { label, min, max, step = 0.01, value, onChange, format } = props;
  return (
    <label className="ctl">
      <span className="ctl-row">
        <span>{label}</span>
        <span className="ctl-val">{format ? format(value) : value}</span>
      </span>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Toggle(props: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="ctl toggle">
      <input type="checkbox" checked={props.value} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

function Section(props: { title: string; children: React.ReactNode }) {
  return (
    <details className="section" open>
      <summary>{props.title}</summary>
      <div className="section-body">{props.children}</div>
    </details>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

// ---------- presets ----------

const PRESETS: { name: string; apply: (p: Params) => Params }[] = [
  { name: 'Archipelago', apply: (p) => ({ ...p, landCover: 0.3, continentScale: 13, falloff: 0.8, warp: 0.55, ruggedness: 0.65, highlands: 0.4, peaks: 0.35 }) },
  { name: 'Pangaea', apply: (p) => ({ ...p, landCover: 0.55, continentScale: 36, falloff: 0.95, warp: 0.3, ruggedness: 0.5, highlands: 0.6, peaks: 0.5 }) },
  { name: 'Frozen North', apply: (p) => ({ ...p, temperature: -0.8, latitude: 0.85, moisture: 0.3 }) },
  { name: 'Desert Realm', apply: (p) => ({ ...p, temperature: 0.85, moisture: -0.7, latitude: 0.3, highlands: 0.7, peaks: 0.6 }) },
  { name: 'Highlands', apply: (p) => ({ ...p, highlands: 0.95, peaks: 0.85, landCover: 0.45, continentScale: 26 }) },
];

// ---------- app ----------

// allow ?seed=…&width=…&landCover=… style overrides for sharing/debugging
function initialParams(): Params {
  const q = new URLSearchParams(location.search);
  const p: Params = { ...DEFAULT_PARAMS };
  for (const k of Object.keys(p) as (keyof Params)[]) {
    const v = q.get(k);
    if (v === null) continue;
    const cur = p[k];
    (p as Record<keyof Params, unknown>)[k] =
      typeof cur === 'boolean' ? v !== 'false' && v !== '0' : Number(v);
  }
  return p;
}

export default function App() {
  const [params, setParams] = useState<Params>(initialParams);
  const [genParams, setGenParams] = useState<Params>(params);
  const [atlas, setAtlas] = useState<HTMLImageElement | null>(null);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const camRef = useRef<Camera>({ x: 0, y: 0, scale: 0.25 });
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const fitNeeded = useRef(true);
  const heroT = useRef(0);

  useEffect(() => { loadAtlas().then(setAtlas); }, []);

  // debounce param -> generation
  useEffect(() => {
    const id = setTimeout(() => setGenParams(params), 90);
    return () => clearTimeout(id);
  }, [params]);

  const world = useMemo(() => generate(genParams), [genParams]);
  const staticCanvas = useMemo(
    () => (atlas ? renderWorld(world, atlas) : null),
    [world, atlas],
  );

  const set = useCallback(<K extends keyof Params>(k: K) => (v: Params[K]) => {
    setParams((p) => ({ ...p, [k]: v }));
  }, []);

  const reseed = () => setParams((p) => ({ ...p, seed: (Math.random() * 1e9) | 0 }));

  const fit = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ww = world.w * TILE_PX, wh = world.h * TILE_PX;
    const scale = Math.min(wrap.clientWidth / ww, wrap.clientHeight / wh) * 0.97;
    camRef.current = {
      scale,
      x: (wrap.clientWidth - ww * scale) / 2,
      y: (wrap.clientHeight - wh * scale) / 2,
    };
  }, [world.w, world.h]);

  // refit camera when map dimensions change
  useEffect(() => { fitNeeded.current = true; }, [world.w, world.h]);

  // main draw loop
  useEffect(() => {
    if (!staticCanvas || !atlas) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      // rAF timestamps can precede the performance.now() captured above — never let dt go negative
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      const canvas = viewRef.current;
      const wrap = wrapRef.current;
      if (canvas && wrap) {
        const dpr = window.devicePixelRatio || 1;
        const cw = wrap.clientWidth, ch = wrap.clientHeight;
        if (canvas.width !== cw * dpr || canvas.height !== ch * dpr) {
          canvas.width = cw * dpr;
          canvas.height = ch * dpr;
          canvas.style.width = cw + 'px';
          canvas.style.height = ch + 'px';
        }
        if (fitNeeded.current) { fit(); fitNeeded.current = false; }
        const ctx = canvas.getContext('2d')!;
        ctx.save();
        ctx.scale(dpr, dpr);
        let hero = null;
        if (genParams.hero && world.route.length > 1) {
          const len = world.route.length;
          heroT.current = (((heroT.current + dt * 2.6) % len) + len) % len;
          const i = Math.floor(heroT.current);
          const f = heroT.current - i;
          const a = world.route[i] ?? world.route[0];
          const b = world.route[Math.min(i + 1, len - 1)] ?? a;
          hero = {
            tile: world.heroTile,
            px: a.x + (b.x - a.x) * f,
            py: a.y + (b.y - a.y) * f,
            bob: Math.abs(Math.sin(f * Math.PI)) * 0.18,
          };
        }
        drawScene(ctx, staticCanvas, camRef.current, atlas, hero);
        ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [staticCanvas, atlas, world, genParams.hero, fit]);

  // pan + zoom
  const onWheel = useCallback((e: React.WheelEvent) => {
    const cam = camRef.current;
    const rect = viewRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    const ns = Math.min(3, Math.max(0.05, cam.scale * factor));
    cam.x = mx - ((mx - cam.x) / cam.scale) * ns;
    cam.y = my - ((my - cam.y) / cam.scale) * ns;
    cam.scale = ns;
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { x: e.clientX, y: e.clientY };
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    camRef.current.x += e.clientX - dragRef.current.x;
    camRef.current.y += e.clientY - dragRef.current.y;
    dragRef.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = () => { dragRef.current = null; };

  const exportPNG = () => {
    if (!staticCanvas) return;
    staticCanvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `world-${genParams.seed}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  };

  return (
    <div className="app">
      <aside className="panel">
        <header className="brand">
          <h1>WORLDSMITH</h1>
          <p>procedural overworld builder</p>
        </header>

        <div className="seed-row">
          <input
            className="seed-input"
            type="number"
            value={params.seed}
            onChange={(e) => set('seed')(Number(e.target.value))}
            title="Seed"
          />
          <button className="btn dice" onClick={reseed} title="New random seed">🎲</button>
          <button className="btn" onClick={exportPNG} title="Export PNG">⬇ PNG</button>
        </div>

        <div className="presets">
          {PRESETS.map((pr) => (
            <button key={pr.name} className="chip" onClick={() => setParams((p) => pr.apply(p))}>
              {pr.name}
            </button>
          ))}
        </div>

        <Section title="World">
          <Slider label="Width" min={32} max={160} step={8} value={params.width} onChange={set('width')} />
          <Slider label="Height" min={24} max={112} step={8} value={params.height} onChange={set('height')} />
          <Slider label="Land cover" min={0.1} max={0.65} value={params.landCover} onChange={set('landCover')} format={pct} />
          <Slider label="Continent size" min={8} max={48} step={1} value={params.continentScale} onChange={set('continentScale')} />
        </Section>

        <Section title="Coastline">
          <Slider label="Ruggedness" min={0} max={1} value={params.ruggedness} onChange={set('ruggedness')} format={pct} />
          <Slider label="Weirdness" min={0} max={1} value={params.warp} onChange={set('warp')} format={pct} />
          <Slider label="Ocean border" min={0} max={1} value={params.falloff} onChange={set('falloff')} format={pct} />
        </Section>

        <Section title="Climate">
          <Slider label="Temperature" min={-1} max={1} value={params.temperature} onChange={set('temperature')}
            format={(v) => (v < -0.2 ? '❄ cold' : v > 0.2 ? '🔥 hot' : 'mild')} />
          <Slider label="Moisture" min={-1} max={1} value={params.moisture} onChange={set('moisture')}
            format={(v) => (v < -0.2 ? 'arid' : v > 0.2 ? 'lush' : 'normal')} />
          <Slider label="Polar gradient" min={0} max={1} value={params.latitude} onChange={set('latitude')} format={pct} />
          <Slider label="Biome size" min={12} max={64} step={1} value={params.biomeScale} onChange={set('biomeScale')} />
        </Section>

        <Section title="Elevation">
          <Slider label="Highlands" min={0} max={1} value={params.highlands} onChange={set('highlands')} format={pct} />
          <Slider label="Peaks" min={0} max={1} value={params.peaks} onChange={set('peaks')} format={pct} />
        </Section>

        <Section title="Life & detail">
          <Slider label="Vegetation" min={0} max={1} value={params.decorDensity} onChange={set('decorDensity')} format={pct} />
          <Slider label="Landmarks" min={0} max={1} value={params.landmarks} onChange={set('landmarks')} format={pct} />
        </Section>

        <Section title="Quest route">
          <Slider label="Level stops" min={0} max={20} step={1} value={params.levels} onChange={set('levels')} />
          <Toggle label="Rounded corners" value={params.rounded} onChange={set('rounded')} />
          <Toggle label="Sea routes" value={params.seaRoutes} onChange={set('seaRoutes')} />
          <Toggle label="Wandering hero" value={params.hero} onChange={set('hero')} />
        </Section>

        <footer className="credits">
          tiles: <a href="https://kenney.nl" target="_blank" rel="noreferrer">Kenney Map Pack</a> (CC0)
        </footer>
      </aside>

      <main className="viewport" ref={wrapRef}>
        <canvas
          ref={viewRef}
          onWheel={onWheel}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        />
        <div className="toolbar">
          <button className="btn" onClick={() => { fitNeeded.current = true; }}>⤢ fit</button>
          <button className="btn" onClick={reseed}>🎲 reroll</button>
        </div>
      </main>
    </div>
  );
}
