import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Layers, Box, AlertCircle } from 'lucide-react';
import {
  ExportSettings,
  Hull3DSettings,
  WarpSettings,
} from './lib/types';
import { parseSvgString } from './lib/svgParser';
import { analyzeNetSvg } from './lib/netAnalyzer';
import { serializeWarpedSvg, warpArtworkToNet } from './lib/warpEngine';
import {
  SAMPLE_FABRICATOR_NET_SVG,
  SAMPLE_FULL_ARTWORK_SVG,
  SAMPLE_HALF_ARTWORK_SVG,
} from './lib/sampleData';
import { loadSettingsSync, loadWorkspace, saveWorkspace } from './lib/storage';
import { ControlSidebar } from './components/ControlSidebar';
import { Viewport2D } from './components/Viewport2D';
import { Viewport3D } from './components/Viewport3D';

const DEFAULT_WARP: WarpSettings = {
  sourceSplitMode: 'full-split',
  envelopeMode: 'auto-convex',
  mappingMode: 'arc-length',
  flipNetVertical: false,
  flipArtVertical: false,
  swapSeamOuter: false,
  centerlineOffset: 0,
  uBias: 1.0,
  ogivePower: 1.85,
  insetMarginMm: 15,
  insetSkipKeelSeam: false,
  innerInset: 0.0,
  outerInset: 0.0,
  bottomInset: 0.0,
  topInset: 0.0,
  curveTolerance: 0.35,
  mirrorLeftPanel: true,
};

const DEFAULT_HULL3D: Hull3DSettings = {
  foldProgress: 1.0,
  foldDirection: 'backward',
  hullAngleDeg: 46,
  hullBelly: 0.55,
  keelSweepDeg: 18,
  hullColor: '#12141a',
  vinylColorOverride: '',
  showWireframe: false,
  showSeamLine: true,
  showGridFloor: true,
  autoRotate: false,
  doubleSided: true,
};

const DEFAULT_EXPORT: ExportSettings = {
  unit: 'mm',
  physicalHeight: 2400,
  style: 'filled-preview',
  cutStrokeColor: '#ff0080',
  cutStrokeWidthMm: 0.25,
  includeNetOutline: true,
  includeMarginGuide: true,
  includeRegistrationMarks: true,
  panels: 'both',
};

type WorkspaceLayout = 'both' | '2d' | '3d';

