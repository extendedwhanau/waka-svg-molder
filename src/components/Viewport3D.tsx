import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Download,
  Play,
  Pause,
  RotateCcw,
  FlipHorizontal2,
  ArrowLeftRight,
  X,
} from 'lucide-react';
import { ExportSettings, Hull3DSettings, NetModel, WarpedResult } from '../lib/types';
import {
  buildWakaHullGroup,
  exportHullAsGLB,
  exportHullAsOBJ,
  renderSvgToCanvas,
} from '../lib/hull3d';
import { detectPrimaryArtColor, serializeWarpedSvg } from '../lib/warpEngine';

interface Viewport3DProps {
  net: NetModel;
  warped: WarpedResult;
  hull3D: Hull3DSettings;
  exportSettings: ExportSettings;
  swapSeamOuter: boolean;
  onChangeHull3D: (patch: Partial<Hull3DSettings>) => void;
  onToggleSwapSeam: () => void;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  net,
  warped,
  hull3D,
  exportSettings,
  swapSeamOuter,
  onChangeHull3D,
  onToggleSwapSeam,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  const hullGroupRef = useRef<THREE.Group | null>(null);
  const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const wireGroupRef = useRef<THREE.Group | null>(null);
  const seamLineRef = useRef<THREE.Line | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const textureCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const autoRotateRef = useRef(hull3D.autoRotate);
  autoRotateRef.current = hull3D.autoRotate;

