import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface StlViewerProps {
  bottomStl?: ArrayBuffer;
  topStl?: ArrayBuffer;
  uiTheme?: 'studio' | 'midnight';
  onSnapshot?: (dataUrl: string) => void;
}

function parseBinaryStlGeometry(buf: ArrayBuffer): THREE.BufferGeometry {
  const view = new DataView(buf);
  const triCount = view.getUint32(80, true);
  const positions = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);

  for (let i = 0; i < triCount; i++) {
    const off = 84 + i * 50;
    const nx = view.getFloat32(off, true);
    const ny = view.getFloat32(off + 4, true);
    const nz = view.getFloat32(off + 8, true);
    for (let v = 0; v < 3; v++) {
      const idx = i * 9 + v * 3;
      const vOff = off + 12 + v * 12;
      positions[idx] = view.getFloat32(vOff, true);
      positions[idx + 1] = view.getFloat32(vOff + 4, true);
      positions[idx + 2] = view.getFloat32(vOff + 8, true);
      normals[idx] = nx;
      normals[idx + 1] = ny;
      normals[idx + 2] = nz;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.computeBoundingSphere();
  return geo;
}

export const StlViewer: React.FC<StlViewerProps> = ({ bottomStl, topStl, uiTheme = 'studio', onSnapshot }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const [explodeLid, setExplodeLid] = useState(true);
  const [wireframe, setWireframe] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el || (!bottomStl && !topStl)) return;

    const width = el.clientWidth || 520;
    const height = 260;

    const isDark =
      uiTheme === 'midnight' ||
      (typeof document !== 'undefined' && document.documentElement.getAttribute('data-ui-theme') === 'midnight');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? '#090e1a' : '#eae5d9');

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 500);
    camera.position.set(0, -82, 56);
    camera.lookAt(0, 0, 8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.1);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(40, -40, 80);
    scene.add(dir);

    const group = new THREE.Group();
    if (bottomStl) {
      const geo = parseBinaryStlGeometry(bottomStl);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.45,
        metalness: 0.1,
        wireframe,
      });
      group.add(new THREE.Mesh(geo, mat));
    }
    if (topStl) {
      const geo = parseBinaryStlGeometry(topStl);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        roughness: 0.45,
        metalness: 0.1,
        transparent: true,
        opacity: 0.85,
        wireframe,
      });
      const lidMesh = new THREE.Mesh(geo, mat);
      lidMesh.position.z = explodeLid ? 22 : 14;
      group.add(lidMesh);
    }
    scene.add(group);

    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      group.rotation.z += (e.clientX - lastX) * 0.01;
      group.rotation.x += (e.clientY - lastY) * 0.01;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    let raf = 0;
    let capturedSnapshot = false;
    const renderLoop = () => {
      raf = requestAnimationFrame(renderLoop);
      if (!dragging) group.rotation.z += 0.003;
      renderer.render(scene, camera);
      if (!capturedSnapshot) {
        capturedSnapshot = true;
        try {
          onSnapshotRef.current?.(renderer.domElement.toDataURL('image/png'));
        } catch {
          // Ignore snapshot capture errors in restricted contexts
        }
      }
    };
    renderLoop();

    return () => {
      cancelAnimationFrame(raf);
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.dispose();
    };
  }, [bottomStl, topStl, explodeLid, wireframe, uiTheme]);

  return (
    <div style={{ marginTop: 10 }}>
      <div className="bp-row" style={{ marginBottom: 6 }}>
        <label style={{ fontSize: 12 }}>
          <input type="checkbox" checked={explodeLid} onChange={(e) => setExplodeLid(e.target.checked)} /> Exploded Lid View
        </label>
        <label style={{ fontSize: 12 }}>
          <input type="checkbox" checked={wireframe} onChange={(e) => setWireframe(e.target.checked)} /> Wireframe
        </label>
        <span className="bp-muted">Drag to orbit</span>
      </div>
      <div ref={mountRef} style={{ width: '100%', height: 260, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--bp-border)' }} />
    </div>
  );
};
