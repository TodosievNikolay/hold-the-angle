import { openingDuelDensity } from './proModel';
import { BANDS, weakestBand, type BandResult } from './ranges';
import type { TimedDuel } from './report';
import { COVERS } from './world';

/** A duel and where on the roof it happened. */
export interface PlacedDuel extends TimedDuel {
  spot: number;
  /** Metres left (-) or right (+) of the player. */
  x: number;
}

const WIDTH = 504;
const PRO_HEIGHT = 30;
/** The far end of the map in metres; the furthest peek is a little closer. */
const REACH = 40;
const HALF_ROOF = 12.5;
const DOT = 3.6;

const across = (metres: number) => (metres / REACH) * WIDTH;
const n = (v: number) => v.toFixed(1);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The round seen from above, player on the left. Each dot is a duel, filled if it was won; the
 * columns are the range bands, and the curve below shows where pros open rounds on the same scale.
 * `height` is for the roof alone, in the same units as WIDTH.
 */
export function duelMapHtml(duels: readonly PlacedDuel[], ranges: readonly BandResult[], height: number): string {
  /** Left of the player is up, as if the map were turned so that forward points right. */
  const down = (x: number) => height / 2 + (x / HALF_ROOF) * (height / 2);
  const weakest = weakestBand(ranges);
  const heads = ranges
    .map((r) => {
      const width = ((Math.min(r.band.to, REACH) - r.band.from) / REACH) * 100;
      return `<div class="band ${r === weakest ? 'weak' : ''}" style="width:${width}%">
        <span>${r.band.name}</span><b>${r.total ? `${r.won}/${r.total}` : '–'}</b><i>${r.band.span}</i>
      </div>`;
    })
    .join('');

  const edges = BANDS.slice(1).map((b) => `<path class="edge" d="M${n(across(b.from))} 0V${height + PRO_HEIGHT}"/>`).join('');
  const covers = COVERS.map((c) => {
    const depth = Math.max(5, across(c.d));
    const tall = (c.w / HALF_ROOF) * (height / 2);
    return `<rect x="${n(across(Math.hypot(c.x, c.z)) - depth / 2)}" y="${n(down(c.x) - tall / 2)}" width="${n(depth)}" height="${n(tall)}" rx="1"/>`;
  }).join('');

  // Many duels share a peek spot, so each new one goes next to the last in a tight spiral.
  const seen = new Map<number, number>();
  const dots = duels
    .map((d) => {
      const i = seen.get(d.spot) ?? 0;
      seen.set(d.spot, i + 1);
      const r = DOT * 1.95 * Math.sqrt(i);
      // A dot never leaves its own band, so the columns still count up to the numbers above them.
      const band = BANDS.find((b) => d.distance < b.to)!;
      const cx = clamp(across(d.distance) + Math.cos(i * 2.4) * r, across(band.from) + DOT, across(Math.min(band.to, REACH)) - DOT);
      const cy = clamp(down(d.x) + Math.sin(i * 2.4) * r, DOT, height - DOT);
      return { won: d.won, html: `<circle class="${d.won ? 'won' : 'lost'}" cx="${n(cx)}" cy="${n(cy)}" r="${DOT}"/>` };
    })
    .sort((a, b) => Number(b.won) - Number(a.won)) // lost duels on top
    .map((d) => d.html)
    .join('');

  const steps = Array.from({ length: 41 }, (_, i) => openingDuelDensity((i / 40) * REACH));
  const peak = Math.max(...steps);
  const curve = steps.map((v, i) => `L${n((i / 40) * WIDTH)} ${n(height + PRO_HEIGHT - (v / peak) * (PRO_HEIGHT - 4))}`).join('');

  const won = duels.filter((d) => d.won).length;
  return `<div class="bands">${heads}</div>
    <svg viewBox="0 0 ${WIDTH} ${height + PRO_HEIGHT}" role="img" aria-label="Map of the round: ${won} of ${duels.length} duels won">
      ${edges}<g class="covers">${covers}</g>
      <path class="you" d="M0 ${height / 2 - 8}l11 8-11 8z"/>
      ${dots}
      <path class="pros" d="M0 ${height + PRO_HEIGHT}${curve}V${height + PRO_HEIGHT}z"/>
    </svg>
    <div class="map-key"><span class="won">Won</span><span class="lost">Shot you first</span><span class="pros">Where pros open rounds</span></div>`;
}
