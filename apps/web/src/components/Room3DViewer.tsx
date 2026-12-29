import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { RoomGeometry } from '@qiyas/shared';
import { Camera, Ruler } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useTheme } from '../lib/theme';
import { Badge, Button } from './ui';

function buildProceduralTexture(
  pattern: string | undefined,
  baseHex: string,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex || '#D8CFC2';
  ctx.fillRect(0, 0, size, size);

  switch (pattern) {
    case 'terrazzo': {
      const specks = ['#8E8375', '#B9A58D', '#E9E3D8', '#5B5956', '#C9B199'];
      for (let i = 0; i < 220; i++) {
        ctx.fillStyle = specks[i % specks.length]!;
        const x = (i * 53) % size;
        const y = (i * 97) % size;
        const r = 1.5 + (i % 5);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'oak_veneer': {
      ctx.strokeStyle = 'rgba(65, 42, 18, 0.22)';
      ctx.lineWidth = 1.5;
      for (let y = 0; y < size; y += 6) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(size * 0.3, y + ((y % 12) - 6) * 0.4, size * 0.7, y - ((y % 10) - 5) * 0.3, size, y);
        ctx.stroke();
      }
      break;
    }
    case 'epoxy_screed': {
      for (let i = 0; i < 320; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(20,30,36,0.12)';
        ctx.fillRect((i * 41) % size, (i * 73) % size, 2, 2);
      }
      break;
    }
    case 'lime_plaster':
    case 'gypsum_board': {
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.03)';
        ctx.beginPath();
        ctx.arc((i * 67) % size, (i * 89) % size, 12 + (i % 14), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'porcelain_matte':
    default: {
      // Subtle rectified 1200x600 tile grout lines
      ctx.strokeStyle = 'rgba(40, 46, 50, 0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, size - 2, size / 2 - 2);
      ctx.strokeRect(1, size / 2 + 1, size - 2, size / 2 - 2);
      for (let i = 0; i < 110; i++) {
        ctx.fillStyle = 'rgba(0,0,0,0.025)';
        ctx.fillRect((i * 59) % size, (i * 83) % size, 3, 2);
      }
      break;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY));
  return tex;
}

function makeLabelSprite(text: string, isDark: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = isDark ? 'rgba(15, 25, 30, 0.88)' : 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = isDark ? '#53b8ba' : '#0f5c5e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 44, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? '#ebf1f3' : '#162026';
  ctx.font = '600 22px "IBM Plex Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 29);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.8, 0.62, 1);
  return sprite;
}

function addDimLine(
  parent: THREE.Group,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  label: string,
  color: string,
  isDark: boolean,
  track: <T extends { dispose: () => void }>(x: T) => T,
) {
  const pts = [p1, p2];
  const geom = track(new THREE.BufferGeometry().setFromPoints(pts));
  const mat = track(new THREE.LineBasicMaterial({ color }));
  parent.add(new THREE.Line(geom, mat));

  // Small end ticks
  const tickLen = 0.22;
  const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
  const perp = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  for (const pt of [p1, p2]) {
    const tGeom = track(
      new THREE.BufferGeometry().setFromPoints([
        pt.clone().addScaledVector(perp, -tickLen),
        pt.clone().addScaledVector(perp, tickLen),
      ]),
    );
    parent.add(new THREE.Line(tGeom, mat));
  }

  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
  const sprite = makeLabelSprite(label, isDark);
  track(sprite.material);
  track(sprite.material.map!);
  sprite.position.copy(mid).add(new THREE.Vector3(0, 0.28, 0));
  parent.add(sprite);
}

export function Room3DViewer({
  rooms,
  projectId,
  onSnapshotSaved,
}: {
  rooms: RoomGeometry[];
  projectId: string;
  onSnapshotSaved?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const dimGroupRef = useRef<THREE.Group | null>(null);
  const { resolvedMode } = useTheme();
  const isDark = resolvedMode === 'dark';

  const [showDims, setShowDims] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    if (dimGroupRef.current) {
      dimGroupRef.current.visible = showDims;
    }
  }, [showDims]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser environment. Use the 2D Floor Plan, RCP, Wall Elevation, and Section sheets.');
      return;
    }

    rendererRef.current = renderer;
    const width = Math.max(300, container.clientWidth || 720);
    const height = 440;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.15 : 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? '#121a1e' : '#e9eef0');

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;

    scene.add(new THREE.HemisphereLight(isDark ? '#dbe8ee' : '#ffffff', isDark ? '#2a363c' : '#b8c4c8', isDark ? 1.0 : 1.15));
    const sun = new THREE.DirectionalLight('#fff8ec', isDark ? 1.6 : 1.85);
    sun.position.set(16, 22, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const dimGroup = new THREE.Group();
    dimGroup.visible = showDims;
    dimGroupRef.current = dimGroup;
    scene.add(dimGroup);

    const totalWidth = rooms.reduce((s, r) => s + Math.max(1, r.widthM) + 0.8, 0);
    let cursorX = -totalWidth / 2;

    const glassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: '#8cc7cb',
        transparent: true,
        opacity: 0.42,
        roughness: 0.08,
        metalness: 0.12,
      }),
    );
    const oakTex = track(buildProceduralTexture('oak_veneer', '#b99b73', 2, 1));
    oakTex.anisotropy = maxAniso;
    const joineryMat = track(new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.62 }));
    const quartzMat = track(new THREE.MeshStandardMaterial({ color: '#ece8e1', roughness: 0.22 }));
    const dimColor = isDark ? '#53b8ba' : '#0f5c5e';

    for (const room of rooms) {
      const w = Math.max(1, room.widthM);
      const l = Math.max(1, room.lengthM);
      const h = Math.max(2, room.ceilingHeightM);
      const cx = cursorX + w / 2;

      const floorTex = track(buildProceduralTexture(room.floorTexturePattern, room.floorSwatchHex || '#D8CFC2', w / 1.2, l / 1.2));
      floorTex.anisotropy = maxAniso;
      const wallTex = track(buildProceduralTexture(room.wallTexturePattern, room.wallSwatchHex || '#EEF0ED', w / 2, h / 2));
      wallTex.anisotropy = maxAniso;

      const floorMat = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.72 }));
      const wallMat = track(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.88 }));

      const floor = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.18, l)), floorMat);
      floor.position.set(cx, -0.09, 0);
      floor.receiveShadow = true;
      scene.add(floor);

      const wallThick = 0.16;
      const back = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, wallThick)), wallMat);
      back.position.set(cx, h / 2, -l / 2);
      back.castShadow = true;
      back.receiveShadow = true;
      scene.add(back);

      const left = new THREE.Mesh(track(new THREE.BoxGeometry(wallThick, h, l)), wallMat);
      left.position.set(cx - w / 2, h / 2, 0);
      left.castShadow = true;
      scene.add(left);

      if (room.glassPartitionM > 0) {
        const gLen = Math.min(l, room.glassPartitionM);
        const glass = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, h - 0.3, gLen)), glassMat);
        glass.position.set(cx + w / 2, (h - 0.3) / 2, -l / 2 + gLen / 2);
        scene.add(glass);

        addDimLine(
          dimGroup,
          new THREE.Vector3(cx + w / 2 + 0.35, h - 0.1, -l / 2),
          new THREE.Vector3(cx + w / 2 + 0.35, h - 0.1, -l / 2 + gLen),
          `Glass ${Math.round(gLen * 1000)} mm`,
          dimColor,
          isDark,
          track,
        );
      } else {
        const right = new THREE.Mesh(track(new THREE.BoxGeometry(wallThick, h, l)), wallMat);
        right.position.set(cx + w / 2, h / 2, 0);
        scene.add(right);
      }

      if (room.joineryRunM > 0) {
        const jLen = Math.min(w - 0.6, room.joineryRunM);
        const counter = new THREE.Mesh(track(new THREE.BoxGeometry(jLen, 0.9, 0.72)), joineryMat);
        counter.position.set(cx, 0.45, -l / 2 + 0.55);
        counter.castShadow = true;
        scene.add(counter);

        const top = new THREE.Mesh(track(new THREE.BoxGeometry(jLen + 0.08, 0.05, 0.8)), quartzMat);
        top.position.set(cx, 0.925, -l / 2 + 0.55);
        scene.add(top);

        addDimLine(
          dimGroup,
          new THREE.Vector3(cx - jLen / 2, 1.35, -l / 2 + 0.55),
          new THREE.Vector3(cx + jLen / 2, 1.35, -l / 2 + 0.55),
          `Joinery ${Math.round(jLen * 1000)} mm`,
          '#a67c37',
          isDark,
          track,
        );
      }

      const coveEdges = track(new THREE.EdgesGeometry(track(new THREE.BoxGeometry(w - 0.4, 0.08, l - 0.4))));
      const coveLine = new THREE.LineSegments(coveEdges, track(new THREE.LineBasicMaterial({ color: dimColor })));
      coveLine.position.set(cx, h - 0.35, 0);
      scene.add(coveLine);

      // Primary 3D dimension lines (width, depth, ceiling height)
      addDimLine(
        dimGroup,
        new THREE.Vector3(cx - w / 2, 0.12, l / 2 + 0.65),
        new THREE.Vector3(cx + w / 2, 0.12, l / 2 + 0.65),
        `${Math.round(w * 1000)} mm`,
        dimColor,
        isDark,
        track,
      );
      addDimLine(
        dimGroup,
        new THREE.Vector3(cx - w / 2 - 0.55, 0.12, -l / 2),
        new THREE.Vector3(cx - w / 2 - 0.55, 0.12, l / 2),
        `${Math.round(l * 1000)} mm`,
        dimColor,
        isDark,
        track,
      );
      addDimLine(
        dimGroup,
        new THREE.Vector3(cx - w / 2 - 0.35, 0, -l / 2 - 0.35),
        new THREE.Vector3(cx - w / 2 - 0.35, h, -l / 2 - 0.35),
        `H ${Math.round(h * 1000)} mm`,
        dimColor,
        isDark,
        track,
      );

      cursorX += w + 0.8;
    }

    const span = Math.max(9, totalWidth);
    camera.position.set(span * 0.55, span * 0.48, span * 0.85);
    controls.target.set(0, 1.3, 0);
    controls.update();

    const grid = new THREE.GridHelper(
      Math.max(28, Math.ceil(span * 2)),
      28,
      isDark ? '#2d414b' : '#b9c6cc',
      isDark ? '#1e2c33' : '#d7dfe2',
    );
    grid.position.y = -0.19;
    scene.add(grid);

    const timer = new THREE.Timer();
    timer.connect(document);

    const animate = () => {
      timer.update();
      controls.update();
      renderer.render(scene, camera);
    };
    renderer.setAnimationLoop(animate);

    const onResize = () => {
      const nextW = Math.max(300, container.clientWidth || 720);
      camera.aspect = nextW / height;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, height);
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      renderer.setAnimationLoop(null);
      timer.dispose();
      controls.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      rendererRef.current = null;
      dimGroupRef.current = null;
    };
  }, [rooms, isDark]);

  const captureSnapshot = async () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    setSaving(true);
    setNotice(null);
    try {
      const dataUrl = renderer.domElement.toDataURL('image/png');
      const blob = await (await fetch(dataUrl)).blob();
      const fd = new FormData();
      fd.append('file', blob, `3d-concept-${projectId.slice(0, 8)}.png`);
      fd.append('photoRole', 'concept_render');
      fd.append('caption', '3D parametric room view with textures and dimensions generated from survey geometry');
      fd.append('isConceptIllustrative', 'true');
      await apiRequest(`/api/v1/projects/${projectId}/photos`, { method: 'POST', body: fd });
      setNotice('3D snapshot saved to project gallery with illustrative watermark.');
      onSnapshotSaved?.();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save 3D snapshot.');
    } finally {
      setSaving(false);
    }
  };

  if (webglError) {
    return (
      <div className="alert-banner alert-warn">
        <span>{webglError}</span>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row-between">
        <div className="inline-group">
          <Badge tone="warn">Conceptual visualization — Not for construction (IFC)</Badge>
          <span className="muted">Procedural material textures · Drag to orbit · Scroll to zoom</span>
        </div>
        <div className="inline-group">
          <Button
            size="sm"
            variant={showDims ? 'secondary' : 'ghost'}
            aria-pressed={showDims}
            onClick={() => setShowDims((v) => !v)}
          >
            <Ruler size={14} aria-hidden="true" /> {showDims ? 'Hide 3D dimensions' : 'Show 3D dimensions'}
          </Button>
          <Button size="sm" variant="primary" disabled={saving} onClick={() => void captureSnapshot()}>
            <Camera size={14} aria-hidden="true" /> {saving ? 'Saving…' : 'Save 3D snapshot'}
          </Button>
        </div>
      </div>
      {notice ? <div className="alert-banner alert-success" role="status"><span>{notice}</span></div> : null}
      <div
        ref={hostRef}
        aria-label="Interactive 3D room model with procedural textures and dimension lines"
        style={{
          width: '100%',
          height: 440,
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          overflow: 'hidden',
          background: isDark ? '#121a1e' : '#e9eef0',
        }}
      />
    </div>
  );
}
