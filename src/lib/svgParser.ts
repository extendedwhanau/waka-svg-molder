import { BBox, CubicSegment, ParsedSvg, ShapeStyle, SubPath, Vec2, VectorShape } from './types';

// 2D affine matrix [a, b, c, d, e, f]
// x' = a*x + c*y + e
// y' = b*x + d*y + f
type Mat2D = [number, number, number, number, number, number];

const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, p: Vec2): Vec2 {
  return {
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  };
}

function parseTransform(attr: string | null): Mat2D {
  if (!attr || !attr.trim()) return IDENTITY;
  let m: Mat2D = [...IDENTITY];
  const regex = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = (match[2].match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []).map(Number);
    let t: Mat2D = IDENTITY;
    if (fn === 'matrix' && nums.length >= 6) {
      t = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    } else if (fn === 'translate') {
      t = [1, 0, 0, 1, nums[0] || 0, nums[1] || 0];
    } else if (fn === 'scale') {
      const sx = nums[0] ?? 1;
      const sy = nums.length >= 2 ? nums[1] : sx;
      t = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate') {
      const rad = ((nums[0] || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        t = mulMat(mulMat([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
      } else {
        t = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx') {
      const rad = ((nums[0] || 0) * Math.PI) / 180;
      t = [1, 0, Math.tan(rad), 1, 0, 0];
    } else if (fn === 'skewy') {
      const rad = ((nums[0] || 0) * Math.PI) / 180;
      t = [1, Math.tan(rad), 0, 1, 0, 0];
    }
    m = mulMat(m, t);
  }
  return m;
}

function lineToCubic(p0: Vec2, p3: Vec2): CubicSegment {
  return {
    p0: { ...p0 },
    p1: { x: p0.x + (p3.x - p0.x) / 3, y: p0.y + (p3.y - p0.y) / 3 },
    p2: { x: p0.x + (2 * (p3.x - p0.x)) / 3, y: p0.y + (2 * (p3.y - p0.y)) / 3 },
    p3: { ...p3 },
  };
}

function quadToCubic(p0: Vec2, q1: Vec2, p3: Vec2): CubicSegment {
  return {
    p0: { ...p0 },
    p1: { x: p0.x + (2 / 3) * (q1.x - p0.x), y: p0.y + (2 / 3) * (q1.y - p0.y) },
    p2: { x: p3.x + (2 / 3) * (q1.x - p3.x), y: p3.y + (2 / 3) * (q1.y - p3.y) },
    p3: { ...p3 },
  };
}

/** W3C SVG 1.1 F.6.5/F.6.6 elliptical arc to cubic Bezier segments */
function arcToCubics(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x2: number,
  y2: number
): CubicSegment[] {
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-7) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-7 || ry < 1e-7) {
    return [lineToCubic({ x: x1, y: y1 }, { x: x2, y: y2 })];
  }

  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  // Ensure radii are large enough
  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq);
  const den = rx2 * y1pSq + ry2 * x1pSq;
  const coef = (largeArcFlag === sweepFlag ? -1 : 1) * Math.sqrt(den > 1e-12 ? num / den : 0);

  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = Math.max(-1, Math.min(1, dot / (len || 1)));
    return sign * Math.acos(ratio);
  };

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);
  if (!sweepFlag && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweepFlag && dTheta < 0) dTheta += 2 * Math.PI;

  const segCount = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segCount;
  const t = (4 / 3) * Math.tan(delta / 4);

  const cubics: CubicSegment[] = [];
  for (let i = 0; i < segCount; i++) {
    const a1 = theta1 + i * delta;
    const a2 = a1 + delta;
    const cos1 = Math.cos(a1);
    const sin1 = Math.sin(a1);
    const cos2 = Math.cos(a2);
    const sin2 = Math.sin(a2);

    const mapPt = (px: number, py: number): Vec2 => ({
      x: cosPhi * (rx * px) - sinPhi * (ry * py) + cx,
      y: sinPhi * (rx * px) + cosPhi * (ry * py) + cy,
    });

    const p0 = mapPt(cos1, sin1);
    const p1 = mapPt(cos1 - t * sin1, sin1 + t * cos1);
    const p2 = mapPt(cos2 + t * sin2, sin2 - t * cos2);
    const p3 = mapPt(cos2, sin2);
    cubics.push({ p0, p1, p2, p3 });
  }
  return cubics;
}

