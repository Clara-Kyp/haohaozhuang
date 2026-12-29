import { publicAsset } from './deployment';
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/** 6mm 玻璃：高透射、低粗糙度；真实房间探针提供随观察角度变化的反射。 */
function Glazing({ width, height, centerY, z, revision }) {
  const panes = useRef(null);
  const dirty = useRef(2);
  const { scene, gl, invalidate } = useThree();
  const probe = useMemo(() => {
    const target = new THREE.WebGLCubeRenderTarget(128, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    return { target, camera: new THREE.CubeCamera(.06, 100, target) };
  }, []);
  useEffect(() => {
    probe.camera.position.set(0, centerY, z + .18);
    dirty.current = 2;
    invalidate();
  }, [probe, centerY, z, revision, invalidate]);
  useFrame(() => {
    if (!dirty.current || !panes.current) return;
    panes.current.visible = false;
    try { probe.camera.update(gl, scene); }
    finally { panes.current.visible = true; }
    dirty.current--;
    if (dirty.current > 0) invalidate();
  }, -.5);
  useEffect(() => () => probe.target.dispose(), [probe]);
  const paneWidth = (width - .15) / 2;
  return <group ref={panes} userData={{ excludeFromAO: true }}>
    {[-1, 1].map(side => <mesh key={side}
      position={[side * (paneWidth + .045) / 2, centerY, z]} receiveShadow={false}>
      <boxGeometry args={[paneWidth, height - .09, .006]} />
      <meshPhysicalMaterial color="#ffffff" metalness={0} roughness={.04}
        transmission={.96} opacity={1} thickness={.006} ior={1.5}
        attenuationColor="#dcece4" attenuationDistance={1.8}
        envMap={probe.target.texture} envMapIntensity={1.15} />
    </mesh>)}
  </group>;
}

function FrameBar({ size, position, color = '#4c5251', metalness = .65, roughness = .28 }) {
  return <mesh position={position} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} metalness={metalness} roughness={roughness} />
  </mesh>;
}

/** 柔光波浪褶皱窗帘：正弦波连续垂坠曲面，替代原本生硬的平板条。 */
function DrapedCurtain({ width, height, position, side }) {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(width, height, 36, 18);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const u = (x / width) + 0.5;
      const v = 0.5 - (y / height); // 0 顶部 -> 1 底部
      const folds = 5.5;
      const depth = (0.042 + 0.018 * v) * Math.sin(u * Math.PI * 2 * folds + (side > 0 ? 0.6 : 0));
      const flare = (side * -0.025) * v * (1 - u);
      pos.setX(i, x + flare);
      pos.setZ(i, depth);
    }
    geo.computeVertexNormals();
    return geo;
  }, [width, height, side]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry} position={position} castShadow receiveShadow>
      <meshPhysicalMaterial
        color="#f5f1e8"
        roughness={0.94}
        metalness={0}
        sheen={0.55}
        sheenColor="#fffaf0"
        sheenRoughness={0.85}
        transmission={0.14}
        thickness={0.01}
        transparent
        opacity={0.92}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export default function WindowAssembly({ width: roomWidth, height: roomHeight, depth, revision, onSelect }) {
  const width = roomWidth * .62, height = roomHeight * .6;
  const centerY = roomHeight * .55, z = -depth / 2 - .015;
  const exterior = useLoader(HDRLoader, publicAsset('/textures/rooitou_park_1k.hdr'));
  const curtainW = Math.min(roomWidth * .15, .52);
  const curtainH = roomHeight - .14;
  const rodY = roomHeight - .08;

  return <group onClick={e => { e.stopPropagation(); onSelect('north'); }}>
    {/* CC0 实拍全景在室外远处，保留窗外纵深；这是示意景观，不对应用户地址。 */}
    <mesh rotation={[0, 1.9, 0]} userData={{ excludeFromAO: true, excludeFromExport: true }}>
      <sphereGeometry args={[65, 48, 24]} />
      <meshBasicMaterial map={exterior} side={THREE.BackSide} color="#d6dee4" />
    </mesh>
    <Glazing width={width} height={height} centerY={centerY} z={z} revision={revision} />
    {/* 顶部极简金属窗帘滑轨 */}
    <mesh position={[0, rodY, z + .14]} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[.011, .011, width + curtainW * 1.4, 16]} />
      <meshStandardMaterial color="#3c403e" metalness={.75} roughness={.28} />
    </mesh>
    {[-1, 1].map(side => <group key={side}>
      <FrameBar size={[.045, height + .05, .12]} position={[side * width / 2, centerY, z]} />
      <FrameBar size={[width + .045, .042, .12]} position={[0, centerY + side * height / 2, z]} />
      {/* 窗框内胶条 */}
      <FrameBar size={[.012, height - .05, .02]} position={[side * (width / 2 - .032), centerY, z + .045]}
        color="#2c3130" metalness={0} roughness={.8} />
      {/* 两侧自然垂坠褶皱窗帘 */}
      <DrapedCurtain
        side={side}
        width={curtainW}
        height={curtainH}
        position={[side * (width / 2 + curtainW * .22), curtainH / 2 + .03, z + .14]}
      />
    </group>)}
    <FrameBar size={[.042, height, .12]} position={[0, centerY, z]} />
    {/* 窗台板 */}
    <FrameBar size={[width + .22, .035, .28]} position={[0, centerY - height / 2 - .035, z + .07]}
      color="#e3dcd0" metalness={0} roughness={.42} />
    {/* 执手 */}
    <FrameBar size={[.016, .12, .022]} position={[.056, centerY - .12, z + .09]} color="#595e5c" />
    <FrameBar size={[.065, .016, .03]} position={[.078, centerY - .17, z + .095]} color="#595e5c" />
  </group>;
}
