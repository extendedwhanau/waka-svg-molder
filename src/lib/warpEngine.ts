import {
  BBox,
  CubicSegment,
  ExportSettings,
  NetModel,
  PanelProfile,
  ParsedSvg,
  SourceEnvelope,
  SubPath,
  Vec2,
  VectorShape,
  WarpSettings,
  WarpedResult,
} from './types';
import { computeSubPathBBox, evalCubic, subPathsToPathD } from './svgParser';
import {
  createInsetPanelProfile,
  findVForArcFraction,
  getSvgUnitsPerMm,
  samplePanelAtV,
} from './netAnalyzer';

const ENV_SAMPLES = 256;

function sampleEnvelopeAtV(env: SourceEnvelope, vIn: number): { leftOuterX: number; rightOuterX: number } {
  const v = Math.max(0, Math.min(1, vIn));
  const f = v * env.sampleCount;
  const i0 = Math.min(env.sampleCount - 1, Math.floor(f));
  const i1 = i0 + 1;
  const t = f - i0;
  return {
    leftOuterX: env.leftOuterX[i0] + (env.leftOuterX[i1] - env.leftOuterX[i0]) * t,
    rightOuterX: env.rightOuterX[i0] + (env.rightOuterX[i1] - env.rightOuterX[i0]) * t,
  };
}

/**
 * Computes a smooth outer convex hull boundary from v=0 (base) to v=1 (tip)
 * for points with (v, distFromCenter >= 0). Bridges cleanly over negative-space cutouts!
 */
function buildMonotoneOuterEnvelope(binMaxDist: number[], fallbackBaseDist: number): number[] {
  const n = binMaxDist.length - 1;
  // Collect valid points (v, d)
  const pts: { v: number; d: number }[] = [];
  for (let i = 0; i <= n; i++) {
    if (binMaxDist[i] > 0) {
      pts.push({ v: i / n, d: binMaxDist[i] });
    }
  }
  if (pts.length < 2) {
    return new Array(n + 1).fill(Math.max(1, fallbackBaseDist));
  }

  // Ensure endpoints v=0 and v=1 are anchored cleanly
  const firstD = Math.max(pts[0].d, pts[Math.min(3, pts.length - 1)].d);
  if (pts[0].v > 0) pts.unshift({ v: 0, d: firstD });
  const lastPt = pts[pts.length - 1];
  if (lastPt.v < 1) pts.push({ v: 1, d: Math.min(lastPt.d, fallbackBaseDist * 0.04) });

  // Upper convex hull of (v, d) where d >= 0: cross((b-a), (c-b)) >= 0 means left turn (concave), pop!
  const hull: { v: number; d: number }[] = [];
  for (const p of pts) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      const cross = (b.v - a.v) * (p.d - b.d) - (b.d - a.d) * (p.v - b.v);
      if (cross >= 0) {
        hull.pop();
      } else {
        break;
      }
    }
    hull.push(p);
  }

  // Evaluate hull linearly across [0..n]
  const out = new Array(n + 1).fill(0);
  let hIdx = 0;
  for (let i = 0; i <= n; i++) {
    const v = i / n;
    while (hIdx + 1 < hull.length - 1 && hull[hIdx + 1].v < v) {
      hIdx++;
    }
    const a = hull[hIdx];
    const b = hull[Math.min(hIdx + 1, hull.length - 1)];
    const span = b.v - a.v;
    const t = span > 1e-8 ? Math.max(0, Math.min(1, (v - a.v) / span)) : 0;
    out[i] = Math.max(fallbackBaseDist * 0.015, a.d + (b.d - a.d) * t);
  }

  // Gentle 3-tap smoothing pass to remove sharp polygon corners in the hull
  const smooth = out.slice();
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < n; i++) {
      smooth[i] = 0.25 * out[i - 1] + 0.5 * out[i] + 0.25 * out[i + 1];
    }
    for (let i = 1; i < n; i++) out[i] = smooth[i];
  }

  return out;
}