/** Robust SVG path `d` tokenizer & parser supporting all SVG 1.1/2.0 commands */
export function parsePathData(d: string): SubPath[] {
  const subpaths: SubPath[] = [];
  let current: SubPath | null = null;
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let lastCmd = '';

  let idx = 0;
  const len = d.length;

  const skipWS = () => {
    while (idx < len && (d[idx] === ' ' || d[idx] === '\t' || d[idx] === '\n' || d[idx] === '\r' || d[idx] === ',')) {
      idx++;
    }
  };

  const isCommandChar = (ch: string) => /[a-zA-Z]/.test(ch);

  const readNumber = (): number | null => {
    skipWS();
    if (idx >= len) return null;
    const rest = d.slice(idx);
    const m = rest.match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (!m) return null;
    idx += m[0].length;
    return parseFloat(m[0]);
  };

  const readFlag = (): number | null => {
    skipWS();
    if (idx >= len) return null;
    if (d[idx] === '0' || d[idx] === '1') {
      const val = d[idx] === '1' ? 1 : 0;
      idx++;
      return val;
    }
    return null;
  };

  let cmd = '';

  while (idx < len) {
    skipWS();
    if (idx >= len) break;

    if (isCommandChar(d[idx])) {
      cmd = d[idx];
      idx++;
    } else if (!cmd) {
      break;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'Z') {
      if (current) {
        if (Math.hypot(cx - startX, cy - startY) > 1e-4) {
          current.segments.push(lineToCubic({ x: cx, y: cy }, { x: startX, y: startY }));
        }
        current.closed = true;
      }
      cx = startX;
      cy = startY;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
      cmd = '';
      continue;
    }

    if (upper === 'M') {
      const x = readNumber();
      const y = readNumber();
      if (x === null || y === null) break;
      const nx = rel ? cx + x : x;
      const ny = rel ? cy + y : y;
      if (current && current.segments.length > 0) {
        subpaths.push(current);
      }
      current = { segments: [], closed: false };
      cx = nx;
      cy = ny;
      startX = nx;
      startY = ny;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
      // Subsequent coordinate pairs after M are implicit L/l
      cmd = rel ? 'l' : 'L';
      continue;
    }

    if (!current) {
      current = { segments: [], closed: false };
    }

    if (upper === 'L') {
      const x = readNumber();
      const y = readNumber();
      if (x === null || y === null) break;
      const nx = rel ? cx + x : x;
      const ny = rel ? cy + y : y;
      if (Math.hypot(nx - cx, ny - cy) > 1e-6) {
        current.segments.push(lineToCubic({ x: cx, y: cy }, { x: nx, y: ny }));
      }
      cx = nx;
      cy = ny;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
    } else if (upper === 'H') {
      const x = readNumber();
      if (x === null) break;
      const nx = rel ? cx + x : x;
      if (Math.abs(nx - cx) > 1e-6) {
        current.segments.push(lineToCubic({ x: cx, y: cy }, { x: nx, y: cy }));
      }
      cx = nx;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
    } else if (upper === 'V') {
      const y = readNumber();
      if (y === null) break;
      const ny = rel ? cy + y : y;
      if (Math.abs(ny - cy) > 1e-6) {
        current.segments.push(lineToCubic({ x: cx, y: cy }, { x: cx, y: ny }));
      }
      cy = ny;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
    } else if (upper === 'C') {
      const x1 = readNumber();
      const y1 = readNumber();
      const x2 = readNumber();
      const y2 = readNumber();
      const x = readNumber();
      const y = readNumber();
      if (x1 === null || y1 === null || x2 === null || y2 === null || x === null || y === null) break;
      const p1 = { x: rel ? cx + x1 : x1, y: rel ? cy + y1 : y1 };
      const p2 = { x: rel ? cx + x2 : x2, y: rel ? cy + y2 : y2 };
      const p3 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
      current.segments.push({ p0: { x: cx, y: cy }, p1, p2, p3 });
      lastCtrlX = p2.x;
      lastCtrlY = p2.y;
      cx = p3.x;
      cy = p3.y;
      lastCmd = upper;
    } else if (upper === 'S') {
      const x2 = readNumber();
      const y2 = readNumber();
      const x = readNumber();
      const y = readNumber();
      if (x2 === null || y2 === null || x === null || y === null) break;
      const p1 =
        lastCmd === 'C' || lastCmd === 'S'
          ? { x: 2 * cx - lastCtrlX, y: 2 * cy - lastCtrlY }
          : { x: cx, y: cy };
      const p2 = { x: rel ? cx + x2 : x2, y: rel ? cy + y2 : y2 };
      const p3 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
      current.segments.push({ p0: { x: cx, y: cy }, p1, p2, p3 });
      lastCtrlX = p2.x;
      lastCtrlY = p2.y;
      cx = p3.x;
      cy = p3.y;
      lastCmd = upper;
    } else if (upper === 'Q') {
      const x1 = readNumber();
      const y1 = readNumber();
      const x = readNumber();
      const y = readNumber();
      if (x1 === null || y1 === null || x === null || y === null) break;
      const q1 = { x: rel ? cx + x1 : x1, y: rel ? cy + y1 : y1 };
      const p3 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
      current.segments.push(quadToCubic({ x: cx, y: cy }, q1, p3));
      lastCtrlX = q1.x;
      lastCtrlY = q1.y;
      cx = p3.x;
      cy = p3.y;
      lastCmd = upper;
    } else if (upper === 'T') {
      const x = readNumber();
      const y = readNumber();
      if (x === null || y === null) break;
      const q1 =
        lastCmd === 'Q' || lastCmd === 'T'
          ? { x: 2 * cx - lastCtrlX, y: 2 * cy - lastCtrlY }
          : { x: cx, y: cy };
      const p3 = { x: rel ? cx + x : x, y: rel ? cy + y : y };
      current.segments.push(quadToCubic({ x: cx, y: cy }, q1, p3));
      lastCtrlX = q1.x;
      lastCtrlY = q1.y;
      cx = p3.x;
      cy = p3.y;
      lastCmd = upper;
    } else if (upper === 'A') {
      const rx = readNumber();
      const ry = readNumber();
      const rot = readNumber();
      const largeArc = readFlag();
      const sweep = readFlag();
      const x = readNumber();
      const y = readNumber();
      if (
        rx === null ||
        ry === null ||
        rot === null ||
        largeArc === null ||
        sweep === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      const nx = rel ? cx + x : x;
      const ny = rel ? cy + y : y;
      const segs = arcToCubics(cx, cy, rx, ry, rot, largeArc, sweep, nx, ny);
      current.segments.push(...segs);
      cx = nx;
      cy = ny;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
    } else {
      break;
    }
  }

  if (current && current.segments.length > 0) {
    subpaths.push(current);
  }

  return subpaths;
}

function parseStyleBlock(cssText: string): Map<string, Record<string, string>> {
  const rules = new Map<string, Record<string, string>>();
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const ruleRegex = /([^{}]+)\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRegex.exec(cleaned)) !== null) {
    const selectors = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    const props: Record<string, string> = {};
    for (const decl of m[2].split(';')) {
      const colonIdx = decl.indexOf(':');
      if (colonIdx > 0) {
        const key = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (key && val) props[key] = val;
      }
    }
    for (const sel of selectors) {
      const existing = rules.get(sel) || {};
      rules.set(sel, { ...existing, ...props });
    }
  }
  return rules;
}

