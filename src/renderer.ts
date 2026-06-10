// Canvas rendering of a generated world from the spritesheet atlas.
import { ATLAS, TILE_PX } from './atlas';
import { WATER_BG } from './tiles';
import type { World, Placed } from './generator';

export function loadAtlas(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = import.meta.env.BASE_URL + 'spritesheet.png';
  });
}

function blit(ctx: CanvasRenderingContext2D, img: HTMLImageElement, p: Placed) {
  const c = ATLAS[p.t];
  if (!c) return;
  ctx.drawImage(img, c[0], c[1], TILE_PX, TILE_PX, p.x * TILE_PX, p.y * TILE_PX, TILE_PX, TILE_PX);
}

// Render the full static world to an offscreen canvas at native resolution.
export function renderWorld(world: World, img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = world.w * TILE_PX;
  canvas.height = world.h * TILE_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = WATER_BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const p of world.water) blit(ctx, img, p);
  for (const p of world.terrain) blit(ctx, img, p);
  for (const p of world.paths) blit(ctx, img, p);
  for (const p of world.decor) blit(ctx, img, p);
  for (const p of world.overlays) blit(ctx, img, p);
  return canvas;
}

export interface Camera { x: number; y: number; scale: number }

export function drawScene(
  ctx: CanvasRenderingContext2D,
  staticCanvas: HTMLCanvasElement,
  cam: Camera,
  img: HTMLImageElement,
  hero: { tile: number; px: number; py: number; bob: number } | null,
) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = WATER_BG;
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.translate(cam.x, cam.y);
  ctx.scale(cam.scale, cam.scale);
  ctx.imageSmoothingEnabled = cam.scale < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(staticCanvas, 0, 0);
  if (hero) {
    const c = ATLAS[hero.tile];
    if (c) {
      ctx.drawImage(
        img, c[0], c[1], TILE_PX, TILE_PX,
        hero.px * TILE_PX, (hero.py - hero.bob) * TILE_PX, TILE_PX, TILE_PX,
      );
    }
  }
  ctx.restore();
}