export function computeSourceEnvelope(
  artSvg: ParsedSvg,
  net: NetModel,
  settings: WarpSettings
): SourceEnvelope {
  const b = artSvg.contentBBox;
  const artW = b.width || 1;
  const artH = b.height || 1;

  // Determine vertical orientation (v=0 is base, v=1 is tip)
  const artTipAtTop = !settings.flipArtVertical;
  const baseY = artTipAtTop ? b.maxY : b.minY;
  const tipY = artTipAtTop ? b.minY : b.maxY;

  // Determine vertical centerline X
  let centerX: number;
  if (settings.sourceSplitMode === 'right-half-mirror') {
    centerX = b.minX + settings.centerlineOffset * artW;
  } else if (settings.sourceSplitMode === 'left-half-mirror') {
    centerX = b.maxX + settings.centerlineOffset * artW;
  } else {
    centerX = (b.minX + b.maxX) * 0.5 + settings.centerlineOffset * artW;
  }

  const maxLeftDist = Math.max(1e-3, centerX - b.minX);
  const maxRightDist = Math.max(1e-3, b.maxX - centerX);

  const leftBins = new Array(ENV_SAMPLES + 1).fill(0);
  const rightBins = new Array(ENV_SAMPLES + 1).fill(0);

  if (settings.envelopeMode === 'auto-convex') {
    for (const sh of artSvg.shapes) {
      for (const sp of sh.subpaths) {
        for (const seg of sp.segments) {
          for (let k = 0; k <= 8; k++) {
            const pt = evalCubic(seg, k / 8);
            const v = (pt.y - baseY) / (tipY - baseY || 1);
            const idx = Math.max(0, Math.min(ENV_SAMPLES, Math.round(v * ENV_SAMPLES)));
            if (pt.x >= centerX) {
              const d = pt.x - centerX;
              if (d > rightBins[idx]) rightBins[idx] = d;
            }
            if (pt.x <= centerX) {
              const d = centerX - pt.x;
              if (d > leftBins[idx]) leftBins[idx] = d;
            }
          }
        }
      }
    }
  }

  let leftDist: number[];
  let rightDist: number[];

  if (settings.envelopeMode === 'auto-convex') {
    leftDist = buildMonotoneOuterEnvelope(leftBins, maxLeftDist);
    rightDist = buildMonotoneOuterEnvelope(rightBins, maxRightDist);
    // For symmetric full artwork, symmetrize tiny asymmetries so left & right match cleanly
    if (settings.sourceSplitMode === 'full-split') {
      const sym = leftDist.map((ld, i) => Math.max(ld, rightDist[i]));
      leftDist = sym;
      rightDist = sym.slice();
    }
  } else if (settings.envelopeMode === 'match-net-outer') {
    const rBaseW = Math.max(1e-3, Math.abs(net.rightPanel.xOuter[0] - net.rightPanel.xInner[0]));
    const lBaseW = Math.max(1e-3, Math.abs(net.leftPanel.xOuter[0] - net.leftPanel.xInner[0]));
    leftDist = new Array(ENV_SAMPLES + 1);
    rightDist = new Array(ENV_SAMPLES + 1);
    for (let i = 0; i <= ENV_SAMPLES; i++) {
      const v = i / ENV_SAMPLES;
      const rp = samplePanelAtV(net.rightPanel, v);
      const lp = samplePanelAtV(net.leftPanel, v);
      const rRatio = Math.max(0.015, Math.abs(rp.xOuter - rp.xInner) / rBaseW);
      const lRatio = Math.max(0.015, Math.abs(lp.xOuter - lp.xInner) / lBaseW);
      rightDist[i] = maxRightDist * rRatio;
      leftDist[i] = maxLeftDist * lRatio;
    }
  } else if (settings.envelopeMode === 'custom-ogive') {
    const power = Math.max(0.4, Math.min(4.0, settings.ogivePower));
    leftDist = new Array(ENV_SAMPLES + 1);
    rightDist = new Array(ENV_SAMPLES + 1);
    for (let i = 0; i <= ENV_SAMPLES; i++) {
      const v = i / ENV_SAMPLES;
      const ratio = Math.max(0.015, 1 - Math.pow(v, power));
      leftDist[i] = maxLeftDist * ratio;
      rightDist[i] = maxRightDist * ratio;
    }
  } else {
    // bounding-box (rectangular)
    leftDist = new Array(ENV_SAMPLES + 1).fill(maxLeftDist);
    rightDist = new Array(ENV_SAMPLES + 1).fill(maxRightDist);
  }

  const yValues = new Array(ENV_SAMPLES + 1);
  const leftOuterX = new Array(ENV_SAMPLES + 1);
  const rightOuterX = new Array(ENV_SAMPLES + 1);
  for (let i = 0; i <= ENV_SAMPLES; i++) {
    const v = i / ENV_SAMPLES;
    yValues[i] = baseY + (tipY - baseY) * v;
    leftOuterX[i] = centerX - leftDist[i];
    rightOuterX[i] = centerX + rightDist[i];
  }

  return {
    sampleCount: ENV_SAMPLES,
    minY: baseY,
    maxY: tipY,
    centerX,
    leftOuterX,
    rightOuterX,
    leftWidth: leftDist,
    rightWidth: rightDist,
    yValues,
  };
}