function parseInlineStyle(styleAttr: string | null): Record<string, string> {
  const props: Record<string, string> = {};
  if (!styleAttr) return props;
  for (const decl of styleAttr.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx > 0) {
      const key = decl.slice(0, colonIdx).trim().toLowerCase();
      const val = decl.slice(colonIdx + 1).trim();
      if (key && val) props[key] = val;
    }
  }
  return props;
}

function resolveElementStyle(
  el: Element,
  parentStyle: ShapeStyle,
  cssRules: Map<string, Record<string, string>>
): { style: ShapeStyle; hidden: boolean } {
  const merged: Record<string, string> = {};

  const tag = el.tagName.toLowerCase();
  if (cssRules.has(tag)) Object.assign(merged, cssRules.get(tag));

  const classAttr = el.getAttribute('class');
  if (classAttr) {
    for (const cls of classAttr.trim().split(/\s+/)) {
      if (cssRules.has('.' + cls)) Object.assign(merged, cssRules.get('.' + cls));
    }
  }

  const idAttr = el.getAttribute('id');
  if (idAttr && cssRules.has('#' + idAttr)) {
    Object.assign(merged, cssRules.get('#' + idAttr));
  }

  // Presentation attributes
  const attrs = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'opacity', 'fill-opacity', 'stroke-opacity', 'display', 'visibility'];
  for (const a of attrs) {
    const v = el.getAttribute(a);
    if (v !== null && v !== '') merged[a] = v;
  }

  // Inline style overrides everything
  Object.assign(merged, parseInlineStyle(el.getAttribute('style')));

  const hidden = merged['display'] === 'none' || merged['visibility'] === 'hidden';

  const parseNum = (v: string | undefined, fallback: number) => {
    if (v === undefined) return fallback;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  };

  const style: ShapeStyle = {
    fill: merged['fill'] ?? parentStyle.fill,
    stroke: merged['stroke'] ?? parentStyle.stroke,
    strokeWidth: parseNum(merged['stroke-width'], parentStyle.strokeWidth),
    fillRule: merged['fill-rule'] ?? parentStyle.fillRule,
    opacity: parseNum(merged['opacity'], 1) * parentStyle.opacity,
    fillOpacity: parseNum(merged['fill-opacity'], parentStyle.fillOpacity),
    strokeOpacity: parseNum(merged['stroke-opacity'], parentStyle.strokeOpacity),
  };

  return { style, hidden };
}

