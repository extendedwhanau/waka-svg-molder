import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { Hull3DSettings, NetModel, PanelProfile } from './types';
import { samplePanelAtV } from './netAnalyzer';

const U_STEPS = 32;
const V_STEPS = 72;
const TARGET_HULL_HEIGHT = 4.2;

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

interface KeelSample {
  y: number;
  z: number;
  theta: number;
}

function buildKeelCurve(
  net: NetModel,
  scale: number,
  sweepDeg: number,
  zDir: number
): KeelSample[] {
  const samples: KeelSample[] = new Array(V_STEPS + 1);
  const sweepRad = (sweepDeg * Math.PI) / 180;

  let curY = 0;
  let curZ = 0;
  samples[0] = { y: 0, z: 0, theta: 0 };

  let prevAvgArc = 0;
  for (let j = 1; j <= V_STEPS; j++) {
    const v = j / V_STEPS;
    // Interpolate average cumulative inner seam arc length of left and right panels
    const fL = v * net.leftPanel.sampleCount;
    const iL = Math.min(net.leftPanel.sampleCount - 1, Math.floor(fL));
    const tL = fL - iL;
    const arcL = net.leftPanel.innerArc[iL] + (net.leftPanel.innerArc[iL + 1] - net.leftPanel.innerArc[iL]) * tL;

    const fR = v * net.rightPanel.sampleCount;
    const iR = Math.min(net.rightPanel.sampleCount - 1, Math.floor(fR));
    const tR = fR - iR;
    const arcR = net.rightPanel.innerArc[iR] + (net.rightPanel.innerArc[iR + 1] - net.rightPanel.innerArc[iR]) * tR;

    const avgArc = ((arcL + arcR) * 0.5) * scale;
    const ds = Math.max(0, avgArc - prevAvgArc);
    prevAvgArc = avgArc;

    // Positive sweepDeg curves the keel convexly toward the hull cavity (-zDir) like a true Waka bow
    const thetaMid = sweepRad * Math.pow((j - 0.5) / V_STEPS, 1.35);
    curY += Math.cos(thetaMid) * ds;
    curZ -= zDir * Math.sin(thetaMid) * ds;

    const theta = sweepRad * Math.pow(v, 1.35);
    samples[j] = { y: curY, z: curZ, theta };
  }

  return samples;
}