/** Sutherland-Hodgman clip a polygon against x >= axisX (keepRight=true) or x <= axisX (keepRight=false) */
function clipPolygonHalfPlane(poly: Vec2[], axisX: number, keepRight: boolean): Vec2[] {
  if (poly.length < 3) return [];
  const inside = (p: Vec2) => (keepRight ? p.x >= axisX - 1e-6 : p.x <= axisX + 1e-6);
  const intersect = (a: Vec2, b: Vec2): Vec2 => {
    const dx = b.x - a.x;
    if (Math.abs(dx) < 1e-9) return { x: axisX, y: a.y };
    const t = (axisX - a.x) / dx;
    return { x: axisX, y: a.y + t * (b.y - a.y) };
  };

  const output: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const currIn = inside(curr);
    const prevIn = inside(prev);
    if (currIn) {
      if (!prevIn) output.push(intersect(prev, curr));
      output.push(curr);
    } else if (prevIn) {
      output.push(intersect(prev, curr));
    }
  }
  return output;
}

function polylineToCubicSegments(pts: Vec2[], closed: boolean): CubicSegment[] {
  const segs: CubicSegment[] = [];
  const count = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-4) continue;
    segs.push({
      p0: { ...a },
      p1: { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
      p2: { x: a.x + (2 * (b.x - a.x)) / 3, y: a.y + (2 * (b.y - a.y)) / 3 },
      p3: { ...b },
    });
  }
  return segs;
}

/** Clip a subpath to left or right of centerX; preserves exact cubics when not straddling */
function clipSubPathToSide(sp: SubPath, centerX: number, keepRight: boolean): SubPath[] {
  const b = computeSubPathBBox([sp]);
  const tol = 0.05;
  if (keepRight) {
    if (b.maxX <= centerX + tol) return [];
    if (b.minX >= centerX - tol) return [sp];
  } else {
    if (b.minX >= centerX - tol) return [];
    if (b.maxX <= centerX + tol) return [sp];
  }

  // Straddles centerline — sample finely & clip cleanly
  if (sp.closed) {
    const poly: Vec2[] = [];
    for (const seg of sp.segments) {
      for (let i = 0; i < 10; i++) {
        poly.push(evalCubic(seg, i / 10));
      }
    }
    const clipped = clipPolygonHalfPlane(poly, centerX, keepRight);
    if (clipped.length < 3) return [];
    const segs = polylineToCubicSegments(clipped, true);
    return segs.length > 0 ? [{ segments: segs, closed: true }] : [];
  } else {
    // Open path: split into runs on the desired side
    const pts: Vec2[] = [];
    sp.segments.forEach((seg, idx) => {
      const startI = idx === 0 ? 0 : 1;
      for (let i = startI; i <= 8; i++) pts.push(evalCubic(seg, i / 8));
    });
    const out: SubPath[] = [];
    let run: Vec2[] = [];
    const isIn = (p: Vec2) => (keepRight ? p.x >= centerX : p.x <= centerX);
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      if (i > 0) {
        const prev = pts[i - 1];
        if (isIn(prev) !== isIn(curr)) {
          const t = (centerX - prev.x) / (curr.x - prev.x || 1);
          const inter = { x: centerX, y: prev.y + t * (curr.y - prev.y) };
          if (isIn(prev)) {
            run.push(inter);
            if (run.length >= 2) out.push({ segments: polylineToCubicSegments(run, false), closed: false });
            run = [];
          } else {
            run = [inter];
          }
        }
      }
      if (isIn(curr)) run.push(curr);
    }
    if (run.length >= 2) out.push({ segments: polylineToCubicSegments(run, false), closed: false });
    return out;
  }
}