function rectToSubPath(x: number, y: number, w: number, h: number, rxIn: number, ryIn: number): SubPath {
  const rx = Math.min(Math.max(0, rxIn), w / 2);
  const ry = Math.min(Math.max(0, ryIn), h / 2);
  if (rx < 1e-5 && ry < 1e-5) {
    return {
      closed: true,
      segments: [
        lineToCubic({ x, y }, { x: x + w, y }),
        lineToCubic({ x: x + w, y }, { x: x + w, y: y + h }),
        lineToCubic({ x: x + w, y: y + h }, { x, y: y + h }),
        lineToCubic({ x, y: y + h }, { x, y }),
      ],
    };
  }
  const k = 0.5522847498;
  const kx = rx * k;
  const ky = ry * k;
  const segs: CubicSegment[] = [
    lineToCubic({ x: x + rx, y }, { x: x + w - rx, y }),
    { p0: { x: x + w - rx, y }, p1: { x: x + w - rx + kx, y }, p2: { x: x + w, y: y + ry - ky }, p3: { x: x + w, y: y + ry } },
    lineToCubic({ x: x + w, y: y + ry }, { x: x + w, y: y + h - ry }),
    { p0: { x: x + w, y: y + h - ry }, p1: { x: x + w, y: y + h - ry + ky }, p2: { x: x + w - rx + kx, y: y + h }, p3: { x: x + w - rx, y: y + h } },
    lineToCubic({ x: x + w - rx, y: y + h }, { x: x + rx, y: y + h }),
    { p0: { x: x + rx, y: y + h }, p1: { x: x + rx - kx, y: y + h }, p2: { x, y: y + h - ry + ky }, p3: { x, y: y + h - ry } },
    lineToCubic({ x, y: y + h - ry }, { x, y: y + ry }),
    { p0: { x, y: y + ry }, p1: { x, y: y + ry - ky }, p2: { x: x + rx - kx, y }, p3: { x: x + rx, y } },
  ];
  return { closed: true, segments: segs };
}