export const App: React.FC = () => {
  const initialSync = useMemo(() => loadSettingsSync(), []);

  const [hydrated, setHydrated] = useState(false);
  const [netRaw, setNetRaw] = useState(SAMPLE_FABRICATOR_NET_SVG);
  const [netFileName, setNetFileName] = useState('sample-waka-net.svg');
  const [artRaw, setArtRaw] = useState(SAMPLE_FULL_ARTWORK_SVG);
  const [artFileName, setArtFileName] = useState('sample-kowhaiwhai-full.svg');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [warpSettings, setWarpSettings] = useState<WarpSettings>(() => ({
    ...DEFAULT_WARP,
    ...(initialSync?.warpSettings || {}),
  }));
  const [hull3D, setHull3D] = useState<Hull3DSettings>(() => ({
    ...DEFAULT_HULL3D,
    ...(initialSync?.hull3D || {}),
  }));
  const [exportSettings, setExportSettings] = useState<ExportSettings>(() => ({
    ...DEFAULT_EXPORT,
    ...(initialSync?.exportSettings || {}),
  }));
  const [layout, setLayout] = useState<WorkspaceLayout>(initialSync?.layout || 'both');

  // Restore last saved SVGs & settings from IndexedDB before persisting anything
  useEffect(() => {
    let active = true;
    loadWorkspace()
      .then((saved) => {
        if (!active || !saved) return;
        if (saved.netRaw) {
          try {
            analyzeNetSvg(parseSvgString(saved.netRaw));
            setNetRaw(saved.netRaw);
            if (saved.netFileName) setNetFileName(saved.netFileName);
          } catch {
            // Fall back to default sample net if saved net was corrupted
          }
        }
        if (saved.artRaw) {
          try {
            const p = parseSvgString(saved.artRaw);
            if (p.shapes.length > 0) {
              setArtRaw(saved.artRaw);
              if (saved.artFileName) setArtFileName(saved.artFileName);
            }
          } catch {
            // Fall back to default sample art if saved art was corrupted
          }
        }
        if (saved.warpSettings) {
          setWarpSettings((prev) => ({ ...prev, ...saved.warpSettings }));
        }
        if (saved.hull3D) {
          setHull3D((prev) => ({ ...prev, ...saved.hull3D }));
        }
        if (saved.exportSettings) {
          setExportSettings((prev) => ({ ...prev, ...saved.exportSettings }));
        }
        if (saved.layout) {
          setLayout(saved.layout);
        }
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-save last art, net, and settings whenever anything changes after hydration
  const saveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveWorkspace({
        netRaw,
        netFileName,
        artRaw,
        artFileName,
        warpSettings,
        hull3D,
        exportSettings,
        layout,
      });
    }, 180);
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [hydrated, netRaw, netFileName, artRaw, artFileName, warpSettings, hull3D, exportSettings, layout]);

  const parsedNet = useMemo(() => {
    try {
      return parseSvgString(netRaw);
    } catch (err) {
      return null;
    }
  }, [netRaw]);

  const parsedArt = useMemo(() => {
    try {
      return parseSvgString(artRaw);
    } catch (err) {
      return null;
    }
  }, [artRaw]);

  const netModel = useMemo(() => {
    if (!parsedNet) return null;
    try {
      return analyzeNetSvg(parsedNet, {
        flipVertical: warpSettings.flipNetVertical,
        swapSeamOuter: warpSettings.swapSeamOuter,
      });
    } catch (err) {
      return null;
    }
  }, [parsedNet, warpSettings.flipNetVertical, warpSettings.swapSeamOuter]);

  const warped = useMemo(() => {
    if (!parsedArt || !netModel) return null;
    return warpArtworkToNet(parsedArt, netModel, warpSettings, exportSettings);
  }, [parsedArt, netModel, warpSettings, exportSettings.physicalHeight, exportSettings.unit]);

  const handleUploadNet = (text: string, filename: string) => {
    try {
      const p = parseSvgString(text);
      analyzeNetSvg(p); // validate before committing
      setNetRaw(text);
      setNetFileName(filename);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        `Net SVG error (${filename}): ${err instanceof Error ? err.message : 'Invalid SVG'}`
      );
    }
  };

  const handleUploadArt = (text: string, filename: string) => {
    try {
      const p = parseSvgString(text);
      if (p.shapes.length === 0) {
        throw new Error('No vector shapes (<path>, <polygon>, etc.) found in SVG.');
      }
      setArtRaw(text);
      setArtFileName(filename);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        `Artwork SVG error (${filename}): ${err instanceof Error ? err.message : 'Invalid SVG'}`
      );
    }
  };

  const handleLoadSample = (kind: 'net' | 'full-art' | 'half-art') => {
    setErrorMsg(null);
    if (kind === 'net') {
      setNetRaw(SAMPLE_FABRICATOR_NET_SVG);
      setNetFileName('sample-waka-net.svg');
    } else if (kind === 'full-art') {
      setArtRaw(SAMPLE_FULL_ARTWORK_SVG);
      setArtFileName('sample-kowhaiwhai-full.svg');
      setWarpSettings((s) => ({ ...s, sourceSplitMode: 'full-split' }));
    } else {
      setArtRaw(SAMPLE_HALF_ARTWORK_SVG);
      setArtFileName('sample-kowhaiwhai-right-half.svg');
      setWarpSettings((s) => ({ ...s, sourceSplitMode: 'right-half-mirror' }));
    }
  };

  const handleDownloadSvg = () => {
    if (!netModel || !warped) return;
    const svgOut = serializeWarpedSvg(netModel, warped, exportSettings);
    const blob = new Blob([svgOut], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const suffix =
      exportSettings.style === 'vinyl-cutcontour' ? 'vinyl-cutcontour' : 'molded-net';
    a.download = `waka-${suffix}-${exportSettings.panels}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!hydrated) {
    return <div className="app-shell" />;
  }

  if (!netModel || !parsedArt || !warped) {
    return (
      <div className="fatal-state">
        <p>Could not initialize SVG geometry. Please reload.</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <ControlSidebar
        netFileName={netFileName}
        artFileName={artFileName}
        net={netModel}
        warped={warped}
        warpSettings={warpSettings}
        hull3D={hull3D}
        exportSettings={exportSettings}
        onUploadNetSvg={handleUploadNet}
        onUploadArtSvg={handleUploadArt}
        onLoadSample={handleLoadSample}
        onChangeWarp={(patch) => setWarpSettings((prev) => ({ ...prev, ...patch }))}
        onChangeHull3D={(patch) => setHull3D((prev) => ({ ...prev, ...patch }))}
        onChangeExport={(patch) => setExportSettings((prev) => ({ ...prev, ...patch }))}
        onResetWarp={() => setWarpSettings(DEFAULT_WARP)}
        onDownloadSvg={handleDownloadSvg}
      />

      <main className="workspace-main">
        <header className="top-bar">
          <div className="top-bar-left">
            {errorMsg ? (
              <div className="error-pill">
                <AlertCircle size={14} /> {errorMsg}
                <button onClick={() => setErrorMsg(null)}>×</button>
              </div>
            ) : (
              <div className="status-summary">
                <span className="pill-tag">
                  <strong>
                    {warpSettings.sourceSplitMode === 'full-split'
                      ? 'Full Split'
                      : warpSettings.sourceSplitMode === 'right-half-mirror'
                      ? 'Right Mirror'
                      : warpSettings.sourceSplitMode === 'left-half-mirror'
                      ? 'Left Mirror'
                      : 'Full Repeat'}
                  </strong>
                </span>
                <span className="pill-tag">
                  <strong>{warpSettings.insetMarginMm} mm</strong> inset
                </span>
                <span className="pill-tag">
                  <strong>
                    {warpSettings.mappingMode === 'arc-length'
                      ? 'Arc-Length'
                      : warpSettings.mappingMode === 'y-aligned'
                      ? 'Horizontal Y'
                      : 'Geodesic'}
                  </strong>
                </span>
              </div>
            )}
          </div>

          <div className="layout-switcher">
            <button
              className={layout === 'both' ? 'active' : ''}
              onClick={() => setLayout('both')}
            >
              <Columns2 size={13} /> Split
            </button>
            <button
              className={layout === '2d' ? 'active' : ''}
              onClick={() => setLayout('2d')}
            >
              <Layers size={13} /> 2D
            </button>
            <button
              className={layout === '3d' ? 'active' : ''}
              onClick={() => setLayout('3d')}
            >
              <Box size={13} /> 3D
            </button>
          </div>
        </header>

        <div className={`workspace-viewports layout-${layout}`}>
          {(layout === 'both' || layout === '2d') && (
            <Viewport2D
              net={netModel}
              artSvg={parsedArt}
              warped={warped}
              warpSettings={warpSettings}
            />
          )}
          {(layout === 'both' || layout === '3d') && (
            <Viewport3D
              net={netModel}
              warped={warped}
              hull3D={hull3D}
              exportSettings={exportSettings}
              swapSeamOuter={warpSettings.swapSeamOuter}
              onChangeHull3D={(patch) => setHull3D((prev) => ({ ...prev, ...patch }))}
              onToggleSwapSeam={() =>
                setWarpSettings((prev) => ({ ...prev, swapSeamOuter: !prev.swapSeamOuter }))
              }
            />
          )}
        </div>
      </main>
    </div>
  );
};