/** De Casteljau split of cubic Bezier at t=0.5 */
function splitCubicMid(seg: CubicSegment): [CubicSegment, CubicSegment] {
  const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
  const p01 = mid(seg.p0, seg.p1);
  const p12 = mid(seg.p1, seg.p2);
  const p23 = mid(seg.p2, seg.p3);
  const p012 = mid(p01, p12);
  const p123 = mid(p12, p23);
  const p0123 = mid(p012, p123);
  return [
    { p0: seg.p0, p1: p01, p2: p012, p3: p0123 },
    { p0: p0123, p1: p123, p2: p23, p3: seg.p3 },
  ];
}

type WarpFn = (p: Vec2) => Vec2;

function createPanelWarpFn(
  panel: PanelProfile,
  env: SourceEnvelope,
  sourceSide: 'left' | 'right' | 'full',
  settings: WarpSettings,
  flipHorizontalInPanel: boolean
): WarpFn {
  const ySpan = env.maxY - env.minY || 1;
  const uBias = Math.max(0.35, Math.min(3.0, settings.uBias));
  const vStart = settings.bottomInset;
  const vEnd = 1 - settings.topInset;
  const vRange = Math.max(0.05, vEnd - vStart);

  return (p: Vec2): Vec2 => {
    const vRaw = (p.y - env.minY) / ySpan;
    const vClamped = Math.max(0, Math.min(1, vRaw));
    const { leftOuterX, rightOuterX } = sampleEnvelopeAtV(env, vClamped);

    // Normalized u in [0..1] from source inner seam (0) to source outer edge (1)
    let uRaw: number;
    if (sourceSide === 'right') {
      const denom = Math.max(1e-3, rightOuterX - env.centerX);
      uRaw = (p.x - env.centerX) / denom;
    } else if (sourceSide === 'left') {
      const denom = Math.max(1e-3, env.centerX - leftOuterX);
      uRaw = (env.centerX - p.x) / denom;
    } else {
      // Full artwork mapped across the entire panel
      const denom = Math.max(1e-3, rightOuterX - leftOuterX);
      uRaw = (p.x - leftOuterX) / denom;
    }

    if (flipHorizontalInPanel) {
      uRaw = 1 - uRaw;
    }

    // Apply smooth uBias preserving sign outside [0..1]
    let uBiased: number;
    if (uRaw <= 0) uBiased = uRaw;
    else if (uRaw >= 1) uBiased = uRaw;
    else uBiased = Math.pow(uRaw, uBias);

    // Apply inner/outer margin insets
    const uMapped = settings.innerInset + uBiased * (1 - settings.innerInset - settings.outerInset);

    // Apply vertical inset
    const vBase = vStart + vRaw * vRange;

    // Map v according to mappingMode
    let vNet: number;
    if (settings.mappingMode === 'arc-length') {
      vNet = findVForArcFraction(panel.innerArc, panel.totalInnerArc, vBase);
    } else if (settings.mappingMode === 'coons-geodesic') {
      const vIn = findVForArcFraction(panel.innerArc, panel.totalInnerArc, vBase);
      const vOut = findVForArcFraction(panel.outerArc, panel.totalOuterArc, vBase);
      const uClamp = Math.max(0, Math.min(1, uMapped));
      vNet = vIn + (vOut - vIn) * uClamp;
    } else {
      vNet = vBase;
    }

    const clampedVNet = Math.max(0, Math.min(1, vNet));
    const sample = samplePanelAtV(panel, clampedVNet);
    const x = sample.xInner + uMapped * (sample.xOuter - sample.xInner);
    // Allow tiny extrapolation in Y if source extends slightly past envelope
    const y = sample.y + (vNet - clampedVNet) * (panel.tipPoint.y - panel.baseInnerPoint.y);
    return { x, y };
  };
}