function ellipseToSubPath(cx: number, cy: number, rx: number, ry: number): SubPath {
  const k = 0.5522847498;
  const kx = rx * k;
  const ky = ry * k;
  return {
    closed: true,
    segments: [
      { p0: { x: cx + rx, y: cy }, p1: { x: cx + rx, y: cy + ky }, p2: { x: cx + kx, y: cy + ry }, p3: { x: cx, y: cy + ry } },
      { p0: { x: cx, y: cy + ry }, p1: { x: cx - kx, y: cy + ry }, p2: { x: cx - rx, y: cy + ky }, p3: { x: cx - rx, y: cy } },
      { p0: { x: cx - rx, y: cy }, p1: { x: cx - rx, y: cy - ky }, p2: { x: cx - kx, y: cy - ry }, p3: { x: cx, y: cy - ry } },
      { p0: { x: cx, y: cy - ry }, p1: { x: cx + kx, y: cy - ry }, p2: { x: cx + rx, y: cy - ky }, p3: { x: cx + rx, y: cy } },
    ],
  };
}

function pointsAttrToSubPath(pointsAttr: string, closed: boolean): SubPath | null {
  const nums = (pointsAttr.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || []).map(Number);
  if (nums.length < 4) return null;
  const pts: Vec2[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: nums[i], y: nums[i + 1] });
  }
  const segments: CubicSegment[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    if (Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) > 1e-6) {
      segments.push(lineToCubic(pts[i], pts[i + 1]));
    }
  }
  if (closed && pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 1e-6) {
      segments.push(lineToCubic(last, first));
    }
  }
  return segments.length > 0 ? { segments, closed } : null;
}

function transformSubPaths(subpaths: SubPath[], mat: Mat2D): SubPath[] {
  return subpaths.map((sp) => ({
    closed: sp.closed,
    segments: sp.segments.map((s) => ({
      p0: applyMat(mat, s.p0),
      p1: applyMat(mat, s.p1),
      p2: applyMat(mat, s.p2),
      p3: applyMat(mat, s.p3),
    })),
  }));
}

export function evalCubic(seg: CubicSegment, t: number): Vec2 {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * seg.p0.x + 3 * mt2 * t * seg.p1.x + 3 * mt * t2 * seg.p2.x + t2 * t * seg.p3.x,
    y: mt2 * mt * seg.p0.y + 3 * mt2 * t * seg.p1.y + 3 * mt * t2 * seg.p2.y + t2 * t * seg.p3.y,
  };
}

