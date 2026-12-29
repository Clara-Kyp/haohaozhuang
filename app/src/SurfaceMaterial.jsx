import { publicAsset } from './deployment';
import React, { useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';

const files = [
  'oak_veneer_01_diff_1k.jpg',
  'oak_veneer_01_nor_gl_1k.jpg',
  'oak_veneer_01_rough_1k.jpg',
  'plastered_wall_03_nor_gl_1k.jpg',
  'fabric_pattern_07_nor_gl_1k.jpg',
  'mineral.jpg',
  'weave.jpg',
  'tile.jpg',
  'oak-floor.jpg',
  'rug-pile.jpg',
];

/** 模块级纹理复用池：按贴图索引 + 重复周期 + 色彩空间缓存，避免每面墙/每件家具重复 clone 上传 GPU。 */
const derivedPool = new Map();

function getDerivedTexture(baseTexture, index, repeat, colorMap) {
  const rx = Number(repeat[0].toFixed(2));
  const ry = Number(repeat[1].toFixed(2));
  const key = `${index}:${rx}:${ry}:${colorMap ? 1 : 0}`;
  let tex = derivedPool.get(key);
  if (!tex) {
    tex = baseTexture.clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.colorSpace = colorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    derivedPool.set(key, tex);
  }
  return tex;
}

/** 本地贴图：颜色按 sRGB 解码，法线/粗糙度保持线性数据。 */
export default function SurfaceMaterial({ name = '', color = '#ffffff', tileCm = 80, size = [1, 1], roughness }) {
  const source = useLoader(THREE.TextureLoader, files.map(file => publicAsset('/textures/' + file)));
  const kind = name.includes('木') || name.includes('地板') ? 'wood'
    : name.includes('砖') ? 'tile' : name.includes('毯') ? 'rug' : name.includes('布') ? 'fabric'
      : name.includes('皮') ? 'leather' : name.includes('石') ? 'stone' : 'plaster';

  const props = useMemo(() => {
    const map = (index, repeat = [1, 1], colorMap = false) =>
      getDerivedTexture(source[index], index, repeat, colorMap);

    if (kind === 'wood') {
      return {
        map: map(name.includes('地板') ? 8 : 0, size, true),
        normalMap: map(1, size),
        roughnessMap: map(2, size),
        normalScale: new THREE.Vector2(.14, .14),
        roughness: .72,
        clearcoat: .16,
        clearcoatRoughness: .35,
      };
    }
    if (kind === 'tile') {
      const repeat = size.map(n => n / (tileCm / 100));
      return {
        map: map(7, repeat, true),
        bumpMap: map(7, repeat),
        bumpScale: .007,
        roughness: name.includes('亮面') ? .18 : .68,
        clearcoat: name.includes('亮面') ? .38 : .05,
        clearcoatRoughness: .22,
      };
    }
    if (kind === 'rug') {
      return {
        map: map(9, size.map(meters => meters * 2.5), true),
        normalMap: map(4, size.map(meters => meters * 7)),
        normalScale: new THREE.Vector2(.55, .55),
        roughness: .97,
        specularIntensity: .22,
        sheen: .48,
        sheenColor: new THREE.Color(color),
        sheenRoughness: .85,
      };
    }
    if (kind === 'fabric' || kind === 'leather') {
      const repeat = size.map(n => n * 4);
      return {
        map: kind === 'fabric' ? map(6, repeat, true) : null,
        normalMap: map(4, repeat),
        normalScale: new THREE.Vector2(kind === 'fabric' ? .22 : .05, kind === 'fabric' ? .22 : .05),
        roughness: kind === 'fabric' ? .92 : .42,
        sheen: kind === 'fabric' ? .68 : 0,
        sheenColor: new THREE.Color(color),
        sheenRoughness: .8,
        clearcoat: kind === 'leather' ? .18 : 0,
        clearcoatRoughness: .35,
      };
    }
    return {
      normalMap: map(3, size),
      normalScale: new THREE.Vector2(kind === 'stone' ? .35 : .055, kind === 'stone' ? .35 : .055),
      bumpMap: /石|水泥|艺术/.test(name) ? map(5, size) : null,
      bumpScale: kind === 'stone' ? .025 : .005,
      roughness: .9,
    };
  }, [source, kind, name, color, tileCm, size[0], size[1]]);

  return <meshPhysicalMaterial color={color} {...props} {...(roughness == null ? {} : { roughness })} />;
}
