import React, { useRef, useState } from 'react';
import {
  Upload,
  Sliders,
  Box,
  Download,
  Scissors,
  Sparkles,
  FileCode2,
  RotateCcw,
} from 'lucide-react';
import {
  EnvelopeMode,
  ExportSettings,
  ExportStyle,
  ExportUnit,
  Hull3DSettings,
  MappingMode,
  NetModel,
  SourceSplitMode,
  WarpSettings,
  WarpedResult,
} from '../lib/types';

interface ControlSidebarProps {
  netFileName: string;
  artFileName: string;
  net: NetModel;
  warped: WarpedResult;
  warpSettings: WarpSettings;
  hull3D: Hull3DSettings;
  exportSettings: ExportSettings;
  onUploadNetSvg: (text: string, filename: string) => void;
  onUploadArtSvg: (text: string, filename: string) => void;
  onLoadSample: (kind: 'net' | 'full-art' | 'half-art') => void;
  onChangeWarp: (patch: Partial<WarpSettings>) => void;
  onChangeHull3D: (patch: Partial<Hull3DSettings>) => void;
  onChangeExport: (patch: Partial<ExportSettings>) => void;
  onResetWarp: () => void;
  onDownloadSvg: () => void;
}

type SidebarTab = 'files' | 'warp' | 'hull3d' | 'export';

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue?: string;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
}) => (
  <div className="slider-row">
    <div className="slider-header">
      <span>{label}</span>
      <span className="slider-val">{displayValue ?? value.toFixed(2)}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  </div>
);

