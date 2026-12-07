import { BBox, NetModel, PanelProfile, ParsedSvg, SubPath, Vec2 } from './types';
import { computeSubPathBBox, evalCubic } from './svgParser';

const SAMPLES = 256;

function sampleSubPathPoints(sp: SubPath, stepsPerSeg = 16): Vec2[] {
  const pts: Vec2[] = [];
  if (sp.segments.length === 0) return pts;
  const totalSegs = sp.segments.length;
  const steps = Math.max(stepsPerSeg, Math.ceil(900 / Math.max(1, totalSegs)));
  for (let s = 0; s < totalSegs; s++) {
    const seg = sp.segments[s];
    const startI = s === 0 ? 0 : 1;
    for (let i = startI; i <= steps; i++) {
      pts.push(evalCubic(seg, i / steps));
    }
  }
  return pts;
}

function polygonSignedArea(pts: Vec2[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function scanlineXBounds(pts: Vec2[], y: number): { minX: number; maxX: number } | null {
  let minX = Infinity;
  let maxX = -Infinity;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      const t = (y - a.y) / (b.y - a.y);
      const ix = a.x + t * (b.x - a.x);
      if (ix < minX) minX = ix;
      if (ix > maxX) maxX = ix;
    } else if (Math.abs(a.y - y) < 1e-6 && Math.abs(b.y - y) < 1e-6) {
      if (a.x < minX) minX = a.x;
      if (a.x > maxX) maxX = a.x;
      if (b.x < minX) minX = b.x;
      if (b.x > maxX) maxX = b.x;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, maxX };
}

function mirrorSubPathX(sp: SubPath, axisX: number): SubPath {
  const mx = (p: Vec2): Vec2 => ({ x: 2 * axisX - p.x, y: p.y });
  return {
    closed: sp.closed,
    segments: sp.segments.map((seg) => ({
      p0: mx(seg.p0),
      p1: mx(seg.p1),
      p2: mx(seg.p2),
      p3: mx(seg.p3),
    })),
  };
}

function buildPanelProfile(
  sp: SubPath,
  shapeIndex: number,
  side: 'left' | 'right',
  baseY: number,
  tipY: number,
  swapSeamOuter: boolean
): PanelProfile {
  const pts = sampleSubPathPoints(sp, 18);
  const bbox = computeSubPathBBox([sp]);

  const vValues: number[] = new Array(SAMPLES + 1);
  const yValues: number[] = new Array(SAMPLES + 1);
  const xMinArr: number[] = new Array(SAMPLES + 1);
  const xMaxArr: number[] = new Array(SAMPLES + 1);

  const height = Math.abs(tipY - baseY) || 1;
  const dir = tipY < baseY ? -1 : 1; // -1 when tip is at top (smaller Y)

  // Find actual tip X by averaging vertices closest to tipY
  let tipSumX = 0;
  let tipCount = 0;
  const tipTol = height * 0.004;
  for (const p of pts) {
    if (Math.abs(p.y - tipY) <= tipTol) {
      tipSumX += p.x;
      tipCount++;
    }
  }
  const fallbackTipX = tipCount > 0 ? tipSumX / tipCount : (bbox.minX + bbox.maxX) / 2;

  for (let i = 0; i <= SAMPLES; i++) {
    const v = i / SAMPLES;
    vValues[i] = v;
    const y = baseY + (tipY - baseY) * v;
    yValues[i] = y;

    // Slightly nudge exact endpoints inside the polygon so scanlines always hit
    let queryY = y;
    if (i === 0) queryY = baseY + dir * height * 0.0015;
    else if (i === SAMPLES) queryY = tipY - dir * height * 0.0015;

    const bounds = scanlineXBounds(pts, queryY);
    if (bounds) {
      xMinArr[i] = bounds.minX;
      xMaxArr[i] = bounds.maxX;
    } else if (i === SAMPLES) {
      xMinArr[i] = fallbackTipX;
      xMaxArr[i] = fallbackTipX;
    } else {
      // Fill from nearest valid sample later
      xMinArr[i] = NaN;
      xMaxArr[i] = NaN;
    }
  }

  // Interpolate any missing scanlines (e.g. if panel slightly shorter than sibling panel)
  let firstValid = -1;
  let lastValid = -1;
  for (let i = 0; i <= SAMPLES; i++) {
    if (Number.isFinite(xMinArr[i])) {
      if (firstValid === -1) firstValid = i;
      lastValid = i;
    }
  }
  if (firstValid === -1) {
    for (let i = 0; i <= SAMPLES; i++) {
      xMinArr[i] = bbox.minX;
      xMaxArr[i] = bbox.maxX;
    }
  } else {
    for (let i = 0; i < firstValid; i++) {
      xMinArr[i] = xMinArr[firstValid];
      xMaxArr[i] = xMaxArr[firstValid];
    }
    for (let i = lastValid + 1; i <= SAMPLES; i++) {
      const mid = (xMinArr[lastValid] + xMaxArr[lastValid]) * 0.5;
      xMinArr[i] = mid;
      xMaxArr[i] = mid;
    }
    for (let i = firstValid + 1; i < lastValid; i++) {
      if (!Number.isFinite(xMinArr[i])) {
        let j = i + 1;
        while (j <= lastValid && !Number.isFinite(xMinArr[j])) j++;
        const t = (i - (i - 1)) / (j - (i - 1));
        xMinArr[i] = xMinArr[i - 1] + t * (xMinArr[j] - xMinArr[i - 1]);
        xMaxArr[i] = xMaxArr[i - 1] + t * (xMaxArr[j] - xMaxArr[i - 1]);
      }
    }
  }

  // Collapse tip cleanly if very narrow
  if (xMaxArr[SAMPLES] - xMinArr[SAMPLES] < (bbox.width || 1) * 0.04) {
    const mid = (xMinArr[SAMPLES] + xMaxArr[SAMPLES]) * 0.5;
    xMinArr[SAMPLES] = mid;
    xMaxArr[SAMPLES] = mid;
  }

  // Assign inner (keel seam) vs outer (gunwale)
  const useLeftAsInner = side === 'right' ? !swapSeamOuter : swapSeamOuter;
  const xInner = useLeftAsInner ? xMinArr : xMaxArr;
  const xOuter = useLeftAsInner ? xMaxArr : xMinArr;

  const innerArc: number[] = new Array(SAMPLES + 1).fill(0);
  const outerArc: number[] = new Array(SAMPLES + 1).fill(0);
  for (let i = 1; i <= SAMPLES; i++) {
    innerArc[i] = innerArc[i - 1] + Math.hypot(xInner[i] - xInner[i - 1], yValues[i] - yValues[i - 1]);
    outerArc[i] = outerArc[i - 1] + Math.hypot(xOuter[i] - xOuter[i - 1], yValues[i] - yValues[i - 1]);
  }

  return {
    side,
    shapeIndex,
    subpath: sp,
    bbox,
    sampleCount: SAMPLES,
    vValues,
    yValues,
    xInner,
    xOuter,
    innerArc,
    outerArc,
    totalInnerArc: innerArc[SAMPLES] || 1,
    totalOuterArc: outerArc[SAMPLES] || 1,
    tipPoint: { x: (xInner[SAMPLES] + xOuter[SAMPLES]) * 0.5, y: yValues[SAMPLES] },
    baseInnerPoint: { x: xInner[0], y: yValues[0] },
    baseOuterPoint: { x: xOuter[0], y: yValues[0] },
  };
}

export function analyzeNetSvg(
  parsed: ParsedSvg,
  options: { flipVertical?: boolean; swapSeamOuter?: boolean } = {}
): NetModel {
  interface Candidate {
    sp: SubPath;
    shapeIndex: number;
    area: number;
    bbox: BBox;
    cx: number;
  }

  const candidates: Candidate[] = [];
  parsed.shapes.forEach((shape, shapeIndex) => {
    for (const sp of shape.subpaths) {
      if (sp.segments.length < 2) continue;
      const pts = sampleSubPathPoints(sp, 10);
      const area = Math.abs(polygonSignedArea(pts));
      const bbox = computeSubPathBBox([sp]);
      if (area > 10 && bbox.width > 1 && bbox.height > 1) {
        candidates.push({
          sp,
          shapeIndex,
          area,
          bbox,
          cx: (bbox.minX + bbox.maxX) * 0.5,
        });
      }
    }
  });

  if (candidates.length === 0) {
    throw new Error('No closed panel shapes found in Fabricator Net SVG.');
  }

  // Sort largest area first
  candidates.sort((a, b) => b.area - a.area);

  let leftCand: Candidate;
  let rightCand: Candidate;
  let isSingleMirrored = false;

  if (candidates.length >= 2 && candidates[1].area > candidates[0].area * 0.25) {
    const pair = [candidates[0], candidates[1]].sort((a, b) => a.cx - b.cx);
    leftCand = pair[0];
    rightCand = pair[1];
  } else {
    // Only 1 panel detected — mirror it horizontally across its left edge
    isSingleMirrored = true;
    rightCand = candidates[0];
    const axisX = rightCand.bbox.minX;
    const mirroredSp = mirrorSubPathX(rightCand.sp, axisX);
    const mirroredBBox = computeSubPathBBox([mirroredSp]);
    leftCand = {
      sp: mirroredSp,
      shapeIndex: rightCand.shapeIndex,
      area: rightCand.area,
      bbox: mirroredBBox,
      cx: (mirroredBBox.minX + mirroredBBox.maxX) * 0.5,
    };
  }

  const minY = Math.min(leftCand.bbox.minY, rightCand.bbox.minY);
  const maxY = Math.max(leftCand.bbox.maxY, rightCand.bbox.maxY);
  const height = maxY - minY || 1;

  // Auto-detect whether pointed tip is at top (minY) or bottom (maxY)
  const testPts = sampleSubPathPoints(rightCand.sp, 12);
  const topSlice = scanlineXBounds(testPts, minY + height * 0.08);
  const botSlice = scanlineXBounds(testPts, maxY - height * 0.08);
  const topW = topSlice ? topSlice.maxX - topSlice.minX : 0;
  const botW = botSlice ? botSlice.maxX - botSlice.minX : 0;
  let tipAtTop = topW <= botW;
  if (options.flipVertical) tipAtTop = !tipAtTop;

  const baseY = tipAtTop ? maxY : minY;
  const tipY = tipAtTop ? minY : maxY;
  const swap = Boolean(options.swapSeamOuter);

  const leftPanel = buildPanelProfile(leftCand.sp, leftCand.shapeIndex, 'left', baseY, tipY, swap);
  const rightPanel = buildPanelProfile(rightCand.sp, rightCand.shapeIndex, 'right', baseY, tipY, swap);

  const seamCenterX = (leftPanel.baseInnerPoint.x + rightPanel.baseInnerPoint.x) * 0.5;
  const minX = Math.min(leftPanel.bbox.minX, rightPanel.bbox.minX);
  const maxX = Math.max(leftPanel.bbox.maxX, rightPanel.bbox.maxX);

  return {
    leftPanel,
    rightPanel,
    seamCenterX,
    baseY,
    tipY,
    height,
    bbox: {
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX,
      height,
    },
    isSingleMirrored,
    flippedVertical: !tipAtTop,
  };
}

/** Linearly interpolate panel inner/outer X and Y at normalized v in [0..1] */
export function samplePanelAtV(panel: PanelProfile, vIn: number): { xInner: number; xOuter: number; y: number } {
  const v = Math.max(0, Math.min(1, vIn));
  const f = v * panel.sampleCount;
  const i0 = Math.min(panel.sampleCount - 1, Math.floor(f));
  const i1 = i0 + 1;
  const t = f - i0;
  return {
    xInner: panel.xInner[i0] + (panel.xInner[i1] - panel.xInner[i0]) * t,
    xOuter: panel.xOuter[i0] + (panel.xOuter[i1] - panel.xOuter[i0]) * t,
    y: panel.yValues[i0] + (panel.yValues[i1] - panel.yValues[i0]) * t,
  };
}

/** Invert cumulative arc-length array to find v in [0..1] for normalized arc fraction sNorm in [0..1] */
export function findVForArcFraction(arcArr: number[], totalArc: number, sNormIn: number): number {
  const sNorm = Math.max(0, Math.min(1, sNormIn));
  const target = sNorm * totalArc;
  const n = arcArr.length - 1;
  let lo = 0;
  let hi = n;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arcArr[mid] <= target) lo = mid;
    else hi = mid;
  }
  const span = arcArr[hi] - arcArr[lo];
  const t = span > 1e-8 ? (target - arcArr[lo]) / span : 0;
  return (lo + t) / n;
}