function buildPanelGeometry(
  panel: PanelProfile,
  net: NetModel,
  keel: KeelSample[],
  scale: number,
  settings: Hull3DSettings,
  zDir: number
): THREE.BufferGeometry {
  const rows = V_STEPS + 1;
  const cols = U_STEPS + 1;
  const vertCount = rows * cols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const fold = smoothstep(settings.foldProgress);
  const sign = panel.xOuter[0] >= panel.xInner[0] ? 1 : -1;
  const isOuterSeam =
    (panel.side === 'right' && sign < 0) || (panel.side === 'left' && sign > 0);
  const alpha0 = (Math.max(15, Math.min(89, settings.hullAngleDeg)) * Math.PI) / 180;
  const belly = Math.max(0, Math.min(1, settings.hullBelly));

  const bb = net.bbox;
  const bbW = bb.width || 1;
  const bbH = bb.height || 1;

  for (let j = 0; j < rows; j++) {
    const v = j / V_STEPS;
    const sp = samplePanelAtV(panel, v);
    const panelWidth2D = Math.abs(sp.xOuter - sp.xInner);
    const wPhys = panelWidth2D * scale;
    const k = keel[j];
    const sinT = Math.sin(k.theta);
    const cosT = Math.cos(k.theta);

    // Pre-integrate curved transverse rib preserving exact arc length = wPhys
    const ribX = new Float32Array(cols);
    const ribAft = new Float32Array(cols);
    const duLen = wPhys / U_STEPS;
    for (let i = 1; i < cols; i++) {
      const uMid = (i - 0.5) / U_STEPS;
      // Start at alpha0 at keel, curve gracefully aft with belly parameter
      const phi = Math.max(0.06, alpha0 - belly * 1.05 * uMid);
      ribX[i] = ribX[i - 1] + Math.sin(phi) * duLen;
      ribAft[i] = ribAft[i - 1] + Math.cos(phi) * duLen;
    }

    for (let i = 0; i < cols; i++) {
      const u = i / U_STEPS;
      const idx = j * cols + i;

      // Exact 2D flat net position
      const x2d = sp.xInner + u * (sp.xOuter - sp.xInner);
      const y2d = sp.y;

      const flatX = (x2d - net.seamCenterX) * scale;
      const flatY = Math.abs(y2d - net.baseY) * scale;
      const flatZ = 0;

      // Folded 3D waka hull position (rib orthogonal to curved keel: A = (0, -sinT, -zDir * cosT))
      const foldedX = sign * ribX[i];
      const foldedY = k.y - sinT * ribAft[i];
      const foldedZ = k.z - zDir * cosT * ribAft[i];

      if (isOuterSeam) {
        // Swing the outer edges around in a smooth arc so the flat sheet wraps around without self-intersecting
        const swingAngle = fold * Math.PI;
        const cosA = Math.cos(swingAngle);
        const sinA = Math.sin(swingAngle);
        const pivotZ = -zDir * (ribAft[cols - 1] * 0.5);
        const rx = flatX;
        const rz = 0 - pivotZ;
        const wrappedX = rx * cosA;
        const wrappedZ = pivotZ + rz * cosA + zDir * Math.abs(rx) * sinA * 0.65;
        positions[idx * 3] = wrappedX * (1 - fold) + foldedX * fold;
        positions[idx * 3 + 1] = flatY + (foldedY - flatY) * fold;
        positions[idx * 3 + 2] = wrappedZ * (1 - fold) + foldedZ * fold;
      } else {
        positions[idx * 3] = flatX + (foldedX - flatX) * fold;
        positions[idx * 3 + 1] = flatY + (foldedY - flatY) * fold;
        positions[idx * 3 + 2] = flatZ + (foldedZ - flatZ) * fold;
      }

      // UV mapped 1:1 to baked SVG texture covering net.bbox
      uvs[idx * 2] = (x2d - bb.minX) / bbW;
      uvs[idx * 2 + 1] = 1 - (y2d - bb.minY) / bbH;
    }
  }

  const indices: number[] = [];
  const flipWinding = (sign < 0) !== (zDir < 0);
  for (let j = 0; j < V_STEPS; j++) {
    for (let i = 0; i < U_STEPS; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = (j + 1) * cols + i;
      const d = c + 1;

      if (!flipWinding) {
        indices.push(a, b, d);
        indices.push(a, d, c);
      } else {
        indices.push(a, d, b);
        indices.push(a, c, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export interface BuiltHullMeshes {
  group: THREE.Group;
  leftGeom: THREE.BufferGeometry;
  rightGeom: THREE.BufferGeometry;
  seamGeom: THREE.BufferGeometry;
  height: number;
}

export function buildWakaHullGroup(
  net: NetModel,
  settings: Hull3DSettings,
  material: THREE.MeshStandardMaterial
): BuiltHullMeshes {
  const scale = TARGET_HULL_HEIGHT / (net.height || 1);
  const zDir = settings.foldDirection === 'forward' ? -1 : 1;
  const keel = buildKeelCurve(net, scale, settings.keelSweepDeg, zDir);

  const leftGeom = buildPanelGeometry(net.leftPanel, net, keel, scale, settings, zDir);
  const rightGeom = buildPanelGeometry(net.rightPanel, net, keel, scale, settings, zDir);

  const group = new THREE.Group();
  group.name = 'WakaHullSculpture';

  const leftMesh = new THREE.Mesh(leftGeom, material);
  leftMesh.name = 'LeftHullPanel';
  leftMesh.castShadow = true;
  leftMesh.receiveShadow = true;

  const rightMesh = new THREE.Mesh(rightGeom, material);
  rightMesh.name = 'RightHullPanel';
  rightMesh.castShadow = true;
  rightMesh.receiveShadow = true;

  group.add(leftMesh, rightMesh);

  // Build keel seam indicator line
  const seamPts: THREE.Vector3[] = [];
  const fold = smoothstep(settings.foldProgress);
  for (let j = 0; j <= V_STEPS; j++) {
    const v = j / V_STEPS;
    const sp = samplePanelAtV(net.rightPanel, v);
    const flatX = (sp.xInner - net.seamCenterX) * scale;
    const flatY = Math.abs(sp.y - net.baseY) * scale;
    const k = keel[j];
    const x = flatX * (1 - fold);
    const y = flatY + (k.y - flatY) * fold;
    const z = k.z * fold + zDir * 0.012;
    seamPts.push(new THREE.Vector3(x, y, z));
  }
  const seamGeom = new THREE.BufferGeometry().setFromPoints(seamPts);

  const maxH = keel[V_STEPS]?.y || TARGET_HULL_HEIGHT;
  return { group, leftGeom, rightGeom, seamGeom, height: maxH };
}

/** Rasterize an SVG string into an HTMLCanvasElement for crisp Three.js texture baking */
export function renderSvgToCanvas(
  svgString: string,
  widthPx = 2048,
  heightPx = 2048
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = widthPx;
        canvas.height = heightPx;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not acquire 2D canvas context'));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, widthPx, heightPx);
        ctx.drawImage(img, 0, 0, widthPx, heightPx);
        URL.revokeObjectURL(url);
        resolve(canvas);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export async function exportHullAsGLB(group: THREE.Group): Promise<Blob> {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      group,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(new Blob([result], { type: 'model/gltf-binary' }));
        } else {
          resolve(new Blob([JSON.stringify(result)], { type: 'application/json' }));
        }
      },
      (err) => reject(err),
      { binary: true }
    );
  });
}

export function exportHullAsOBJ(group: THREE.Group): Blob {
  const exporter = new OBJExporter();
  const objText = exporter.parse(group);
  return new Blob([objText], { type: 'text/plain;charset=utf-8' });
}