export function computeSubPathBBox(subpaths: SubPath[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const sp of subpaths) {
    for (const seg of sp.segments) {
      for (let i = 0; i <= 8; i++) {
        const pt = evalCubic(seg, i / 8);
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function computeShapesBBox(shapes: VectorShape[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const sh of shapes) {
    const b = computeSubPathBBox(sh.subpaths);
    if (b.width === 0 && b.height === 0 && sh.subpaths.length === 0) continue;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function parseLengthPx(val: string | null): number | null {
  if (!val) return null;
  const m = val.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(px|mm|cm|in|pt|pc|%)?$/i);
  if (!m) return null;
  const num = parseFloat(m[1]);
  const unit = (m[2] || 'px').toLowerCase();
  if (unit === '%') return null;
  const factor: Record<string, number> = {
    px: 1,
    pt: 96 / 72,
    pc: 16,
    in: 96,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
  };
  return num * (factor[unit] ?? 1);
}

export function parseSvgString(svgText: string): ParsedSvg {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) {
    throw new Error('Could not find root <svg> element in uploaded file.');
  }

  // Gather CSS rules from any <style> tags
  const cssRules = new Map<string, Record<string, string>>();
  doc.querySelectorAll('style').forEach((styleEl) => {
    const parsed = parseStyleBlock(styleEl.textContent || '');
    parsed.forEach((props, sel) => {
      const prev = cssRules.get(sel) || {};
      cssRules.set(sel, { ...prev, ...props });
    });
  });

  // Index elements by id for <use>
  const idMap = new Map<string, Element>();
  svgEl.querySelectorAll('[id]').forEach((el) => {
    const id = el.getAttribute('id');
    if (id) idMap.set(id, el);
  });

  const shapes: VectorShape[] = [];
  let shapeCounter = 0;

  const defaultStyle: ShapeStyle = {
    fill: '#000000',
    stroke: 'none',
    strokeWidth: 1,
    fillRule: 'nonzero',
    opacity: 1,
    fillOpacity: 1,
    strokeOpacity: 1,
  };

  const skipContainers = new Set(['defs', 'clippath', 'mask', 'pattern', 'marker', 'symbol', 'metadata', 'title', 'desc', 'style', 'script']);

  const walk = (el: Element, parentMat: Mat2D, parentStyle: ShapeStyle, depth = 0) => {
    if (depth > 32) return;
    const tag = el.tagName.toLowerCase();
    if (skipContainers.has(tag)) return;

    const { style, hidden } = resolveElementStyle(el, parentStyle, cssRules);
    if (hidden) return;

    const localMat = parseTransform(el.getAttribute('transform'));
    const mat = mulMat(parentMat, localMat);

    if (tag === 'g' || tag === 'svg' || tag === 'a') {
      for (const child of Array.from(el.children)) {
        walk(child, mat, style, depth + 1);
      }
      return;
    }

    if (tag === 'use') {
      const href = el.getAttribute('href') || el.getAttribute('xlink:href');
      if (href && href.startsWith('#')) {
        const refEl = idMap.get(href.slice(1));
        if (refEl) {
          const ux = parseFloat(el.getAttribute('x') || '0') || 0;
          const uy = parseFloat(el.getAttribute('y') || '0') || 0;
          const useMat = mulMat(mat, [1, 0, 0, 1, ux, uy]);
          walk(refEl, useMat, style, depth + 1);
        }
      }
      return;
    }

    let subpaths: SubPath[] = [];

    if (tag === 'path') {
      const d = el.getAttribute('d');
      if (d) subpaths = parsePathData(d);
    } else if (tag === 'rect') {
      const x = parseFloat(el.getAttribute('x') || '0') || 0;
      const y = parseFloat(el.getAttribute('y') || '0') || 0;
      const w = parseFloat(el.getAttribute('width') || '0') || 0;
      const h = parseFloat(el.getAttribute('height') || '0') || 0;
      const rxAttr = el.getAttribute('rx');
      const ryAttr = el.getAttribute('ry');
      const rx = rxAttr !== null ? parseFloat(rxAttr) || 0 : ryAttr !== null ? parseFloat(ryAttr) || 0 : 0;
      const ry = ryAttr !== null ? parseFloat(ryAttr) || 0 : rx;
      if (w > 0 && h > 0) subpaths = [rectToSubPath(x, y, w, h, rx, ry)];
    } else if (tag === 'circle') {
      const cx = parseFloat(el.getAttribute('cx') || '0') || 0;
      const cy = parseFloat(el.getAttribute('cy') || '0') || 0;
      const r = parseFloat(el.getAttribute('r') || '0') || 0;
      if (r > 0) subpaths = [ellipseToSubPath(cx, cy, r, r)];
    } else if (tag === 'ellipse') {
      const cx = parseFloat(el.getAttribute('cx') || '0') || 0;
      const cy = parseFloat(el.getAttribute('cy') || '0') || 0;
      const rx = parseFloat(el.getAttribute('rx') || '0') || 0;
      const ry = parseFloat(el.getAttribute('ry') || '0') || 0;
      if (rx > 0 && ry > 0) subpaths = [ellipseToSubPath(cx, cy, rx, ry)];
    } else if (tag === 'polygon' || tag === 'polyline') {
      const pts = el.getAttribute('points');
      if (pts) {
        const sp = pointsAttrToSubPath(pts, tag === 'polygon');
        if (sp) subpaths = [sp];
      }
    } else if (tag === 'line') {
      const x1 = parseFloat(el.getAttribute('x1') || '0') || 0;
      const y1 = parseFloat(el.getAttribute('y1') || '0') || 0;
      const x2 = parseFloat(el.getAttribute('x2') || '0') || 0;
      const y2 = parseFloat(el.getAttribute('y2') || '0') || 0;
      if (Math.hypot(x2 - x1, y2 - y1) > 1e-6) {
        subpaths = [{ closed: false, segments: [lineToCubic({ x: x1, y: y1 }, { x: x2, y: y2 })] }];
      }
    }

    if (subpaths.length > 0) {
      // Skip invisible shapes (both fill=none and stroke=none)
      const noFill = style.fill === 'none' || style.fill === 'transparent';
      const noStroke = style.stroke === 'none' || style.stroke === 'transparent' || style.strokeWidth <= 0;
      if (!(noFill && noStroke)) {
        shapes.push({
          id: el.getAttribute('id') || `shape-${shapeCounter++}`,
          subpaths: transformSubPaths(subpaths, mat),
          style,
        });
      }
    }
  };

  walk(svgEl, IDENTITY, defaultStyle, 0);

  const contentBBox = computeShapesBBox(shapes);

  // Determine viewBox / width / height
  let viewBox: BBox;
  const vbAttr = svgEl.getAttribute('viewBox');
  if (vbAttr) {
    const nums = (vbAttr.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || []).map(Number);
    if (nums.length >= 4 && nums[2] > 0 && nums[3] > 0) {
      viewBox = {
        minX: nums[0],
        minY: nums[1],
        maxX: nums[0] + nums[2],
        maxY: nums[1] + nums[3],
        width: nums[2],
        height: nums[3],
      };
    } else {
      viewBox = { ...contentBBox };
    }
  } else {
    const w = parseLengthPx(svgEl.getAttribute('width')) ?? (contentBBox.width || 800);
    const h = parseLengthPx(svgEl.getAttribute('height')) ?? (contentBBox.height || 1000);
    viewBox = { minX: 0, minY: 0, maxX: w, maxY: h, width: w, height: h };
  }

  return {
    width: viewBox.width,
    height: viewBox.height,
    viewBox,
    shapes,
    contentBBox,
    rawText: svgText,
  };
}

export function subPathsToPathD(subpaths: SubPath[], precision = 2): string {
  const fmt = (n: number) => {
    const rounded = Number(n.toFixed(precision));
    return Object.is(rounded, -0) ? '0' : String(rounded);
  };
  const parts: string[] = [];
  for (const sp of subpaths) {
    if (sp.segments.length === 0) continue;
    const first = sp.segments[0].p0;
    parts.push(`M${fmt(first.x)} ${fmt(first.y)}`);
    for (const seg of sp.segments) {
      // Check if nearly straight line to keep SVG compact for vinyl cutters
      const dx = seg.p3.x - seg.p0.x;
      const dy = seg.p3.y - seg.p0.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;
      const d1 = Math.abs((seg.p1.x - seg.p0.x) * dy - (seg.p1.y - seg.p0.y) * dx) / len;
      const d2 = Math.abs((seg.p2.x - seg.p0.x) * dy - (seg.p2.y - seg.p0.y) * dx) / len;
      if (d1 < 0.02 && d2 < 0.02) {
        parts.push(`L${fmt(seg.p3.x)} ${fmt(seg.p3.y)}`);
      } else {
        parts.push(
          `C${fmt(seg.p1.x)} ${fmt(seg.p1.y)} ${fmt(seg.p2.x)} ${fmt(seg.p2.y)} ${fmt(seg.p3.x)} ${fmt(seg.p3.y)}`
        );
      }
    }
    if (sp.closed) parts.push('Z');
  }
  return parts.join('');
}