/** Convert physical mm into SVG viewBox units based on the net's real-world height */
export function getSvgUnitsPerMm(
  net: NetModel,
  physicalHeight: number,
  unit: 'mm' | 'cm' | 'in' | 'px'
): number {
  const h = Math.max(1, physicalHeight);
  const physMm =
    unit === 'mm'
      ? h
      : unit === 'cm'
      ? h * 10
      : unit === 'in'
      ? h * 25.4
      : (h * 25.4) / 96;
  return net.height / Math.max(1, physMm);
}

function buildClosedSubPathFromProfile(xInner: number[], xOuter: number[], yValues: number[]): SubPath {
  const pts: Vec2[] = [];
  const step = 4;
  const n = yValues.length - 1;
  // Walk up inner edge from base to tip
  for (let i = 0; i < n; i += step) {
    pts.push({ x: xInner[i], y: yValues[i] });
  }
  pts.push({ x: (xInner[n] + xOuter[n]) * 0.5, y: yValues[n] });
  // Walk down outer edge from tip to base
  for (let i = n - (n % step || step); i >= 0; i -= step) {
    pts.push({ x: xOuter[i], y: yValues[i] });
  }
  if (pts[pts.length - 1].y !== yValues[0]) {
    pts.push({ x: xOuter[0], y: yValues[0] });
  }
  const segments = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-4) continue;
    segments.push({
      p0: a,
      p1: { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
      p2: { x: a.x + (2 * (b.x - a.x)) / 3, y: a.y + (2 * (b.y - a.y)) / 3 },
      p3: b,
    });
  }
  return { segments, closed: true };
}

