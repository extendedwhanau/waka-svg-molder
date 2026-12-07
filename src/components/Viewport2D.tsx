import React, { useMemo, useRef, useState } from 'react';
import { Eye, Grid, Maximize2, Scissors, Layers, Columns2 } from 'lucide-react';
import { NetModel, ParsedSvg, WarpSettings, WarpedResult } from '../lib/types';
import { subPathsToPathD } from '../lib/svgParser';
import { findVForArcFraction, samplePanelAtV } from '../lib/netAnalyzer';

interface Viewport2DProps {
  net: NetModel;
  artSvg: ParsedSvg;
  warped: WarpedResult;
  warpSettings: WarpSettings;
}

type View2DMode = 'output' | 'source' | 'split';

export const Viewport2D: React.FC<Viewport2DProps> = ({
  net,
  artSvg,
  warped,
  warpSettings,
}) => {
  const [mode, setMode] = useState<View2DMode>('split');
  const [showWarpGrid, setShowWarpGrid] = useState(true);
  const [showNetFill, setShowNetFill] = useState(true);
  const [cutPreview, setCutPreview] = useState(false);
  const [showSeamHighlight, setShowSeamHighlight] = useState(true);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
  });

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.35, Math.min(8, z * factor)));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.px + (e.clientX - dragRef.current.sx),
      y: dragRef.current.py + (e.clientY - dragRef.current.sy),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Precompute net panel path strings + curved seam highlight paths + UV warp grid
  const netOverlay = useMemo(() => {
    const leftD = subPathsToPathD([net.leftPanel.subpath], 2);
    const rightD = subPathsToPathD([net.rightPanel.subpath], 2);

    const buildPolylineD = (xs: number[], ys: number[], step = 4) => {
      const pts: string[] = [];
      for (let i = 0; i < xs.length; i += step) {
        pts.push(`${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)} ${ys[i].toFixed(1)}`);
      }
      const last = xs.length - 1;
      pts.push(`L${xs[last].toFixed(1)} ${ys[last].toFixed(1)}`);
      return pts.join(' ');
    };

    const leftSeamD = buildPolylineD(net.leftPanel.xInner, net.leftPanel.yValues);
    const rightSeamD = buildPolylineD(net.rightPanel.xInner, net.rightPanel.yValues);
    const leftInsetD = subPathsToPathD([warped.insetLeftPanel.subpath], 2);
    const rightInsetD = subPathsToPathD([warped.insetRightPanel.subpath], 2);

    // Build UV distortion grid lines inside each inset target panel
    const gridLines: string[] = [];
    const panels = [warped.insetLeftPanel, warped.insetRightPanel];
    for (const panel of panels) {
      // Constant u meridians (vertical lines warped into curved panel)
      for (let ui = 1; ui <= 5; ui++) {
        const uRaw = ui / 6;
        const uBiased = Math.pow(uRaw, warpSettings.uBias);
        const u = warpSettings.innerInset + uBiased * (1 - warpSettings.innerInset - warpSettings.outerInset);
        const pts: string[] = [];
        for (let vi = 0; vi <= 40; vi++) {
          const vBase = warpSettings.bottomInset + (vi / 40) * (1 - warpSettings.bottomInset - warpSettings.topInset);
          let vNet = vBase;
          if (warpSettings.mappingMode === 'arc-length') {
            vNet = findVForArcFraction(panel.innerArc, panel.totalInnerArc, vBase);
          } else if (warpSettings.mappingMode === 'coons-geodesic') {
            const vIn = findVForArcFraction(panel.innerArc, panel.totalInnerArc, vBase);
            const vOut = findVForArcFraction(panel.outerArc, panel.totalOuterArc, vBase);
            vNet = vIn + (vOut - vIn) * u;
          }
          const sp = samplePanelAtV(panel, vNet);
          const x = sp.xInner + u * (sp.xOuter - sp.xInner);
          pts.push(`${vi === 0 ? 'M' : 'L'}${x.toFixed(1)} ${sp.y.toFixed(1)}`);
        }
        gridLines.push(pts.join(' '));
      }
      // Constant v parallels
      for (let vi = 1; vi <= 9; vi++) {
        const vBase = warpSettings.bottomInset + (vi / 10) * (1 - warpSettings.bottomInset - warpSettings.topInset);
        const pts: string[] = [];
        for (let ui = 0; ui <= 16; ui++) {
          const u = warpSettings.innerInset + (ui / 16) * (1 - warpSettings.innerInset - warpSettings.outerInset);
          let vNet = vBase;
          if (warpSettings.mappingMode === 'arc-length') {
            vNet = findVForArcFraction(panel.innerArc, panel.totalInnerArc, vBase);
          } else if (warpSettings.mappingMode === 'coons-geodesic') {
            const vIn = findVForArcFraction(panel.innerArc, panel.totalInnerArc, vBase);
            const vOut = findVForArcFraction(panel.outerArc, panel.totalOuterArc, vBase);
            vNet = vIn + (vOut - vIn) * u;
          }
          const sp = samplePanelAtV(panel, vNet);
          const x = sp.xInner + u * (sp.xOuter - sp.xInner);
          pts.push(`${ui === 0 ? 'M' : 'L'}${x.toFixed(1)} ${sp.y.toFixed(1)}`);
        }
        gridLines.push(pts.join(' '));
      }
    }

    return { leftD, rightD, leftSeamD, rightSeamD, leftInsetD, rightInsetD, gridLines };
  }, [net, warpSettings, warped.insetLeftPanel, warped.insetRightPanel]);

  // Precompute source envelope outline SVG paths
  const sourceOverlay = useMemo(() => {
    const env = warped.sourceEnvelope;
    const buildCurve = (xs: number[], ys: number[]) => {
      const pts: string[] = [];
      for (let i = 0; i < xs.length; i += 4) {
        pts.push(`${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)} ${ys[i].toFixed(1)}`);
      }
      const last = xs.length - 1;
      pts.push(`L${xs[last].toFixed(1)} ${ys[last].toFixed(1)}`);
      return pts.join(' ');
    };
    const leftEnvD = buildCurve(env.leftOuterX, env.yValues);
    const rightEnvD = buildCurve(env.rightOuterX, env.yValues);

    const artPaths = artSvg.shapes.map((sh) => ({
      id: sh.id,
      d: subPathsToPathD(sh.subpaths, 1),
      style: sh.style,
    }));

    return { leftEnvD, rightEnvD, artPaths, env };
  }, [artSvg, warped.sourceEnvelope]);

  // Precompute warped path strings
  const warpedPaths = useMemo(() => {
    const mapShapes = (shapes: typeof warped.leftShapes) =>
      shapes.map((sh, i) => ({
        key: `${sh.id}-${i}`,
        d: subPathsToPathD(sh.subpaths, 2),
        style: sh.style,
      }));
    return {
      left: mapShapes(warped.leftShapes),
      right: mapShapes(warped.rightShapes),
    };
  }, [warped]);

  const netPad = Math.max(net.bbox.width, net.bbox.height) * 0.06;
  const netVB = `${net.bbox.minX - netPad} ${net.bbox.minY - netPad} ${net.bbox.width + netPad * 2} ${net.bbox.height + netPad * 2}`;

  const artB = artSvg.contentBBox;
  const artPad = Math.max(artB.width, artB.height) * 0.08;
  const artVB = `${artB.minX - artPad} ${artB.minY - artPad} ${artB.width + artPad * 2} ${artB.height + artPad * 2}`;

  const renderOutputSvg = () => (
    <svg
      viewBox={netVB}
      className="cad-svg"
      style={{
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
      }}
    >
      {/* Net Base Panels */}
      <g id="preview-net-panels">
        <path
          d={netOverlay.leftD}
          fill={showNetFill ? '#1A1A1A' : 'rgba(26, 26, 26, 0.04)'}
          stroke="#1A1A1A"
          strokeOpacity={showNetFill ? 0.9 : 0.45}
          strokeWidth={Math.max(1.2, net.bbox.width * 0.002)}
        />
        <path
          d={netOverlay.rightD}
          fill={showNetFill ? '#1A1A1A' : 'rgba(26, 26, 26, 0.04)'}
          stroke="#1A1A1A"
          strokeOpacity={showNetFill ? 0.9 : 0.45}
          strokeWidth={Math.max(1.2, net.bbox.width * 0.002)}
        />
      </g>

      {/* Warped Left & Right Vector Artwork */}
      <g id="preview-warped-left">
        {warpedPaths.left.map((p) => (
          <path
            key={p.key}
            d={p.d}
            fill={cutPreview ? 'none' : p.style.fill}
            stroke={cutPreview ? '#ff2a85' : p.style.stroke}
            strokeWidth={cutPreview ? Math.max(1.0, net.bbox.width * 0.0018) : p.style.strokeWidth}
            fillRule={p.style.fillRule as 'nonzero' | 'evenodd'}
            opacity={p.style.opacity}
          />
        ))}
      </g>
      <g id="preview-warped-right">
        {warpedPaths.right.map((p) => (
          <path
            key={p.key}
            d={p.d}
            fill={cutPreview ? 'none' : p.style.fill}
            stroke={cutPreview ? '#ff2a85' : p.style.stroke}
            strokeWidth={cutPreview ? Math.max(1.0, net.bbox.width * 0.0018) : p.style.strokeWidth}
            fillRule={p.style.fillRule as 'nonzero' | 'evenodd'}
            opacity={p.style.opacity}
          />
        ))}
      </g>

      {/* Warp UV Grid Overlay */}
      {showWarpGrid && (
        <g
          stroke={showNetFill ? 'rgba(255, 255, 255, 0.24)' : 'rgba(26, 26, 26, 0.22)'}
          strokeWidth={Math.max(0.9, net.bbox.width * 0.0014)}
          fill="none"
        >
          {netOverlay.gridLines.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      )}

      {/* 15mm Physical Inset Margin Boundary */}
      {warped.insetSvgUnits > 0.01 && (
        <g
          id="preview-inset-margin"
          fill="none"
          stroke="#10b981"
          strokeWidth={Math.max(1.6, net.bbox.width * 0.0026)}
          strokeDasharray="6 4"
        >
          <path d={netOverlay.leftInsetD} />
          <path d={netOverlay.rightInsetD} />
        </g>
      )}

      {/* Keel Seam Highlight */}
      {showSeamHighlight && (
        <g fill="none" stroke="#0284c7" strokeWidth={Math.max(2.4, net.bbox.width * 0.0038)} strokeLinecap="round">
          <path d={netOverlay.leftSeamD} strokeDasharray="8 6" />
          <path d={netOverlay.rightSeamD} strokeDasharray="8 6" />
          <circle
            cx={net.leftPanel.baseInnerPoint.x}
            cy={net.leftPanel.baseInnerPoint.y}
            r={Math.max(5, net.bbox.width * 0.009)}
            fill="#0284c7"
            stroke="#FFFFFF"
            strokeWidth={2}
          />
          <circle
            cx={net.rightPanel.baseInnerPoint.x}
            cy={net.rightPanel.baseInnerPoint.y}
            r={Math.max(5, net.bbox.width * 0.009)}
            fill="#0284c7"
            stroke="#FFFFFF"
            strokeWidth={2}
          />
        </g>
      )}
    </svg>
  );

  const renderSourceSvg = () => (
    <svg
      viewBox={artVB}
      className="cad-svg"
      style={{
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
      }}
    >
      {/* Source Artwork */}
      <g>
        {sourceOverlay.artPaths.map((p, idx) => (
          <path
            key={`${p.id}-${idx}`}
            d={p.d}
            fill={p.style.fill}
            stroke={p.style.stroke}
            strokeWidth={p.style.strokeWidth}
            fillRule={p.style.fillRule as 'nonzero' | 'evenodd'}
            opacity={p.style.opacity}
          />
        ))}
      </g>

      {/* Detected Source Envelope & Centerline */}
      <g fill="none">
        {(warpSettings.sourceSplitMode !== 'right-half-mirror') && (
          <path
            d={sourceOverlay.leftEnvD}
            stroke="#f59e0b"
            strokeWidth={Math.max(2, artB.width * 0.005)}
            strokeDasharray="10 6"
          />
        )}
        {(warpSettings.sourceSplitMode !== 'left-half-mirror') && (
          <path
            d={sourceOverlay.rightEnvD}
            stroke="#f59e0b"
            strokeWidth={Math.max(2, artB.width * 0.005)}
            strokeDasharray="10 6"
          />
        )}
        <line
          x1={sourceOverlay.env.centerX}
          y1={artB.minY - artPad * 0.4}
          x2={sourceOverlay.env.centerX}
          y2={artB.maxY + artPad * 0.4}
          stroke="#0284c7"
          strokeWidth={Math.max(2.2, artB.width * 0.0055)}
          strokeDasharray="12 6"
        />
      </g>
    </svg>
  );

  return (
    <div className="viewport-panel">
      <div className="viewport-toolbar">
        <div className="toolbar-group">
          <span className="viewport-badge">2D VECTOR NET</span>
          <div className="segmented-mini">
            <button className={mode === 'split' ? 'active' : ''} onClick={() => setMode('split')} title="Side-by-side Source & Molded Net">
              <Columns2 size={13} /> Split
            </button>
            <button className={mode === 'output' ? 'active' : ''} onClick={() => setMode('output')} title="Molded Net Output">
              <Layers size={13} /> Molded Net
            </button>
            <button className={mode === 'source' ? 'active' : ''} onClick={() => setMode('source')} title="Source Artwork & Envelope">
              <Eye size={13} /> Source
            </button>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            className={`icon-pill ${showWarpGrid ? 'active' : ''}`}
            onClick={() => setShowWarpGrid((v) => !v)}
            title="Toggle UV Distortion Grid"
          >
            <Grid size={13} /> Grid
          </button>
          <button
            className={`icon-pill ${showNetFill ? 'active' : ''}`}
            onClick={() => setShowNetFill((v) => !v)}
            title="Toggle Dark Hull Net Fill"
          >
            Fill
          </button>
          <button
            className={`icon-pill ${showSeamHighlight ? 'active' : ''}`}
            onClick={() => setShowSeamHighlight((v) => !v)}
            title="Highlight Center Keel Seam"
          >
            Seam
          </button>
          <button
            className={`icon-pill ${cutPreview ? 'active pink' : ''}`}
            onClick={() => setCutPreview((v) => !v)}
            title="Preview Vinyl Cutter Hairline Paths"
          >
            <Scissors size={13} /> Cut Lines
          </button>
          <button className="icon-pill" onClick={resetView} title="Reset Zoom & Pan">
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      <div
        className={`cad-stage ${mode === 'split' ? 'split' : ''}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        {(mode === 'source' || mode === 'split') && (
          <div className="cad-pane">
            <div className="pane-caption">
              <span>Source Artwork</span>
              <span className="caption-legend">
                <i className="dot cyan" /> Centerline
                <i className="dot amber" /> Source Envelope
              </span>
            </div>
            {renderSourceSvg()}
          </div>
        )}
        {(mode === 'output' || mode === 'split') && (
          <div className="cad-pane">
            <div className="pane-caption">
              <span>Molded Fabricator Net (Vinyl Vector)</span>
              <span className="caption-legend">
                <i className="dot cyan" /> Keel Seam
                {warpSettings.insetMarginMm > 0 && (
                  <>
                    <i className="dot emerald" /> {warpSettings.insetMarginMm}mm Inset
                  </>
                )}
              </span>
            </div>
            {renderOutputSvg()}
          </div>
        )}

        <div className="cad-statusbar">
          <span>{warped.stats.outputSegments.toLocaleString()} cubic segments</span>
          <span>{warped.stats.leftPaths + warped.stats.rightPaths} vector paths</span>
          <span>warped in {warped.stats.computeMs.toFixed(1)} ms</span>
          <span>{Math.round(zoom * 100)}%</span>
        </div>
      </div>
    </div>
  );
};
