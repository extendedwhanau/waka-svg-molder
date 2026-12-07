/**
 * Built-in sample SVGs modeled after the user's Waka Hull Net (2 pointed ogive panels joined at bottom center)
 * and symmetric Māori kōwhaiwhai / diamond-lattice artwork so the tool works immediately on first load.
 */

export const SAMPLE_FABRICATOR_NET_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 800 1000">
  <!-- Left Hull Panel (inner keel edge on right, outer gunwale on left) -->
  <path id="left-hull-panel" fill="#0d0d10" d="
    M 122 952
    C 134 620 176 260 258 46
    C 340 260 388 620 400 952
    Z
  "/>
  <!-- Right Hull Panel (inner keel edge on left, outer gunwale on right) -->
  <path id="right-hull-panel" fill="#0d0d10" d="
    M 400 952
    C 412 620 460 260 542 46
    C 624 260 666 620 678 952
    Z
  "/>
</svg>`;

/**
 * Generates a rich, symmetric Māori-inspired waka artwork SVG (full aerial projection, like Image 2)
 * with vertical diamond-lattice lower bands, sweeping oval medallions, and koru spirals near the prow tip.
 */
function buildRightHalfArtPaths(): string {
  // Coordinates in a 600x1000 canvas where centerline is x = 300, base y = 950, tip y = 50
  // Outer right boundary matches an ogive: x(v) = 300 + 225 * (1 - v^1.72) where v = (950 - y) / 900
  const outerX = (y: number) => {
    const v = Math.max(0, Math.min(1, (950 - y) / 900));
    return 300 + 225 * Math.pow(1 - Math.pow(v, 1.85), 0.72);
  };

  const parts: string[] = [];

  // 1. Lower vertical lattice bars (5 ribs on right half with diamond cutouts & beaded channels)
  const colEdges = [
    [306, 336],
    [344, 376],
    [384, 418],
    [426, 460],
    [468, 502],
    [510, 524],
  ];

  // Top cutoff curve of lower section (sweeping arch rising toward centerline)
  const archTopY = (x: number) => {
    const t = Math.max(0, Math.min(1, (x - 300) / 225));
    return 440 + 165 * Math.pow(t, 0.75);
  };

  colEdges.forEach(([x0, x1], idx) => {
    const topL = Math.max(archTopY(x0), 430);
    const topR = Math.max(archTopY(x1), 430);
    // Clip right edge to outer ogive
    const pts: [number, number][] = [];
    const steps = 16;
    // Left edge going up from 950 to topL
    for (let i = 0; i <= steps; i++) {
      const y = 950 - (950 - topL) * (i / steps);
      const ox = outerX(y) - 3;
      if (x0 < ox) pts.push([x0, y]);
    }
    // Right edge going down from topR to 950
    for (let i = 0; i <= steps; i++) {
      const y = topR + (950 - topR) * (i / steps);
      const ox = outerX(y) - 3;
      const rx = Math.min(x1, ox);
      if (rx > x0 + 2) pts.push([rx, y]);
    }
    if (pts.length >= 4) {
      const d =
        `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} ` +
        pts
          .slice(1)
          .map((p) => `L ${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
          .join(' ') +
        ' Z';
      parts.push(`<path id="lattice-bar-${idx}" d="${d}" fill="#d81b7a" />`);
    }
  });

  // Diamond star cutouts (white punches rendered cleanly on the right side of x=300)
  const diamonds: [number, number, number, number][] = [
    [322, 560, 18, 30],
    [322, 875, 20, 32],
    [380, 645, 24, 34],
    [380, 795, 24, 34],
    [464, 715, 24, 34],
  ];
  diamonds.forEach(([cx, cy, rx, ry], i) => {
    // Outer white diamond star frame + inner pink diamond core
    const outerD = `M ${cx} ${cy - ry} Q ${cx + rx * 0.25} ${cy - ry * 0.25} ${cx + rx} ${cy} Q ${cx + rx * 0.25} ${cy + ry * 0.25} ${cx} ${cy + ry} Q ${cx - rx * 0.25} ${cy + ry * 0.25} ${cx - rx} ${cy} Q ${cx - rx * 0.25} ${cy - ry * 0.25} ${cx} ${cy - ry} Z`;
    const innerD = `M ${cx} ${cy - ry * 0.45} L ${cx + rx * 0.45} ${cy} L ${cx} ${cy + ry * 0.45} L ${cx - rx * 0.45} ${cy} Z`;
    parts.push(`<path id="diamond-frame-${i}" d="${outerD}" fill="#ffffff" />`);
    parts.push(`<path id="diamond-core-${i}" d="${innerD}" fill="#d81b7a" />`);
  });

  // 2. Sweeping Mid-Hull Oval Medallion & Crescent Collar
  parts.push(`
    <path id="mid-crescent" fill="#d81b7a" d="
      M 322 395
      C 332 480 390 568 486 588
      C 492 535 486 472 468 422
      C 452 468 410 492 368 470
      C 340 454 328 426 322 395 Z
    "/>
  `);
  parts.push(`
    <path id="mid-oval-outer" fill="#d81b7a" d="
      M 358 340
      C 394 328 438 366 452 414
      C 464 456 444 484 408 476
      C 372 468 338 422 332 376
      C 328 352 340 344 358 340 Z
    "/>
  `);
  parts.push(`
    <path id="mid-oval-ring" fill="none" stroke="#ffffff" stroke-width="5.5" d="
      M 362 350
      C 392 340 428 372 440 412
      C 450 448 434 470 406 464
      C 376 458 348 418 344 380
      C 340 360 348 354 362 350 Z
    "/>
  `);
  parts.push(`
    <line x1="364" y1="348" x2="424" y2="464" stroke="#ffffff" stroke-width="4.5" />
    <ellipse cx="394" cy="406" rx="14" ry="22" transform="rotate(-24 394 406)" fill="#d81b7a" stroke="#ffffff" stroke-width="4" />
    <circle cx="394" cy="406" r="5" fill="#ffffff" />
  `);

  // Secondary shoulder oval above mid-medallion
  parts.push(`
    <ellipse cx="436" cy="342" rx="22" ry="42" transform="rotate(-20 436 342)" fill="#d81b7a" />
    <ellipse cx="436" cy="342" rx="13" ry="26" transform="rotate(-20 436 342)" fill="none" stroke="#ffffff" stroke-width="4" />
    <ellipse cx="436" cy="342" rx="5" ry="10" transform="rotate(-20 436 342)" fill="#ffffff" />
  `);

  // 3. Upper Prow Koru Ribbing & Spirals
  parts.push(`
    <path id="prow-collar-spine" fill="#d81b7a" d="
      M 306 72
      C 322 86 356 122 384 176
      C 406 218 422 256 426 292
      C 402 316 368 326 338 318
      C 320 314 310 300 306 286
      Z
    "/>
  `);

  // Curved white kōwhaiwhai rib cuts inside upper prow
  for (let i = 0; i < 7; i++) {
    const y0 = 105 + i * 24;
    const xEnd = Math.min(outerX(y0 + 18) - 10, 340 + i * 13);
    parts.push(`
      <path d="M 314 ${y0} Q ${(314 + xEnd) / 2} ${y0 + 14} ${xEnd.toFixed(1)} ${y0 + 6}" fill="none" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" />
    `);
  }

  // Koru spiral medallions at upper brow & lower prow cheek
  const spirals: [number, number, number][] = [
    [354, 134, 18],
    [358, 286, 26],
    [408, 256, 20],
  ];
  spirals.forEach(([sx, sy, sr], idx) => {
    parts.push(`<circle id="koru-bg-${idx}" cx="${sx}" cy="${sy}" r="${sr}" fill="#d81b7a" stroke="#ffffff" stroke-width="3.5" />`);
    // Archimedean spiral stroke inside
    const pts: string[] = [];
    for (let k = 0; k <= 28; k++) {
      const a = (k / 28) * Math.PI * 3.8;
      const r = (sr * 0.78) * (1 - k / 32);
      const px = sx + Math.cos(a) * r;
      const py = sy + Math.sin(a) * r;
      pts.push(`${k === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    parts.push(`<path id="koru-spiral-${idx}" d="${pts.join(' ')}" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" />`);
  });

  // Outer brow fringe band hugging the prow contour
  parts.push(`
    <path id="prow-tip-cap" fill="#d81b7a" d="
      M 304 52
      C 324 72 346 98 364 128
      L 348 134
      C 334 108 318 88 304 72 Z
    "/>
  `);

  return parts.join('\n');
}

const RIGHT_HALF_PATHS = buildRightHalfArtPaths();

export const SAMPLE_FULL_ARTWORK_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1000" viewBox="0 0 600 1000">
  <g id="right-half">
    ${RIGHT_HALF_PATHS}
  </g>
  <g id="left-half" transform="translate(600, 0) scale(-1, 1)">
    ${RIGHT_HALF_PATHS}
  </g>
</svg>`;

export const SAMPLE_HALF_ARTWORK_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="260" height="1000" viewBox="298 40 240 920">
  <g id="right-half-only">
    ${RIGHT_HALF_PATHS}
  </g>
</svg>`;