/**
 * Computes a true uniform perpendicular inward offset (inset) of a PanelProfile
 * by `dInner` (along inner seam), `dOuter` (along outer edge), and `dBottom` (from flat base) in SVG units.
 * Automatically miters the pointed tip where the two inward offset curves intersect!
 */
export function createInsetPanelProfile(
  panel: PanelProfile,
  dInner: number,
  dOuter: number,
  dBottom: number
): PanelProfile {
  if (Math.abs(dInner) < 1e-4 && Math.abs(dOuter) < 1e-4 && Math.abs(dBottom) < 1e-4) {
    return panel;
  }

  const n = panel.sampleCount;
  const baseY = panel.yValues[0];
  const tipY = panel.yValues[n];
  const height = Math.abs(tipY - baseY) || 1;
  const innerSign = panel.xOuter[0] >= panel.xInner[0] ? 1 : -1;
  const outerSign = -innerSign;

  // Compute perpendicular parallel offset curves at each original sample index
  const offIn = new Array<number>(n + 1);
  const offOut = new Array<number>(n + 1);
  const widthArr = new Array<number>(n + 1);

  for (let i = 0; i <= n; i++) {
    const iLo = Math.max(0, i - 3);
    const iHi = Math.min(n, i + 3);
    const dy = Math.abs(panel.yValues[iHi] - panel.yValues[iLo]) || 1e-6;
    const slopeIn = (panel.xInner[iHi] - panel.xInner[iLo]) / dy;
    const slopeOut = (panel.xOuter[iHi] - panel.xOuter[iLo]) / dy;

    const secIn = Math.min(3.5, Math.sqrt(1 + slopeIn * slopeIn));
    const secOut = Math.min(3.5, Math.sqrt(1 + slopeOut * slopeOut));

    offIn[i] = panel.xInner[i] + innerSign * dInner * secIn;
    offOut[i] = panel.xOuter[i] + outerSign * dOuter * secOut;
    widthArr[i] = (offOut[i] - offIn[i]) * innerSign;
  }

  const sampleArr = (arr: number[], vNorm: number) => {
    const c = Math.max(0, Math.min(1, vNorm));
    const f = c * n;
    const i0 = Math.min(n - 1, Math.floor(f));
    const t = f - i0;
    return arr[i0] + (arr[i0 + 1] - arr[i0]) * t;
  };

  // Bottom inset start fraction along original panel
  const vBaseInset = Math.max(0, Math.min(0.45, dBottom / height));

  // Find exact miter tip vTipInset where offset width crosses 0
  let vTipInset = 1.0;
  const startIdx = Math.min(n - 1, Math.ceil(vBaseInset * n));
  if (widthArr[startIdx] <= 0) {
    // Inset larger than entire panel — fall back gracefully to narrow spine
    vTipInset = Math.min(1.0, vBaseInset + 0.1);
  } else {
    for (let i = startIdx + 1; i <= n; i++) {
      if (widthArr[i] <= 0) {
        const wPrev = widthArr[i - 1];
        const wCurr = widthArr[i];
        const frac = wPrev / Math.max(1e-6, wPrev - wCurr);
        vTipInset = (i - 1 + frac) / n;
        break;
      }
    }
  }
  vTipInset = Math.max(vBaseInset + 0.05, Math.min(1.0, vTipInset));

  // Resample inset profile cleanly over [vBaseInset .. vTipInset]
  const vValues = new Array<number>(n + 1);
  const yValues = new Array<number>(n + 1);
  const xInner = new Array<number>(n + 1);
  const xOuter = new Array<number>(n + 1);
  const innerArc = new Array<number>(n + 1).fill(0);
  const outerArc = new Array<number>(n + 1).fill(0);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let j = 0; j <= n; j++) {
    const vNew = j / n;
    vValues[j] = vNew;
    const vOrig = vBaseInset + (vTipInset - vBaseInset) * vNew;
    const y = baseY + (tipY - baseY) * vOrig;
    let xi = sampleArr(offIn, vOrig);
    let xo = sampleArr(offOut, vOrig);

    // Ensure non-crossing width & crisp miter point at tip
    if (j === n || (xo - xi) * innerSign <= 0) {
      const mid = (xi + xo) * 0.5;
      xi = mid;
      xo = mid;
    }

    yValues[j] = y;
    xInner[j] = xi;
    xOuter[j] = xo;

    if (xi < minX) minX = xi;
    if (xo < minX) minX = xo;
    if (xi > maxX) maxX = xi;
    if (xo > maxX) maxX = xo;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    if (j > 0) {
      innerArc[j] = innerArc[j - 1] + Math.hypot(xInner[j] - xInner[j - 1], yValues[j] - yValues[j - 1]);
      outerArc[j] = outerArc[j - 1] + Math.hypot(xOuter[j] - xOuter[j - 1], yValues[j] - yValues[j - 1]);
    }
  }

  const subpath = buildClosedSubPathFromProfile(xInner, xOuter, yValues);

  return {
    side: panel.side,
    shapeIndex: panel.shapeIndex,
    subpath,
    bbox: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
    sampleCount: n,
    vValues,
    yValues,
    xInner,
    xOuter,
    innerArc,
    outerArc,
    totalInnerArc: innerArc[n] || 1,
    totalOuterArc: outerArc[n] || 1,
    tipPoint: { x: (xInner[n] + xOuter[n]) * 0.5, y: yValues[n] },
    baseInnerPoint: { x: xInner[0], y: yValues[0] },
    baseOuterPoint: { x: xOuter[0], y: yValues[0] },
  };
}
