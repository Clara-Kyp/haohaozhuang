import test from 'node:test';
import assert from 'node:assert/strict';
import { assets } from '../src/furnishing.js';
import { snapToWall, slideTransformItems } from '../src/buildTools.js';
import { proposalPatch, interpretCommand } from '../src/store.js';

const baseScene = () => ({
  width: 5,
  depth: 4,
  height: 2.8,
  roomType: 'living',
  style: '奶油风',
  faces: { floor: '橡木地板', ceiling: '暖白乳胶漆', north: '暖白乳胶漆', south: '暖白乳胶漆', west: '暖白乳胶漆', east: '暖白乳胶漆' },
  furnishingApplied: true,
  items: [
    { id: 'sofa-1', assetId: 'sofa', name: '弧线布艺三人沙发', ...assets.sofa.dimensions, x: -1.6, z: 0, elevation: 0, rotation: 90, parentId: null, locked: false },
    { id: 'coffee-1', assetId: 'coffee', name: '石面木框茶几', ...assets.coffee.dimensions, x: 0, z: 0, elevation: 0, rotation: 0, parentId: null, locked: false },
  ],
});

test('靠墙吸附在接近墙面 22cm 内时自动贴墙并保持合法边界', () => {
  const s = baseScene();
  const sofa = s.items[0];
  const snapped = snapToWall(sofa, s, { x: -1.9, z: 0 });
  // sofa rotated 90deg -> ex = depth/2 = 0.475; west wall = -2.5 -> -2.5 + 0.475 + 0.025 = -2.0
  assert.equal(snapped.x, -2);
});

test('碰撞或越界时平滑贴边滑动而非直接失败弹回', () => {
  const s = baseScene();
  // 茶几往左上拖动，即使 z 越界也能沿 x 轴滑出合法结果
  const res = slideTransformItems(s, 'coffee-1', { x: 0.4, z: -2.8 }, 0, false);
  assert.ok(res.items);
  const moved = res.items.find(i => i.id === 'coffee-1');
  assert.equal(moved.x, 0.4);
  assert.equal(moved.z, 0);
});

test('proposalPatch 支持全屋多物件 itemOps（加绿植、沙发换色、移动茶几）', () => {
  const s = baseScene();
  const patch = proposalPatch({
    itemOps: [
      { op: 'recolor', id: 'sofa-1', color: '#3f5d4b' },
      { op: 'move', id: 'coffee-1', dx: 0.3, dz: 0 },
      { op: 'add', assetId: 'plant' },
    ],
  }, s);
  assert.ok(Array.isArray(patch.items));
  assert.equal(patch.items.length, 3);
  assert.equal(patch.items.find(i => i.id === 'sofa-1').color, '#3f5d4b');
  assert.equal(patch.items.find(i => i.id === 'coffee-1').x, 0.3);
  assert.ok(patch.items.some(i => i.assetId === 'plant'));
});

test('本地规则引擎支持新版多物件中文指令（换色 / 添加 / 移动）', () => {
  const s = baseScene();
  const r1 = interpretCommand('把沙发换成墨绿色', s);
  assert.equal(r1.patch.itemOps?.[0]?.op, 'recolor');
  assert.equal(r1.patch.itemOps?.[0]?.color, '#3f5d4b');

  const r2 = interpretCommand('加一盆绿植', s);
  assert.equal(r2.patch.itemOps?.[0]?.op, 'add');
  assert.equal(r2.patch.itemOps?.[0]?.assetId, 'plant');
});