/** Warp a cubic Bezier via adaptive de Casteljau + Jacobian tangent mapping */
function warpCubicAdaptive(
  seg: CubicSegment,
  warp: WarpFn,
  tolerance: number,
  depth = 0,
  maxDepth = 6
): CubicSegment[] {
  const eps = 0.05;
  const jacobian = (p: Vec2) => {
    const wx1 = warp({ x: p.x + eps, y: p.y });
    const wx0 = warp({ x: p.x - eps, y: p.y });
    const wy1 = warp({ x: p.x, y: p.y + eps });
    const wy0 = warp({ x: p.x, y: p.y - eps });
    const inv = 1 / (2 * eps);
    return {
      a: (wx1.x - wx0.x) * inv,
      b: (wx1.y - wx0.y) * inv,
      c: (wy1.x - wy0.x) * inv,
      d: (wy1.y - wy0.y) * inv,
    };
  };

  const q0 = warp(seg.p0);
  const q3 = warp(seg.p3);
  const j0 = jacobian(seg.p0);
  const j3 = jacobian(seg.p3);

  const d0x = seg.p1.x - seg.p0.x;
  const d0y = seg.p1.y - seg.p0.y;
  const d3x = seg.p2.x - seg.p3.x;
  const d3y = seg.p2.y - seg.p3.y;

  const candidate: CubicSegment = {
    p0: q0,
    p1: { x: q0.x + j0.a * d0x + j0.c * d0y, y: q0.y + j0.b * d0x + j0.d * d0y },
    p2: { x: q3.x + j3.a * d3x + j3.c * d3y, y: q3.y + j3.b * d3x + j3.d * d3y },
    p3: q3,
  };

  if (depth >= maxDepth) {
    return [candidate];
  }

  // Check geometric deviation at t = 0.25, 0.5, 0.75
  let maxErr = 0;
  for (const t of [0.25, 0.5, 0.75]) {
    const truePt = warp(evalCubic(seg, t));
    const approxPt = evalCubic(candidate, t);
    const err = Math.hypot(truePt.x - approxPt.x, truePt.y - approxPt.y);
    if (err > maxErr) maxErr = err;
  }

  // Also force split if chord is very long relative to vertical curvature
  const chordLen = Math.hypot(q3.x - q0.x, q3.y - q0.y);
  if (maxErr > tolerance || (depth === 0 && chordLen > 120)) {
    const [leftSeg, rightSeg] = splitCubicMid(seg);
    return [
      ...warpCubicAdaptive(leftSeg, warp, tolerance, depth + 1, maxDepth),
      ...warpCubicAdaptive(rightSeg, warp, tolerance, depth + 1, maxDepth),
    ];
  }

  return [candidate];
}

function warpShapesWithFn(
  shapes: VectorShape[],
  warp: WarpFn,
  tolerance: number,
  clipConfig?: { centerX: number; keepRight: boolean }
): { warped: VectorShape[]; inSegs: number; outSegs: number } {
  const warped: VectorShape[] = [];
  let inSegs = 0;
  let outSegs = 0;

  for (const shape of shapes) {
    const outSubPaths: SubPath[] = [];
    for (const sp of shape.subpaths) {
      const prepared = clipConfig
        ? clipSubPathToSide(sp, clipConfig.centerX, clipConfig.keepRight)
        : [sp];

      for (const psp of prepared) {
        inSegs += psp.segments.length;
        const warpedSegs: CubicSegment[] = [];
        for (const seg of psp.segments) {
          const wSegs = warpCubicAdaptive(seg, warp, tolerance);
          warpedSegs.push(...wSegs);
        }
        outSegs += warpedSegs.length;
        if (warpedSegs.length > 0) {
          outSubPaths.push({ segments: warpedSegs, closed: psp.closed });
        }
      }
    }
    if (outSubPaths.length > 0) {
      warped.push({
        id: shape.id,
        subpaths: outSubPaths,
        style: { ...shape.style },
      });
    }
  }

  return { warped, inSegs, outSegs };
}