  const [isAnimatingFold, setIsAnimatingFold] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F2F0EC');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      38,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.05,
      100
    );
    camera.position.set(3.8, 2.9, 6.4);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 2.0, 0);
    controls.minDistance = 1.2;
    controls.maxDistance = 16;
    controlsRef.current = controls;

    // Gallery studio lighting (clean warm-white architectural cyclorama)
    const hemi = new THREE.HemisphereLight('#ffffff', '#d6d3ce', 1.25);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.45);
    keyLight.position.set(4.5, 6.5, 6.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#f7f6f4', 0.9);
    fillLight.position.set(-5.0, 4.5, 4.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffffff', 0.65);
    rimLight.position.set(0.0, 4.0, -6.0);
    scene.add(rimLight);

    // Subtle warm-stone architectural floor grid
    const grid = new THREE.GridHelper(10, 20, '#CCCCCC', '#E4E2DD');
    grid.position.y = -0.01;
    scene.add(grid);
    gridRef.current = grid;

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.14,
      side: THREE.DoubleSide,
    });
    materialRef.current = mat;

    // Animation loop
    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.autoRotate = autoRotateRef.current;
      controls.autoRotateSpeed = 1.4;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      mat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild 3D Waka Hull geometry whenever net or 3D fold/shape parameters change
  useEffect(() => {
    const scene = sceneRef.current;
    const mat = materialRef.current;
    if (!scene || !mat) return;

    mat.side = hull3D.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    mat.needsUpdate = true;

    if (hullGroupRef.current) {
      scene.remove(hullGroupRef.current);
      hullGroupRef.current.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
      });
    }
    if (wireGroupRef.current) {
      scene.remove(wireGroupRef.current);
      wireGroupRef.current.traverse((obj) => {
        if ((obj as THREE.LineSegments).geometry) (obj as THREE.LineSegments).geometry.dispose();
      });
    }
    if (seamLineRef.current) {
      scene.remove(seamLineRef.current);
      seamLineRef.current.geometry.dispose();
    }

    const built = buildWakaHullGroup(net, hull3D, mat);
    scene.add(built.group);
    hullGroupRef.current = built.group;

    // Wireframe overlay
    const wireMat = new THREE.MeshBasicMaterial({
      color: '#1A1A1A',
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    });
    const wireGroup = new THREE.Group();
    wireGroup.add(new THREE.Mesh(built.leftGeom, wireMat));
    wireGroup.add(new THREE.Mesh(built.rightGeom, wireMat));
    wireGroup.visible = hull3D.showWireframe;
    scene.add(wireGroup);
    wireGroupRef.current = wireGroup;

    // Keel seam highlight curve
    const seamMat = new THREE.LineBasicMaterial({ color: '#0284c7' });
    const seamLine = new THREE.Line(built.seamGeom, seamMat);
    seamLine.visible = hull3D.showSeamLine;
    scene.add(seamLine);
    seamLineRef.current = seamLine;

    if (gridRef.current) {
      gridRef.current.visible = hull3D.showGridFloor;
    }

    return () => {
      wireMat.dispose();
      seamMat.dispose();
    };
  }, [
    net,
    hull3D.foldProgress,
    hull3D.foldDirection,
    hull3D.hullAngleDeg,
    hull3D.hullBelly,
    hull3D.keelSweepDeg,
    hull3D.doubleSided,
    hull3D.showWireframe,
    hull3D.showSeamLine,
    hull3D.showGridFloor,
  ]);

  // Bake high-res texture from warped SVG whenever warped vectors or colors change
  useEffect(() => {
    let cancelled = false;
    const mat = materialRef.current;
    if (!mat) return;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const svgStr = serializeWarpedSvg(net, warped, exportSettings, {
        forTextureBake: true,
        hullFillColor: hull3D.hullColor,
        vinylColorOverride: hull3D.vinylColorOverride || undefined,
      });

      const aspect = net.bbox.width / (net.bbox.height || 1);
      const texH = 2048;
      const texW = Math.max(512, Math.min(4096, Math.round(texH * aspect)));

      renderSvgToCanvas(svgStr, texW, texH)
        .then((canvas) => {
          if (cancelled) return;
          textureCanvasRef.current = canvas;
          const tex = new THREE.CanvasTexture(canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() || 8;
          tex.needsUpdate = true;

          const oldMap = mat.map;
          mat.map = tex;
          mat.needsUpdate = true;
          if (oldMap) oldMap.dispose();
        })
        .catch((err) => {
          console.error('Texture bake failed:', err);
        });
    }, 24);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [net, warped, hull3D.hullColor, hull3D.vinylColorOverride, exportSettings]);

  // Smooth fold animation loop when play button is active
  useEffect(() => {
    if (!isAnimatingFold) return;
    let raf = 0;
    const startTime = performance.now();
    const startVal = hull3D.foldProgress;
    const tick = (now: number) => {
      const elapsed = (now - startTime) / 1000;
      // Smooth sine ping-pong between 0 and 1
      const phase = Math.asin(Math.max(-1, Math.min(1, startVal * 2 - 1)));
      const next = (Math.sin(phase + elapsed * 1.15) + 1) * 0.5;
      onChangeHull3D({ foldProgress: Number(next.toFixed(3)) });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isAnimatingFold]);

  const setCameraPreset = (preset: 'hero' | 'front' | 'side' | 'top' | 'flat') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    ctrl.target.set(0, 2.05, 0);
    if (preset === 'hero') {
      cam.position.set(3.8, 2.9, 6.4);
    } else if (preset === 'front') {
      cam.position.set(0, 2.1, 7.2);
    } else if (preset === 'side') {
      cam.position.set(7.2, 2.1, 0.2);
    } else if (preset === 'top') {
      cam.position.set(0, 8.6, 1.6);
    } else if (preset === 'flat') {
      onChangeHull3D({ foldProgress: 0 });
      cam.position.set(0, 2.1, 7.4);
    }
    ctrl.update();
  };

  const handleExportGLB = async () => {
    if (!hullGroupRef.current) return;
    setExporting(true);
    try {
      const blob = await exportHullAsGLB(hullGroupRef.current);
      downloadBlob(blob, 'waka-hull-sculpture.glb');
    } catch (err) {
      console.error('GLB export error:', err);
    } finally {
      setExporting(false);
    }
  };

  const handleExportOBJ = () => {
    if (!hullGroupRef.current) return;
    const objBlob = exportHullAsOBJ(hullGroupRef.current);
    downloadBlob(objBlob, 'waka-hull-sculpture.obj');
    if (textureCanvasRef.current) {
      textureCanvasRef.current.toBlob((pngBlob) => {
        if (pngBlob) downloadBlob(pngBlob, 'waka-hull-texture.png');
      }, 'image/png');
    }
  };

  return (
    <div className="viewport-panel">
      <div className="viewport-toolbar">
        <div className="toolbar-group">
          <span className="viewport-badge emerald">
            <Box size={12} /> 3D HULL
          </span>
          <div className="segmented-mini">
            <button onClick={() => setCameraPreset('hero')}>3/4</button>
            <button onClick={() => setCameraPreset('front')}>Keel</button>
            <button onClick={() => setCameraPreset('side')}>Side</button>
            <button onClick={() => setCameraPreset('top')}>Top</button>
            <button onClick={() => setCameraPreset('flat')}>Flat</button>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            className={`icon-pill ${hull3D.foldDirection === 'forward' ? 'active pink' : ''}`}
            onClick={() =>
              onChangeHull3D({
                foldDirection: hull3D.foldDirection === 'backward' ? 'forward' : 'backward',
              })
            }
            title="Flip Fold"
          >
            <FlipHorizontal2 size={13} />{' '}
            {hull3D.foldDirection === 'backward' ? 'Back' : 'Forward'}
          </button>
          <button
            className={`icon-pill ${swapSeamOuter ? 'active' : ''}`}
            onClick={onToggleSwapSeam}
            title="Swap Seam"
          >
            {swapSeamOuter ? 'Outer' : 'Inner'}
          </button>
          <button
            className={`icon-pill ${hull3D.autoRotate ? 'active' : ''}`}
            onClick={() => onChangeHull3D({ autoRotate: !hull3D.autoRotate })}
            title="Auto-Spin"
          >
            <RotateCcw size={13} /> Spin
          </button>
          <button
            className="icon-pill accent"
            onClick={handleExportGLB}
            disabled={exporting}
            title="Export GLB"
          >
            <Download size={13} /> {exporting ? '…' : 'GLB'}
          </button>
          <button
            className="icon-pill"
            onClick={handleExportOBJ}
            title="Export OBJ + PNG"
          >
            OBJ
          </button>
        </div>
      </div>

      <div className="three-stage">
        <div ref={mountRef} className="three-mount" />

        {/* Live Net & Art Color HUD */}
        {(() => {
          const activeArtColor = hull3D.vinylColorOverride || detectPrimaryArtColor(warped);
          return (
            <div className="color-hud">
              <label className="hud-color-btn" title="Net color">
                <span className="hud-swatch" style={{ background: hull3D.hullColor }} />
                <span>Net</span>
                <input
                  type="color"
                  value={hull3D.hullColor}
                  onChange={(e) => onChangeHull3D({ hullColor: e.target.value })}
                />
              </label>

              <button
                className="hud-icon-btn"
                title="Swap Net & Art colors"
                onClick={() =>
                  onChangeHull3D({
                    hullColor: activeArtColor,
                    vinylColorOverride: hull3D.hullColor,
                  })
                }
              >
                <ArrowLeftRight size={12} />
              </button>

              <label className="hud-color-btn" title="Art color">
                <span className="hud-swatch" style={{ background: activeArtColor }} />
                <span>Art</span>
                <input
                  type="color"
                  value={activeArtColor}
                  onChange={(e) => onChangeHull3D({ vinylColorOverride: e.target.value })}
                />
              </label>

              {hull3D.vinylColorOverride && (
                <button
                  className="hud-icon-btn"
                  title="Reset art to original SVG color"
                  onClick={() => onChangeHull3D({ vinylColorOverride: '' })}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })()}

        {/* Interactive Fold Bar Floating Overlay */}
        <div className="fold-hud">
          <button
            className="fold-play-btn"
            onClick={() => setIsAnimatingFold((v) => !v)}
            title={isAnimatingFold ? 'Pause' : 'Play'}
          >
            {isAnimatingFold ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <div className="fold-slider-wrap">
            <div className="fold-labels">
              <span>Flat</span>
              <span className="fold-pct">{Math.round(hull3D.foldProgress * 100)}%</span>
              <span>3D</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.005}
              value={hull3D.foldProgress}
              onChange={(e) => {
                setIsAnimatingFold(false);
                onChangeHull3D({ foldProgress: parseFloat(e.target.value) });
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
