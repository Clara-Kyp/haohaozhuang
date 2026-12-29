import { useEffect } from 'react';
import { useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { publicAsset } from './deployment';

RectAreaLightUniformsLib.init();

/**
 * 轻量高质感 3D 渲染配置：
 * 1. 使用与窗外一致的真实 HDR 全景生成 IBL 环境反射，消除灰白棚拍割裂感。
 * 2. 移除了每帧全屏 GTAOPass 与场景遍历开销，配合 ContactShadows 与按需渲染（frameloop="demand"），
 *    在静止时 GPU 占用接近 0%，交互与旋转时帧率更稳定。
 */
export default function SceneRenderer({ renderRef }) {
  const { gl, scene, camera, invalidate } = useThree();
  const hdr = useLoader(HDRLoader, publicAsset('/textures/rooitou_park_1k.hdr'));

  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl);
    generator.compileEquirectangularShader();
    const envRT = generator.fromEquirectangular(hdr);
    const previous = scene.environment;
    const prevIntensity = scene.environmentIntensity;
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.58;
    generator.dispose();
    invalidate();
    return () => {
      scene.environment = previous;
      scene.environmentIntensity = prevIntensity;
      envRT.dispose();
    };
  }, [gl, scene, hdr, invalidate]);

  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.06;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    invalidate();
  }, [gl, invalidate]);

  useEffect(() => {
    if (!renderRef) return;
    renderRef.current = () => gl.render(scene, camera);
    return () => { renderRef.current = null; };
  }, [gl, scene, camera, renderRef]);

  return null;
}