export function warpArtworkToNet(
  artSvg: ParsedSvg,
  net: NetModel,
  settings: WarpSettings,
  exportSettings: ExportSettings
): WarpedResult {
  const t0 = performance.now();
  const unitsPerMm = getSvgUnitsPerMm(net, exportSettings.physicalHeight, exportSettings.unit);
  const insetSvgUnits = Math.max(0, settings.insetMarginMm) * unitsPerMm;
  const dInner = settings.insetSkipKeelSeam ? 0 : insetSvgUnits;
  const dOuter = insetSvgUnits;
  const dBottom = insetSvgUnits;

  const insetLeftPanel = createInsetPanelProfile(net.leftPanel, dInner, dOuter, dBottom);
  const insetRightPanel = createInsetPanelProfile(net.rightPanel, dInner, dOuter, dBottom);

  const env = computeSourceEnvelope(artSvg, net, settings);
  const tol = Math.max(0.05, Math.min(3.0, settings.curveTolerance));

  let leftRes: { warped: VectorShape[]; inSegs: number; outSegs: number };
  let rightRes: { warped: VectorShape[]; inSegs: number; outSegs: number };

  if (settings.sourceSplitMode === 'full-split') {
    const leftWarp = createPanelWarpFn(insetLeftPanel, env, 'left', settings, false);
    const rightWarp = createPanelWarpFn(insetRightPanel, env, 'right', settings, false);
    leftRes = warpShapesWithFn(artSvg.shapes, leftWarp, tol, { centerX: env.centerX, keepRight: false });
    rightRes = warpShapesWithFn(artSvg.shapes, rightWarp, tol, { centerX: env.centerX, keepRight: true });
  } else if (settings.sourceSplitMode === 'right-half-mirror') {
    const leftWarp = createPanelWarpFn(insetLeftPanel, env, 'right', settings, false);
    const rightWarp = createPanelWarpFn(insetRightPanel, env, 'right', settings, false);
    const clip = settings.centerlineOffset > 0.0001 ? { centerX: env.centerX, keepRight: true } : undefined;
    leftRes = warpShapesWithFn(artSvg.shapes, leftWarp, tol, clip);
    rightRes = warpShapesWithFn(artSvg.shapes, rightWarp, tol, clip);
  } else if (settings.sourceSplitMode === 'left-half-mirror') {
    const leftWarp = createPanelWarpFn(insetLeftPanel, env, 'left', settings, false);
    const rightWarp = createPanelWarpFn(insetRightPanel, env, 'left', settings, false);
    const clip = settings.centerlineOffset < -0.0001 ? { centerX: env.centerX, keepRight: false } : undefined;
    leftRes = warpShapesWithFn(artSvg.shapes, leftWarp, tol, clip);
    rightRes = warpShapesWithFn(artSvg.shapes, rightWarp, tol, clip);
  } else {
    // full-each-mirrored
    const leftWarp = createPanelWarpFn(insetLeftPanel, env, 'full', settings, settings.mirrorLeftPanel);
    const rightWarp = createPanelWarpFn(insetRightPanel, env, 'full', settings, false);
    leftRes = warpShapesWithFn(artSvg.shapes, leftWarp, tol);
    rightRes = warpShapesWithFn(artSvg.shapes, rightWarp, tol);
  }

  const computeMs = performance.now() - t0;

  return {
    leftShapes: leftRes.warped,
    rightShapes: rightRes.warped,
    sourceEnvelope: env,
    insetLeftPanel,
    insetRightPanel,
    insetSvgUnits,
    stats: {
      inputSegments: leftRes.inSegs + rightRes.inSegs,
      outputSegments: leftRes.outSegs + rightRes.outSegs,
      leftPaths: leftRes.warped.length,
      rightPaths: rightRes.warped.length,
      computeMs,
    },
  };
}