export const ControlSidebar: React.FC<ControlSidebarProps> = ({
  netFileName,
  artFileName,
  net,
  warped,
  warpSettings,
  hull3D,
  exportSettings,
  onUploadNetSvg,
  onUploadArtSvg,
  onLoadSample,
  onChangeWarp,
  onChangeHull3D,
  onChangeExport,
  onResetWarp,
  onDownloadSvg,
}) => {
  const [tab, setTab] = useState<SidebarTab>('files');
  const [dragTarget, setDragTarget] = useState<'net' | 'art' | null>(null);
  const netInputRef = useRef<HTMLInputElement | null>(null);
  const artInputRef = useRef<HTMLInputElement | null>(null);

  const readSvgFile = (file: File, target: 'net' | 'art') => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (target === 'net') onUploadNetSvg(text, file.name);
      else onUploadArtSvg(text, file.name);
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent, target: 'net' | 'art') => {
    e.preventDefault();
    setDragTarget(null);
    const file = e.dataTransfer.files?.[0];
    if (file) readSvgFile(file, target);
  };

  const aspect = net.bbox.width / (net.bbox.height || 1);
  const physW = exportSettings.physicalHeight * aspect;

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="logo">
          <span className="logo-text">Extended Whānau</span>
          <span className="logo-sub">Waka Net Molder</span>
        </div>
      </div>

      <nav className="sidebar-tabs">
        <button className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>
          <Upload size={14} /> Files
        </button>
        <button className={tab === 'warp' ? 'active' : ''} onClick={() => setTab('warp')}>
          <Sliders size={14} /> Mold
        </button>
        <button className={tab === 'hull3d' ? 'active' : ''} onClick={() => setTab('hull3d')}>
          <Box size={14} /> 3D Hull
        </button>
        <button className={tab === 'export' ? 'active' : ''} onClick={() => setTab('export')}>
          <Scissors size={14} /> Export
        </button>
      </nav>

      <div className="sidebar-scroll">
        {tab === 'files' && (
          <div className="panel-section">
            <div className="section-label">1. Fabricator 2D Net SVG</div>
            <div
              className={`dropzone ${dragTarget === 'net' ? 'dragging' : ''}`}
              onClick={() => netInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget('net');
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => handleDrop(e, 'net')}
            >
              <FileCode2 size={18} className="dz-icon" />
              <div className="dz-text">
                <strong>{netFileName}</strong>
                <span>
                  {net.isSingleMirrored
                    ? '1 panel detected (auto-mirrored)'
                    : '2 hull panels detected'}
                  {' • Drop .SVG to replace'}
                </span>
              </div>
              <input
                ref={netInputRef}
                type="file"
                accept=".svg,image/svg+xml"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) readSvgFile(f, 'net');
                  e.target.value = '';
                }}
              />
            </div>

            <div className="section-label" style={{ marginTop: 14 }}>
              2. Artwork SVG (Full Aerial or Half)
            </div>
            <div
              className={`dropzone pink ${dragTarget === 'art' ? 'dragging' : ''}`}
              onClick={() => artInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget('art');
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => handleDrop(e, 'art')}
            >
              <Sparkles size={18} className="dz-icon pink" />
              <div className="dz-text">
                <strong>{artFileName}</strong>
                <span>
                  {warped.stats.inputSegments} input curves • Drop .SVG to replace
                </span>
              </div>
              <input
                ref={artInputRef}
                type="file"
                accept=".svg,image/svg+xml"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) readSvgFile(f, 'art');
                  e.target.value = '';
                }}
              />
            </div>

            <div className="section-label" style={{ marginTop: 14 }}>
              Quick Sample Presets
            </div>
            <div className="sample-grid">
              <button className="btn-ghost" onClick={() => onLoadSample('full-art')}>
                Sample Full Aerial Art
              </button>
              <button className="btn-ghost" onClick={() => onLoadSample('half-art')}>
                Sample Right Half Art
              </button>
              <button className="btn-ghost" onClick={() => onLoadSample('net')}>
                Reset Sample Net
              </button>
            </div>

            <div className="divider" />

            <div className="section-label">Artwork Split Mode</div>
            <select
              className="select-input"
              value={warpSettings.sourceSplitMode}
              onChange={(e) =>
                onChangeWarp({ sourceSplitMode: e.target.value as SourceSplitMode })
              }
            >
              <option value="full-split">Full Symmetric Art → Split at Centerline</option>
              <option value="right-half-mirror">Right Half Art → Mirror to Both Panels</option>
              <option value="left-half-mirror">Left Half Art → Mirror to Both Panels</option>
              <option value="full-each-mirrored">Full Art → Repeat onto Each Panel</option>
            </select>
            <p className="helper-note">
              Splits your straight centerline onto both curved inner keel edges so the two halves zip together cleanly in 3D space.
            </p>

            <div className="section-label" style={{ marginTop: 12 }}>
              Source Outer Silhouette Detection
            </div>
            <select
              className="select-input"
              value={warpSettings.envelopeMode}
              onChange={(e) =>
                onChangeWarp({ envelopeMode: e.target.value as EnvelopeMode })
              }
            >
              <option value="auto-convex">Auto Convex Silhouette (Best for Hull Art)</option>
              <option value="match-net-outer">Match Fabricator Net Outer Curve</option>
              <option value="custom-ogive">Custom Parametric Ogive Curve</option>
              <option value="bounding-box">Rectangular Bounding Box</option>
            </select>

            {warpSettings.envelopeMode === 'custom-ogive' && (
              <SliderRow
                label="Ogive Taper Exponent"
                value={warpSettings.ogivePower}
                min={0.6}
                max={3.5}
                step={0.05}
                onChange={(v) => onChangeWarp({ ogivePower: v })}
              />
            )}
          </div>
        )}

        {tab === 'warp' && (
          <div className="panel-section">
            <div className="row-between">
              <span className="section-label">Warp &amp; Fit Controls</span>
              <button className="text-btn" onClick={onResetWarp}>
                <RotateCcw size={12} /> Reset
              </button>
            </div>

            <div className="field-label">Vertical Mapping Method</div>
            <select
              className="select-input"
              value={warpSettings.mappingMode}
              onChange={(e) =>
                onChangeWarp({ mappingMode: e.target.value as MappingMode })
              }
            >
              <option value="arc-length">Keel Seam Arc-Length (Uniform along 3D Keel)</option>
              <option value="y-aligned">Horizontal Y-Aligned (Flat Elevation Match)</option>
              <option value="coons-geodesic">Geodesic Coons Blend (Inner + Outer Arc)</option>
            </select>

            <SliderRow
              label="Centerline Shift"
              value={warpSettings.centerlineOffset}
              min={-0.25}
              max={0.25}
              step={0.005}
              displayValue={`${(warpSettings.centerlineOffset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ centerlineOffset: v })}
            />

            <SliderRow
              label="Horizontal Flow Bias (Keel ↔ Edge)"
              value={warpSettings.uBias}
              min={0.5}
              max={1.8}
              step={0.02}
              displayValue={warpSettings.uBias.toFixed(2)}
              onChange={(v) => onChangeWarp({ uBias: v })}
            />

            <div className="divider" />
            <div className="section-label">Physical Net Inset Margin (mm)</div>

            <div className="inline-inputs">
              <div className="input-col">
                <span className="field-label">Uniform Inset from Net Edge</span>
                <input
                  type="number"
                  className="num-input"
                  min={0}
                  max={250}
                  step={1}
                  value={warpSettings.insetMarginMm}
                  onChange={(e) =>
                    onChangeWarp({
                      insetMarginMm: Math.max(0, parseFloat(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div className="input-col small">
                <span className="field-label">Unit</span>
                <div className="unit-pill">mm</div>
              </div>
            </div>
            <SliderRow
              label="Inset Margin"
              value={warpSettings.insetMarginMm}
              min={0}
              max={60}
              step={1}
              displayValue={`${warpSettings.insetMarginMm.toFixed(0)} mm`}
              onChange={(v) => onChangeWarp({ insetMarginMm: v })}
            />
            <label className="check-row">
              <input
                type="checkbox"
                checked={warpSettings.insetSkipKeelSeam}
                onChange={(e) => onChangeWarp({ insetSkipKeelSeam: e.target.checked })}
              />
              <span>Flush at Keel Seam (0 mm on Center Seam)</span>
            </label>
            <p className="helper-note">
              Perpendicular inset scaled to your Export Net Height ({exportSettings.physicalHeight} {exportSettings.unit}), mitered cleanly at the prow tip.
            </p>

            <div className="divider" />
            <div className="section-label">Fine-Tune Edge Trim (%)</div>

            <SliderRow
              label="Inner Keel Seam Inset / Bleed"
              value={warpSettings.innerInset}
              min={-0.04}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.innerInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ innerInset: v })}
            />
            <SliderRow
              label="Outer Gunwale Margin / Bleed"
              value={warpSettings.outerInset}
              min={-0.04}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.outerInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ outerInset: v })}
            />
            <SliderRow
              label="Bottom Base Inset"
              value={warpSettings.bottomInset}
              min={-0.02}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.bottomInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ bottomInset: v })}
            />
            <SliderRow
              label="Top Prow Tip Inset"
              value={warpSettings.topInset}
              min={-0.02}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.topInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ topInset: v })}
            />

            <div className="divider" />
            <div className="section-label">Orientation &amp; Curve Precision</div>

            <SliderRow
              label="Vinyl Bezier Tolerance (Lower = Finer)"
              value={warpSettings.curveTolerance}
              min={0.08}
              max={1.5}
              step={0.04}
              displayValue={`${warpSettings.curveTolerance.toFixed(2)} px`}
              onChange={(v) => onChangeWarp({ curveTolerance: v })}
            />

            <label className="check-row">
              <input
                type="checkbox"
                checked={warpSettings.flipNetVertical}
                onChange={(e) => onChangeWarp({ flipNetVertical: e.target.checked })}
              />
              <span>Flip Fabricator Net Vertically</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={warpSettings.flipArtVertical}
                onChange={(e) => onChangeWarp({ flipArtVertical: e.target.checked })}
              />
              <span>Flip Source Artwork Vertically</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={warpSettings.swapSeamOuter}
                onChange={(e) => onChangeWarp({ swapSeamOuter: e.target.checked })}
              />
              <span>Swap Inner Seam ↔ Outer Edge</span>
            </label>
          </div>
        )}

        {tab === 'hull3d' && (
          <div className="panel-section">
            <div className="section-label">3D Waka Hull Folding</div>

            <div className="field-label">Fold Direction</div>
            <select
              className="select-input"
              value={hull3D.foldDirection}
              onChange={(e) =>
                onChangeHull3D({ foldDirection: e.target.value as 'backward' | 'forward' })
              }
            >
              <option value="backward">Fold Backward (Convex Bow / Artwork Outside)</option>
              <option value="forward">Fold Forward (Reverse Fold Direction)</option>
            </select>

            <label className="check-row" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={warpSettings.swapSeamOuter}
                onChange={(e) => onChangeWarp({ swapSeamOuter: e.target.checked })}
              />
              <span>Join Outer Edges Instead of Inner Edges</span>
            </label>

            <SliderRow
              label="Fold Progress (Flat Net → 3D)"
              value={hull3D.foldProgress}
              min={0}
              max={1}
              step={0.01}
              displayValue={`${Math.round(hull3D.foldProgress * 100)}%`}
              onChange={(v) => onChangeHull3D({ foldProgress: v })}
            />

            <SliderRow
              label="Keel V-Opening Angle"
              value={hull3D.hullAngleDeg}
              min={22}
              max={85}
              step={1}
              displayValue={`${hull3D.hullAngleDeg}°`}
              onChange={(v) => onChangeHull3D({ hullAngleDeg: v })}
            />

            <SliderRow
              label="Hull Belly Curvature (V ↔ Rounded)"
              value={hull3D.hullBelly}
              min={0}
              max={1}
              step={0.02}
              displayValue={`${Math.round(hull3D.hullBelly * 100)}%`}
              onChange={(v) => onChangeHull3D({ hullBelly: v })}
            />

            <SliderRow
              label="Prow Keel Sweep (Rake)"
              value={hull3D.keelSweepDeg}
              min={-30}
              max={42}
              step={1}
              displayValue={`${hull3D.keelSweepDeg}°`}
              onChange={(v) => onChangeHull3D({ keelSweepDeg: v })}
            />

            <div className="divider" />
            <div className="section-label">3D Material &amp; Preview</div>

            <div className="color-row">
              <span>Hull Base Finish</span>
              <div className="color-picker-wrap">
                <input
                  type="color"
                  value={hull3D.hullColor}
                  onChange={(e) => onChangeHull3D({ hullColor: e.target.value })}
                />
                <code>{hull3D.hullColor}</code>
              </div>
            </div>

            <div className="color-row">
              <span>Override Vinyl Color</span>
              <div className="color-picker-wrap">
                <input
                  type="color"
                  value={hull3D.vinylColorOverride || '#d81b7a'}
                  onChange={(e) => onChangeHull3D({ vinylColorOverride: e.target.value })}
                />
                <button
                  className="text-btn"
                  onClick={() => onChangeHull3D({ vinylColorOverride: '' })}
                  disabled={!hull3D.vinylColorOverride}
                >
                  Original
                </button>
              </div>
            </div>

            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.showSeamLine}
                onChange={(e) => onChangeHull3D({ showSeamLine: e.target.checked })}
              />
              <span>Show Keel Seam Line</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.showWireframe}
                onChange={(e) => onChangeHull3D({ showWireframe: e.target.checked })}
              />
              <span>Show Hull Mesh Wireframe</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.showGridFloor}
                onChange={(e) => onChangeHull3D({ showGridFloor: e.target.checked })}
              />
              <span>Show Studio Floor Grid</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.autoRotate}
                onChange={(e) => onChangeHull3D({ autoRotate: e.target.checked })}
              />
              <span>Turntable Auto-Rotate</span>
            </label>
          </div>
        )}

        {tab === 'export' && (
          <div className="panel-section">
            <div className="section-label">Physical Scale (Vinyl Cutter)</div>

            <div className="inline-inputs">
              <div className="input-col">
                <span className="field-label">Net Height</span>
                <input
                  type="number"
                  className="num-input"
                  min={10}
                  max={50000}
                  value={exportSettings.physicalHeight}
                  onChange={(e) =>
                    onChangeExport({
                      physicalHeight: Math.max(1, parseFloat(e.target.value) || 1000),
                    })
                  }
                />
              </div>
              <div className="input-col small">
                <span className="field-label">Unit</span>
                <select
                  className="select-input"
                  value={exportSettings.unit}
                  onChange={(e) => onChangeExport({ unit: e.target.value as ExportUnit })}
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="in">in</option>
                  <option value="px">px</option>
                </select>
              </div>
            </div>
            <div className="dim-readout">
              Output sheet: <strong>{physW.toFixed(1)} × {exportSettings.physicalHeight.toFixed(1)} {exportSettings.unit}</strong>
              {warpSettings.insetMarginMm > 0 && (
                <>
                  <br />
                  Vinyl inset margin: <strong>{warpSettings.insetMarginMm} mm</strong> inside net
                </>
              )}
            </div>

            <div className="divider" />
            <div className="section-label">Vector Cut Format</div>

            <select
              className="select-input"
              value={exportSettings.style}
              onChange={(e) => onChangeExport({ style: e.target.value as ExportStyle })}
            >
              <option value="vinyl-cutcontour">Vinyl CutContour (Hairline Stroke Paths)</option>
              <option value="filled-preview">Filled Vector Artwork + Net Outline</option>
            </select>

            {exportSettings.style === 'vinyl-cutcontour' && (
              <>
                <div className="color-row" style={{ marginTop: 8 }}>
                  <span>CutContour Color</span>
                  <div className="color-picker-wrap">
                    <input
                      type="color"
                      value={exportSettings.cutStrokeColor}
                      onChange={(e) => onChangeExport({ cutStrokeColor: e.target.value })}
                    />
                    <code>{exportSettings.cutStrokeColor}</code>
                  </div>
                </div>
                <SliderRow
                  label="Cut Stroke Width"
                  value={exportSettings.cutStrokeWidthMm}
                  min={0.05}
                  max={1.0}
                  step={0.05}
                  displayValue={`${exportSettings.cutStrokeWidthMm.toFixed(2)} mm`}
                  onChange={(v) => onChangeExport({ cutStrokeWidthMm: v })}
                />
              </>
            )}

            <div className="field-label" style={{ marginTop: 10 }}>
              Panels to Export
            </div>
            <select
              className="select-input"
              value={exportSettings.panels}
              onChange={(e) =>
                onChangeExport({ panels: e.target.value as 'both' | 'left' | 'right' })
              }
            >
              <option value="both">Both Left &amp; Right Panels (Full Net)</option>
              <option value="left">Left Hull Panel Only</option>
              <option value="right">Right Hull Panel Only</option>
            </select>

            <label className="check-row" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={exportSettings.includeNetOutline}
                onChange={(e) => onChangeExport({ includeNetOutline: e.target.checked })}
              />
              <span>Include Fabricator Net Outline Layer</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={exportSettings.includeMarginGuide}
                onChange={(e) => onChangeExport({ includeMarginGuide: e.target.checked })}
              />
              <span>Include {warpSettings.insetMarginMm}mm Inset Margin Guide</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={exportSettings.includeRegistrationMarks}
                onChange={(e) =>
                  onChangeExport({ includeRegistrationMarks: e.target.checked })
                }
              />
              <span>Include Alignment Registration Marks</span>
            </label>

            <div className="stats-card">
              <div>
                <span>Output Paths</span>
                <strong>{warped.stats.leftPaths + warped.stats.rightPaths}</strong>
              </div>
              <div>
                <span>Cubic Beziers</span>
                <strong>{warped.stats.outputSegments.toLocaleString()}</strong>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <button className="btn-primary-full" onClick={onDownloadSvg}>
          <Download size={15} />
          Export Vinyl Cutter SVG
        </button>
      </div>
    </aside>
  );
};
