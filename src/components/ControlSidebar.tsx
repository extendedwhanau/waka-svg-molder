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
import { detectPrimaryArtColor } from '../lib/warpEngine';

const NET_COLOR_PRESETS = [
  { label: 'Black', value: '#12141a' },
  { label: 'Chalk', value: '#f5f4f0' },
  { label: 'Charcoal', value: '#2d2a26' },
  { label: 'Timber', value: '#8c6239' },
  { label: 'Pounamu', value: '#1b3b2b' },
  { label: 'Ocean', value: '#1b365d' },
];

const ART_COLOR_PRESETS = [
  { label: 'White', value: '#ffffff' },
  { label: 'Black', value: '#1a1a1a' },
  { label: 'Pink', value: '#d81b7a' },
  { label: 'Red', value: '#d9381e' },
  { label: 'Gold', value: '#c9a227' },
];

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
          <span className="logo-sub">Waka Net</span>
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
          <Box size={14} /> 3D
        </button>
        <button className={tab === 'export' ? 'active' : ''} onClick={() => setTab('export')}>
          <Scissors size={14} /> Export
        </button>
      </nav>

      <div className="sidebar-scroll">
        {tab === 'files' && (
          <div className="panel-section">
            <div className="section-label">Net</div>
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
                  {net.isSingleMirrored ? '1 panel (mirrored)' : '2 panels'} • Drop file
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

            <div className="section-label" style={{ marginTop: 12 }}>
              Art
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
                  {warped.stats.inputSegments} curves • Drop file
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

            <div className="section-label" style={{ marginTop: 12 }}>
              Samples
            </div>
            <div className="sample-grid">
              <button className="btn-ghost" onClick={() => onLoadSample('full-art')}>
                Full Art
              </button>
              <button className="btn-ghost" onClick={() => onLoadSample('half-art')}>
                Half Art
              </button>
              <button className="btn-ghost" onClick={() => onLoadSample('net')}>
                Reset Net
              </button>
            </div>

            <div className="divider" />

            <div className="section-label">Split Mode</div>
            <select
              className="select-input"
              value={warpSettings.sourceSplitMode}
              onChange={(e) =>
                onChangeWarp({ sourceSplitMode: e.target.value as SourceSplitMode })
              }
            >
              <option value="full-split">Full (Split Center)</option>
              <option value="right-half-mirror">Right Half (Mirror)</option>
              <option value="left-half-mirror">Left Half (Mirror)</option>
              <option value="full-each-mirrored">Full (Both Panels)</option>
            </select>

            <div className="section-label" style={{ marginTop: 10 }}>
              Silhouette
            </div>
            <select
              className="select-input"
              value={warpSettings.envelopeMode}
              onChange={(e) =>
                onChangeWarp({ envelopeMode: e.target.value as EnvelopeMode })
              }
            >
              <option value="auto-convex">Auto Silhouette</option>
              <option value="match-net-outer">Match Net Curve</option>
              <option value="custom-ogive">Custom Curve</option>
              <option value="bounding-box">Bounding Box</option>
            </select>

            {warpSettings.envelopeMode === 'custom-ogive' && (
              <SliderRow
                label="Curve Taper"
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
              <span className="section-label">Mold</span>
              <button className="text-btn" onClick={onResetWarp}>
                <RotateCcw size={12} /> Reset
              </button>
            </div>

            <div className="field-label">Mapping</div>
            <select
              className="select-input"
              value={warpSettings.mappingMode}
              onChange={(e) =>
                onChangeWarp({ mappingMode: e.target.value as MappingMode })
              }
            >
              <option value="arc-length">Arc-Length</option>
              <option value="y-aligned">Horizontal Y</option>
              <option value="coons-geodesic">Geodesic</option>
            </select>

            <SliderRow
              label="Centerline"
              value={warpSettings.centerlineOffset}
              min={-0.25}
              max={0.25}
              step={0.005}
              displayValue={`${(warpSettings.centerlineOffset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ centerlineOffset: v })}
            />

            <SliderRow
              label="Flow Bias"
              value={warpSettings.uBias}
              min={0.5}
              max={1.8}
              step={0.02}
              displayValue={warpSettings.uBias.toFixed(2)}
              onChange={(v) => onChangeWarp({ uBias: v })}
            />

            <div className="divider" />
            <div className="section-label">Inset Margin</div>

            <div className="inline-inputs">
              <div className="input-col">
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
                <div className="unit-pill">mm</div>
              </div>
            </div>
            <SliderRow
              label="Inset"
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
              <span>Flush at Seam</span>
            </label>

            <div className="divider" />
            <div className="section-label">Edge Trim (%)</div>

            <SliderRow
              label="Seam"
              value={warpSettings.innerInset}
              min={-0.04}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.innerInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ innerInset: v })}
            />
            <SliderRow
              label="Outer"
              value={warpSettings.outerInset}
              min={-0.04}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.outerInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ outerInset: v })}
            />
            <SliderRow
              label="Bottom"
              value={warpSettings.bottomInset}
              min={-0.02}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.bottomInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ bottomInset: v })}
            />
            <SliderRow
              label="Top"
              value={warpSettings.topInset}
              min={-0.02}
              max={0.12}
              step={0.002}
              displayValue={`${(warpSettings.topInset * 100).toFixed(1)}%`}
              onChange={(v) => onChangeWarp({ topInset: v })}
            />

            <div className="divider" />
            <div className="section-label">Curves &amp; Flip</div>

            <SliderRow
              label="Tolerance"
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
              <span>Flip Net</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={warpSettings.flipArtVertical}
                onChange={(e) => onChangeWarp({ flipArtVertical: e.target.checked })}
              />
              <span>Flip Art</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={warpSettings.swapSeamOuter}
                onChange={(e) => onChangeWarp({ swapSeamOuter: e.target.checked })}
              />
              <span>Swap Seam</span>
            </label>
          </div>
        )}

        {tab === 'hull3d' && (
          <div className="panel-section">
            <div className="section-label">3D Hull</div>

            <div className="field-label">Fold</div>
            <select
              className="select-input"
              value={hull3D.foldDirection}
              onChange={(e) =>
                onChangeHull3D({ foldDirection: e.target.value as 'backward' | 'forward' })
              }
            >
              <option value="backward">Back (Convex)</option>
              <option value="forward">Forward</option>
            </select>

            <label className="check-row" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={warpSettings.swapSeamOuter}
                onChange={(e) => onChangeWarp({ swapSeamOuter: e.target.checked })}
              />
              <span>Join Outer Edges</span>
            </label>

            <SliderRow
              label="Fold"
              value={hull3D.foldProgress}
              min={0}
              max={1}
              step={0.01}
              displayValue={`${Math.round(hull3D.foldProgress * 100)}%`}
              onChange={(v) => onChangeHull3D({ foldProgress: v })}
            />

            <SliderRow
              label="V-Angle"
              value={hull3D.hullAngleDeg}
              min={22}
              max={85}
              step={1}
              displayValue={`${hull3D.hullAngleDeg}°`}
              onChange={(v) => onChangeHull3D({ hullAngleDeg: v })}
            />

            <SliderRow
              label="Belly"
              value={hull3D.hullBelly}
              min={0}
              max={1}
              step={0.02}
              displayValue={`${Math.round(hull3D.hullBelly * 100)}%`}
              onChange={(v) => onChangeHull3D({ hullBelly: v })}
            />

            <SliderRow
              label="Bow Sweep"
              value={hull3D.keelSweepDeg}
              min={-30}
              max={42}
              step={1}
              displayValue={`${hull3D.keelSweepDeg}°`}
              onChange={(v) => onChangeHull3D({ keelSweepDeg: v })}
            />

            <div className="divider" />
            <div className="section-label">Colors</div>

            <div className="color-row">
              <span>Net</span>
              <div className="color-picker-wrap">
                <input
                  type="color"
                  value={hull3D.hullColor}
                  onChange={(e) => onChangeHull3D({ hullColor: e.target.value })}
                />
                <code>{hull3D.hullColor}</code>
              </div>
            </div>
            <div className="swatch-row">
              {NET_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`swatch-dot ${
                    hull3D.hullColor.toLowerCase() === preset.value.toLowerCase() ? 'active' : ''
                  }`}
                  style={{ background: preset.value }}
                  title={`Net: ${preset.label}`}
                  onClick={() => onChangeHull3D({ hullColor: preset.value })}
                />
              ))}
            </div>

            <div className="color-row" style={{ marginTop: 4 }}>
              <span>Art</span>
              <div className="color-picker-wrap">
                <input
                  type="color"
                  value={hull3D.vinylColorOverride || detectPrimaryArtColor(warped)}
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
            <div className="swatch-row">
              <button
                type="button"
                className={`swatch-chip ${!hull3D.vinylColorOverride ? 'active' : ''}`}
                title="Original SVG colors"
                onClick={() => onChangeHull3D({ vinylColorOverride: '' })}
              >
                Auto
              </button>
              {ART_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`swatch-dot ${
                    hull3D.vinylColorOverride.toLowerCase() === preset.value.toLowerCase()
                      ? 'active'
                      : ''
                  }`}
                  style={{ background: preset.value }}
                  title={`Art: ${preset.label}`}
                  onClick={() => onChangeHull3D({ vinylColorOverride: preset.value })}
                />
              ))}
            </div>

            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.showSeamLine}
                onChange={(e) => onChangeHull3D({ showSeamLine: e.target.checked })}
              />
              <span>Seam Line</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.showWireframe}
                onChange={(e) => onChangeHull3D({ showWireframe: e.target.checked })}
              />
              <span>Wireframe</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.showGridFloor}
                onChange={(e) => onChangeHull3D({ showGridFloor: e.target.checked })}
              />
              <span>Floor Grid</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hull3D.autoRotate}
                onChange={(e) => onChangeHull3D({ autoRotate: e.target.checked })}
              />
              <span>Auto-Spin</span>
            </label>
          </div>
        )}

        {tab === 'export' && (
          <div className="panel-section">
            <div className="section-label">Scale</div>

            <div className="inline-inputs">
              <div className="input-col">
                <span className="field-label">Height</span>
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
              <strong>{physW.toFixed(1)} × {exportSettings.physicalHeight.toFixed(1)} {exportSettings.unit}</strong>
              {warpSettings.insetMarginMm > 0 && (
                <>
                  <br />
                  {warpSettings.insetMarginMm} mm inset
                </>
              )}
            </div>

            <div className="divider" />
            <div className="section-label">Format</div>

            <select
              className="select-input"
              value={exportSettings.style}
              onChange={(e) => onChangeExport({ style: e.target.value as ExportStyle })}
            >
              <option value="vinyl-cutcontour">Hairline Cut</option>
              <option value="filled-preview">Filled Vector</option>
            </select>

            {exportSettings.style === 'vinyl-cutcontour' && (
              <>
                <div className="color-row" style={{ marginTop: 8 }}>
                  <span>Cut Color</span>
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
                  label="Stroke"
                  value={exportSettings.cutStrokeWidthMm}
                  min={0.05}
                  max={1.0}
                  step={0.05}
                  displayValue={`${exportSettings.cutStrokeWidthMm.toFixed(2)} mm`}
                  onChange={(v) => onChangeExport({ cutStrokeWidthMm: v })}
                />
              </>
            )}

            <div className="field-label" style={{ marginTop: 8 }}>
              Panels
            </div>
            <select
              className="select-input"
              value={exportSettings.panels}
              onChange={(e) =>
                onChangeExport({ panels: e.target.value as 'both' | 'left' | 'right' })
              }
            >
              <option value="both">Both</option>
              <option value="left">Left Only</option>
              <option value="right">Right Only</option>
            </select>

            <label className="check-row" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={exportSettings.includeNetOutline}
                onChange={(e) => onChangeExport({ includeNetOutline: e.target.checked })}
              />
              <span>Net Outline</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={exportSettings.includeMarginGuide}
                onChange={(e) => onChangeExport({ includeMarginGuide: e.target.checked })}
              />
              <span>{warpSettings.insetMarginMm}mm Guide</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={exportSettings.includeRegistrationMarks}
                onChange={(e) =>
                  onChangeExport({ includeRegistrationMarks: e.target.checked })
                }
              />
              <span>Reg Marks</span>
            </label>

            <div className="stats-card">
              <div>
                <span>Paths</span>
                <strong>{warped.stats.leftPaths + warped.stats.rightPaths}</strong>
              </div>
              <div>
                <span>Curves</span>
                <strong>{warped.stats.outputSegments.toLocaleString()}</strong>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <button className="btn-primary-full" onClick={onDownloadSvg}>
          <Download size={15} />
          Export SVG
        </button>
      </div>
    </aside>
  );
};