/** Build a clean SVG document string for preview, texture baking, or vinyl cutter export */
export function serializeWarpedSvg(
  net: NetModel,
  warped: WarpedResult,
  exportSettings: ExportSettings,
  options: {
    forTextureBake?: boolean;
    hullFillColor?: string;
    vinylColorOverride?: string;
  } = {}
): string {
  const pad = Math.max(net.bbox.width, net.bbox.height) * (options.forTextureBake ? 0 : 0.03);
  let vb: BBox;

  if (exportSettings.panels === 'left' && !options.forTextureBake) {
    vb = {
      minX: net.leftPanel.bbox.minX - pad,
      minY: net.leftPanel.bbox.minY - pad,
      maxX: net.leftPanel.bbox.maxX + pad,
      maxY: net.leftPanel.bbox.maxY + pad,
      width: net.leftPanel.bbox.width + pad * 2,
      height: net.leftPanel.bbox.height + pad * 2,
    };
  } else if (exportSettings.panels === 'right' && !options.forTextureBake) {
    vb = {
      minX: net.rightPanel.bbox.minX - pad,
      minY: net.rightPanel.bbox.minY - pad,
      maxX: net.rightPanel.bbox.maxX + pad,
      maxY: net.rightPanel.bbox.maxY + pad,
      width: net.rightPanel.bbox.width + pad * 2,
      height: net.rightPanel.bbox.height + pad * 2,
    };
  } else {
    vb = {
      minX: net.bbox.minX - pad,
      minY: net.bbox.minY - pad,
      maxX: net.bbox.maxX + pad,
      maxY: net.bbox.maxY + pad,
      width: net.bbox.width + pad * 2,
      height: net.bbox.height + pad * 2,
    };
  }

  const aspect = vb.width / (vb.height || 1);
  const physH = Math.max(1, exportSettings.physicalHeight);
  const physW = physH * aspect;
  const unit = exportSettings.unit;

  // Convert desired stroke width in mm to SVG viewBox units
  const unitsPerMm =
    unit === 'mm'
      ? vb.height / physH
      : unit === 'cm'
      ? vb.height / (physH * 10)
      : unit === 'in'
      ? vb.height / (physH * 25.4)
      : 1;
  const cutStrokeViewBox = Math.max(0.15, exportSettings.cutStrokeWidthMm * unitsPerMm);

  const isCutMode = !options.forTextureBake && exportSettings.style === 'vinyl-cutcontour';

  const renderShapes = (shapes: VectorShape[]) =>
    shapes
      .map((sh) => {
        const d = subPathsToPathD(sh.subpaths, 2);
        if (!d) return '';
        if (isCutMode) {
          return `    <path d="${d}" fill="none" stroke="${exportSettings.cutStrokeColor}" stroke-width="${cutStrokeViewBox.toFixed(3)}" fill-rule="${sh.style.fillRule}" />`;
        }
        const fill =
          options.vinylColorOverride &&
          sh.style.fill !== 'none' &&
          sh.style.fill !== 'transparent'
            ? options.vinylColorOverride
            : sh.style.fill;
        const stroke =
          options.vinylColorOverride &&
          sh.style.stroke !== 'none' &&
          sh.style.stroke !== 'transparent'
            ? options.vinylColorOverride
            : sh.style.stroke;
        const attrs = [
          `d="${d}"`,
          `fill="${fill}"`,
          `fill-rule="${sh.style.fillRule}"`,
          stroke !== 'none' ? `stroke="${stroke}" stroke-width="${sh.style.strokeWidth}"` : 'stroke="none"',
          sh.style.opacity < 1 ? `opacity="${sh.style.opacity.toFixed(3)}"` : '',
        ]
          .filter(Boolean)
          .join(' ');
        return `    <path ${attrs} />`;
      })
      .filter(Boolean)
      .join('\n');

  const leftNetD = subPathsToPathD([net.leftPanel.subpath], 2);
  const rightNetD = subPathsToPathD([net.rightPanel.subpath], 2);

  const includeLeft = options.forTextureBake || exportSettings.panels === 'both' || exportSettings.panels === 'left';
  const includeRight = options.forTextureBake || exportSettings.panels === 'both' || exportSettings.panels === 'right';

  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${physW.toFixed(2)}${unit}" height="${physH.toFixed(2)}${unit}" viewBox="${vb.minX.toFixed(2)} ${vb.minY.toFixed(2)} ${vb.width.toFixed(2)} ${vb.height.toFixed(2)}">`
  );
  lines.push(`  <!-- Generated by Waka Net SVG Molder — True Vector Cubic Bezier Warp -->`);

  if (options.forTextureBake) {
    lines.push(
      `  <rect x="${vb.minX.toFixed(2)}" y="${vb.minY.toFixed(2)}" width="${vb.width.toFixed(2)}" height="${vb.height.toFixed(2)}" fill="${options.hullFillColor || '#15171c'}" />`
    );
  }

  // Optional net outline layer
  if (exportSettings.includeNetOutline && !options.forTextureBake) {
    lines.push(`  <g id="fabricator-net-outline" fill="none" stroke="#111827" stroke-width="${Math.max(0.4, cutStrokeViewBox * 1.4).toFixed(3)}">`);
    if (includeLeft) lines.push(`    <path id="net-panel-left" d="${leftNetD}" />`);
    if (includeRight) lines.push(`    <path id="net-panel-right" d="${rightNetD}" />`);
    lines.push(`  </g>`);
  }

  // Optional physical inset margin guide layer (e.g. 15mm inset inside fabricator net)
  if (exportSettings.includeMarginGuide && !options.forTextureBake && warped.insetSvgUnits > 0.01) {
    const leftInsetD = subPathsToPathD([warped.insetLeftPanel.subpath], 2);
    const rightInsetD = subPathsToPathD([warped.insetRightPanel.subpath], 2);
    lines.push(`  <g id="inset-margin-guide" fill="none" stroke="#10b981" stroke-dasharray="6 4" stroke-width="${Math.max(0.3, cutStrokeViewBox).toFixed(3)}">`);
    if (includeLeft) lines.push(`    <path id="inset-margin-left" d="${leftInsetD}" />`);
    if (includeRight) lines.push(`    <path id="inset-margin-right" d="${rightInsetD}" />`);
    lines.push(`  </g>`);
  }

  // Warped artwork layers
  if (includeLeft) {
    lines.push(`  <g id="left-panel-vinyl">`);
    lines.push(renderShapes(warped.leftShapes));
    lines.push(`  </g>`);
  }
  if (includeRight) {
    lines.push(`  <g id="right-panel-vinyl">`);
    lines.push(renderShapes(warped.rightShapes));
    lines.push(`  </g>`);
  }

  // Optional vinyl installer registration crosshairs
  if (exportSettings.includeRegistrationMarks && !options.forTextureBake) {
    const r = Math.max(net.bbox.width, net.bbox.height) * 0.012;
    const sw = Math.max(0.3, cutStrokeViewBox);
    const marks: Vec2[] = [];
    if (includeLeft) {
      marks.push(net.leftPanel.baseInnerPoint, net.leftPanel.baseOuterPoint, net.leftPanel.tipPoint);
    }
    if (includeRight) {
      marks.push(net.rightPanel.baseInnerPoint, net.rightPanel.baseOuterPoint, net.rightPanel.tipPoint);
    }
    lines.push(`  <g id="registration-marks" fill="none" stroke="#00a8e8" stroke-width="${sw.toFixed(3)}">`);
    marks.forEach((m, idx) => {
      lines.push(
        `    <g id="reg-${idx}"><circle cx="${m.x.toFixed(2)}" cy="${m.y.toFixed(2)}" r="${(r * 0.6).toFixed(2)}" /><line x1="${(m.x - r).toFixed(2)}" y1="${m.y.toFixed(2)}" x2="${(m.x + r).toFixed(2)}" y2="${m.y.toFixed(2)}" /><line x1="${m.x.toFixed(2)}" y1="${(m.y - r).toFixed(2)}" x2="${m.x.toFixed(2)}" y2="${(m.y + r).toFixed(2)}" /></g>`
      );
    });
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

function normalizeToHex(color: string): string | null {
  const c = color.trim().toLowerCase();
  if (!c || c === 'none' || c === 'transparent') return null;
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) {
    return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  }
  const rgb = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) {
    const hex = [rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0'))
      .join('');
    return `#${hex}`;
  }
  const named: Record<string, string> = {
    black: '#000000',
    white: '#ffffff',
    red: '#ff0000',
    pink: '#d81b7a',
    blue: '#0000ff',
    green: '#008000',
    gold: '#c9a227',
    gray: '#808080',
    grey: '#808080',
  };
  return named[c] || null;
}

export function detectPrimaryArtColor(warped: WarpedResult): string {
  const all = [...warped.leftShapes, ...warped.rightShapes];
  for (const sh of all) {
    const fillHex = normalizeToHex(sh.style.fill);
    if (fillHex) return fillHex;
    const strokeHex = normalizeToHex(sh.style.stroke);
    if (strokeHex) return strokeHex;
  }
  return '#d81b7a';
}

