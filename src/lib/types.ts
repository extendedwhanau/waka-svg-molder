export interface Vec2 {
  x: number;
  y: number;
}

export interface CubicSegment {
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
  p3: Vec2;
}

export interface SubPath {
  segments: CubicSegment[];
  closed: boolean;
}

export interface ShapeStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  fillRule: string;
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
}

export interface VectorShape {
  id: string;
  subpaths: SubPath[];
  style: ShapeStyle;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface ParsedSvg {
  width: number;
  height: number;
  viewBox: BBox;
  shapes: VectorShape[];
  contentBBox: BBox;
  rawText: string;
}

export interface PanelProfile {
  side: 'left' | 'right';
  shapeIndex: number;
  subpath: SubPath;
  bbox: BBox;
  /** Samples from v=0 (base) to v=1 (tip), length = N+1 */
  sampleCount: number;
  vValues: number[];
  yValues: number[];
  /** Inner seam X (keel edge facing center) */
  xInner: number[];
  /** Outer edge X (gunwale edge facing away from center) */
  xOuter: number[];
  /** Cumulative arc length along inner seam [0 .. totalInnerArc] */
  innerArc: number[];
  /** Cumulative arc length along outer edge [0 .. totalOuterArc] */
  outerArc: number[];
  totalInnerArc: number;
  totalOuterArc: number;
  tipPoint: Vec2;
  baseInnerPoint: Vec2;
  baseOuterPoint: Vec2;
}

export interface NetModel {
  leftPanel: PanelProfile;
  rightPanel: PanelProfile;
  seamCenterX: number;
  baseY: number;
  tipY: number;
  height: number;
  bbox: BBox;
  isSingleMirrored: boolean;
  flippedVertical: boolean;
}

export type SourceSplitMode =
  | 'full-split'
  | 'right-half-mirror'
  | 'left-half-mirror'
  | 'full-each-mirrored';

export type EnvelopeMode =
  | 'auto-convex'
  | 'match-net-outer'
  | 'bounding-box'
  | 'custom-ogive';

export type MappingMode =
  | 'y-aligned'
  | 'arc-length'
  | 'coons-geodesic';

export interface WarpSettings {
  sourceSplitMode: SourceSplitMode;
  envelopeMode: EnvelopeMode;
  mappingMode: MappingMode;
  flipNetVertical: boolean;
  flipArtVertical: boolean;
  swapSeamOuter: boolean;
  /** Shift centerline as fraction of artwork width (-0.25 .. 0.25) */
  centerlineOffset: number;
  /** Horizontal distribution power (0.5 .. 2.0, 1.0 = linear) */
  uBias: number;
  /** Custom ogive exponent when envelopeMode === 'custom-ogive' */
  ogivePower: number;
  /** Uniform physical inset margin inward from all net edges in mm (default 15mm) */
  insetMarginMm: number;
  /** When true, keep 0mm inset along the inner keel seam while keeping insetMarginMm on outer & base edges */
  insetSkipKeelSeam: boolean;
  /** Margin/bleed as fraction of panel width (-0.05 .. 0.15) */
  innerInset: number;
  outerInset: number;
  bottomInset: number;
  topInset: number;
  /** Adaptive Bezier warp tolerance in SVG units (0.05 .. 2.0) */
  curveTolerance: number;
  /** Mirror left/right source halves if desired */
  mirrorLeftPanel: boolean;
}

export interface SourceEnvelope {
  sampleCount: number;
  minY: number;
  maxY: number;
  centerX: number;
  /** For each v in [0..1] (base to tip): outer X extent on left and right sides */
  leftOuterX: number[];
  rightOuterX: number[];
  /** Width of each side at v */
  leftWidth: number[];
  rightWidth: number[];
  yValues: number[];
}

export interface WarpedResult {
  leftShapes: VectorShape[];
  rightShapes: VectorShape[];
  sourceEnvelope: SourceEnvelope;
  insetLeftPanel: PanelProfile;
  insetRightPanel: PanelProfile;
  insetSvgUnits: number;
  stats: {
    inputSegments: number;
    outputSegments: number;
    leftPaths: number;
    rightPaths: number;
    computeMs: number;
  };
}

export interface Hull3DSettings {
  /** 0 = flat 2D net, 1 = fully folded 3D waka hull */
  foldProgress: number;
  /** 'backward' folds outer edges into -Z (convex bow); 'forward' folds outer edges into +Z */
  foldDirection: 'backward' | 'forward';
  /** Half-opening angle at keel in degrees (20 .. 85) */
  hullAngleDeg: number;
  /** Belly curvature (0 = V-chine flat sides, 1 = full rounded waka hull) */
  hullBelly: number;
  /** Convex bow keel sweep angle in degrees (-35 .. 45) */
  keelSweepDeg: number;
  /** Base hull material color */
  hullColor: string;
  /** Override vinyl color in 3D preview (empty = use SVG colors) */
  vinylColorOverride: string;
  showWireframe: boolean;
  showSeamLine: boolean;
  showGridFloor: boolean;
  autoRotate: boolean;
  doubleSided: boolean;
}

export type ExportUnit = 'mm' | 'cm' | 'in' | 'px';
export type ExportStyle = 'filled-preview' | 'vinyl-cutcontour';

export interface ExportSettings {
  unit: ExportUnit;
  /** Physical height of the net in the chosen unit */
  physicalHeight: number;
  style: ExportStyle;
  cutStrokeColor: string;
  cutStrokeWidthMm: number;
  includeNetOutline: boolean;
  includeMarginGuide: boolean;
  includeRegistrationMarks: boolean;
  panels: 'both' | 'left' | 'right';
}
