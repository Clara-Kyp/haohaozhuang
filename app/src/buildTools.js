import {assets,newItem,changeItem,furnishingWarning,extent} from './furnishing.js';
import {applyProductToItems} from './productTools.js';
export const copy=value=>structuredClone(value);
export function roomSignature(scene){return JSON.stringify([scene.width,scene.depth,scene.height,scene.faces,scene.paint,scene.ceiling,scene.drop,scene.band,scene.tileCm,scene.tv]);}
export function sceneSignature(scene){
  return JSON.stringify({width:scene.width,depth:scene.depth,height:scene.height,faces:scene.faces,paint:scene.paint,ceiling:scene.ceiling,drop:scene.drop,band:scene.band,tileCm:scene.tileCm,tv:scene.tv,items:(scene.items||[]).map(({bakedModel,...i})=>i)});
}
export function showroomSnapshot(scene){return copy({...(scene.style ? {style:scene.style} : {}),items:scene.items||[],faces:scene.faces,paint:scene.paint,ceiling:scene.ceiling,drop:scene.drop,band:scene.band,tileCm:scene.tileCm,tv:scene.tv,createdAt:new Date().toISOString()});}
export function restoreShowroom(scene){
  if(!scene.showroom)throw new Error('尚无样板间基准，请先确认陈设方案或保存当前样板间。');
  const {createdAt,...patch}=copy(scene.showroom),error=furnishingWarning(patch.items,{...scene,...patch});
  if(error)throw new Error('样板间与当前房间尺寸不匹配：'+error);
  return {...patch,furnishingApplied:true,buildMode:'showroom'};
}

const WALL_FACING_ASSETS = new Set(['sofa','antique-sofa','cabinet','bookshelf','wardrobe','console','bed','kitchen','fridge','vanity','toilet','desk']);

/** 靠墙智能吸附：自由拖动接近四面墙 22cm 内时自动贴墙，并对靠墙类家具自动面向室内。 */
export function snapToWall(item, scene, patch, threshold = 0.22) {
  const asset = assets[item.assetId];
  if (!asset || asset.placement === 'surface') return patch;
  const trial = { ...item, ...patch };
  const [ex, ez] = extent(trial);
  const hw = scene.width / 2;
  const hd = scene.depth / 2;
  const gap = 0.025;
  let { x, z } = trial;
  let rotation = trial.rotation;
  let snappedWall = null;

  const dWest = (x - ex) - (-hw);
  const dEast = hw - (x + ex);
  const dNorth = (z - ez) - (-hd);
  const dSouth = hd - (z + ez);

  if (Math.abs(dWest) < threshold) { x = -hw + ex + gap; snappedWall = 'west'; }
  else if (Math.abs(dEast) < threshold) { x = hw - ex - gap; snappedWall = 'east'; }

  if (Math.abs(dNorth) < threshold) { z = -hd + ez + gap; snappedWall = snappedWall || 'north'; }
  else if (Math.abs(dSouth) < threshold) { z = hd - ez - gap; snappedWall = snappedWall || 'south'; }

  if (snappedWall && WALL_FACING_ASSETS.has(item.assetId) && patch.rotation === undefined) {
    const targetAngle = snappedWall === 'west' ? 90 : snappedWall === 'east' ? -90 : snappedWall === 'north' ? 0 : 180;
    const diff = Math.abs(((targetAngle - rotation + 540) % 360) - 180);
    if (diff < 38) rotation = targetAngle;
  }
  return { ...patch, x: Number(x.toFixed(4)), z: Number(z.toFixed(4)), ...(rotation !== item.rotation ? { rotation } : {}) };
}

/** 平滑贴边移动：直接落点碰撞或越界时，尝试分别沿 X/Z 轴单轴滑动，避免硬弹回原位。 */
export function slideTransformItems(scene, id, patch, snap = 0, wallSnap = true) {
  const target = scene.items.find(i => i.id === id);
  if (!target || target.locked) return { items: scene.items, warning: '' };
  let candidate = { ...patch };
  if (wallSnap && (candidate.x !== undefined || candidate.z !== undefined)) {
    candidate = snapToWall(target, scene, candidate);
  }
  try {
    return { items: transformItems(scene, id, candidate, snap), warning: '' };
  } catch (err) {
    if (candidate.x !== undefined && candidate.z !== undefined) {
      for (const fallback of [{ ...candidate, z: target.z }, { ...candidate, x: target.x }]) {
        try {
          return { items: transformItems(scene, id, fallback, snap), warning: '' };
        } catch {}
      }
    }
    return { items: null, warning: err.message };
  }
}

export function transformItems(scene,id,patch,snap=0){
  const target=scene.items.find(i=>i.id===id);if(!target||target.locked)return scene.items;
  const next={...patch};
  for(const k of ['x','z','elevation'])if(Number.isFinite(next[k])&&snap>0)next[k]=Math.round(next[k]/snap)*snap;
  if(Number.isFinite(next.elevation)&&Math.abs(next.elevation-target.elevation)>.0001){next.freePlacement=next.elevation>.01;next.parentId=null;}
  if(target.bakedModel&&['width','depth','height','color','assetId'].some(k=>k in next&&next[k]!==target[k]))next.bakedModel=null;
  const result=changeItem(scene.items,id,next),error=furnishingWarning(result,scene);if(error)throw new Error(error);return result;
}
export function placeCandidate(scene,entry,position,dimensions,modelId){
  const record=entry.snapshot;
  if(!record||record.status!=='ready')throw new Error('请先提取此商品图片与模型，再核对规格。');
  const seed=newItem(record.assetId,scene,null,true);
  if(!seed)throw new Error('请先为此物件腾出空间或添加支撑家具。');
  const item={...seed,...(position?{x:position.x,z:position.z}:{}),inventoryId:entry.id};
  const result=applyProductToItems({...scene,items:[...scene.items,item]},item.id,record,modelId||record.models?.[0]?.id,dimensions||record.selectedVariant?.dimensions,record.color);
  const baked=entry.bakedModel;
  return result.map(i=>i.id===item.id&&baked?{...i,bakedModel:baked}:i);
}
export function restoreStoredItem(scene,saved){
 const base={...copy(saved),id:'item-'+crypto.randomUUID().slice(0,8),parentId:null,locked:false,bakedModel:null,freePlacement:true};
 const valid=i=>!furnishingWarning([...scene.items,i],scene);
 if(valid(base))return [...scene.items,base];
 for(let z=-scene.depth/2+base.depth/2+.1;z<scene.depth/2;z+=.2)for(let x=-scene.width/2+base.width/2+.1;x<scene.width/2;x+=.2){const candidate={...base,x,z};if(valid(candidate))return [...scene.items,candidate];}
 throw new Error('房间中没有合适的空位，请先调整家具位置。');
}
export function sourceModelSignature(item){return JSON.stringify([item.assetId,item.width,item.depth,item.height,item.color,item.productModel]);}
