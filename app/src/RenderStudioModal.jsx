import React, { useEffect, useState } from 'react';
import { roomTypes } from './roomScenes';

const LIGHTING_OPTIONS = [
  ['afternoon', '午后暖阳'],
  ['morning', '自然晨光'],
  ['evening', '温暖夜景'],
  ['studio', '杂志柔光'],
];

const PROVIDER_OPTIONS = [
  ['auto', '自动选择（推荐）'],
  ['gemini', 'Google Gemini Image'],
  ['dashscope', '阿里云百炼 · 通义万相'],
  ['openai', 'OpenAI / 兼容接口'],
];

const BYOK_STORAGE_KEY = 'haohao-render-byok';

function loadByok() {
  try {
    return JSON.parse(sessionStorage.getItem(BYOK_STORAGE_KEY) || 'null') || { provider: 'auto', apiKey: '', baseUrl: '', model: '' };
  } catch {
    return { provider: 'auto', apiKey: '', baseUrl: '', model: '' };
  }
}

/**
 * 纯前端离线降级滤镜（当连后端 API 也未部署，例如纯 GitHub Pages 无邀请码时），
 * 让开源访客依然能零门槛体验「3D 视口 ↔ 光影实景」交互式对比滑块。
 */
async function clientDemoGrade(dataUrl, lighting) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      const filters = {
        afternoon: 'contrast(1.1) saturate(1.12) sepia(0.12) brightness(1.04)',
        morning: 'contrast(1.08) saturate(1.06) brightness(1.07)',
        evening: 'contrast(1.16) saturate(1.14) sepia(0.22) brightness(0.92)',
        studio: 'contrast(1.1) saturate(1.02) brightness(1.05)',
      };
      ctx.filter = filters[lighting] || filters.afternoon;
      ctx.drawImage(img, 0, 0);
      ctx.filter = 'none';
      // 柔和暗角增强摄影质感
      const grad = ctx.createRadialGradient(
        canvas.width * 0.5, canvas.height * 0.45, canvas.width * 0.2,
        canvas.width * 0.5, canvas.height * 0.5, canvas.width * 0.72
      );
      grad.addColorStop(0, 'rgba(255,248,235,0.04)');
      grad.addColorStop(1, 'rgba(28,22,16,0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      resolve({
        image: canvas.toDataURL('image/jpeg', 0.92),
        mode: 'demo',
        provider: 'browser-demo',
        model: 'film-grade',
        notice: '当前为纯前端演示模式。填入自己的 Gemini / 阿里云百炼 / OpenAI Key，或启用云端后端，即可生成照片级 AI 实景图。',
      });
    };
    img.onerror = () => reject(new Error('3D 画面读取失败，请重试。'));
    img.src = dataUrl;
  });
}

export default function RenderStudioModal({ open, onClose, snapshot, scene, onRequestCloud }) {
  const [lighting, setLighting] = useState('afternoon');
  const [prompt, setPrompt] = useState('');
  const [showByok, setShowByok] = useState(false);
  const [byok, setByok] = useState(loadByok);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [slider, setSlider] = useState(54);

  useEffect(() => {
    if (!open) {
      setError('');
      return;
    }
    setResult(null);
    setSlider(54);
  }, [open, snapshot]);

  function updateByok(patch) {
    const next = { ...byok, ...patch };
    setByok(next);
    try { sessionStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(next)); } catch {}
  }

  async function generate() {
    if (!snapshot || loading) return;
    setLoading(true);
    setError('');
    const itemNames = (scene.items || []).map(i => i.name).slice(0, 12).join('、');
    const summary = `房间类型：${roomTypes[scene.roomType] || '客厅'}，尺寸 ${scene.width.toFixed(1)}×${scene.depth.toFixed(1)}m，地面：${scene.faces?.floor || ''}，墙面：${scene.paint || scene.faces?.north || ''}，家具：${itemNames || '基础软装'}`;
    const payload = {
      image: snapshot,
      style: scene.style || '奶油风',
      room_type: scene.roomType || 'living',
      lighting,
      prompt: prompt.trim(),
      scene_summary: summary,
      provider: byok.provider || 'auto',
      ...(byok.apiKey.trim() ? { api_key: byok.apiKey.trim() } : {}),
      ...(byok.baseUrl.trim() ? { base_url: byok.baseUrl.trim() } : {}),
      ...(byok.model.trim() ? { model: byok.model.trim() } : {}),
    };
    try {
      const data = await onRequestCloud(payload);
      setResult(data);
      setSlider(62);
    } catch (err) {
      // 如果后端未连接且用户未强行指定外部 Key，则优雅降级到纯前端演示对比，不让开源体验中断
      if (!byok.apiKey.trim()) {
        try {
          const fallback = await clientDemoGrade(snapshot, lighting);
          setResult(fallback);
          setSlider(62);
        } catch (inner) {
          setError(inner.message);
        }
      } else {
        setError(err.message || '云端实景生成失败，请检查 API Key 或网络后重试。');
      }
    } finally {
      setLoading(false);
    }
  }

  function downloadResult() {
    if (!result?.image) return;
    const link = document.createElement('a');
    link.href = result.image;
    link.download = `haohaozhuang-${scene.style || 'render'}-${Date.now()}.jpg`;
    link.click();
  }

  if (!open) return null;

  return (
    <div className="render-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="render-studio-title">
      <div className="render-modal">
        <div className="render-modal-head">
          <div>
            <h2 id="render-studio-title">AI 实景效果图工作室</h2>
            <p className="card-sub">严格保持当前 3D 机位、墙体与家具摆位，一键升级为照片级室内光影。</p>
          </div>
          <button className="ghost pill" onClick={onClose} aria-label="关闭">关闭</button>
        </div>

        <div className="render-stage">
          {result?.image ? (
            <div className="compare-box" style={{ '--split': `${slider}%` }}>
              <img className="compare-img" src={result.image} alt="AI 实景效果图" />
              <div className="compare-before">
                <img className="compare-img" src={snapshot} alt="实时 3D 原始画面" />
              </div>
              <div className="compare-divider" aria-hidden="true"><span>↔</span></div>
              <span className="compare-tag left">实时 3D</span>
              <span className="compare-tag right">{result.mode === 'cloud_ai' ? 'AI 实景大片' : '光影预览（演示）'}</span>
              <input
                type="range"
                min={5}
                max={95}
                value={slider}
                aria-label="拖动对比实时 3D 与 AI 实景图"
                className="compare-slider"
                onChange={e => setSlider(Number(e.target.value))}
              />
            </div>
          ) : (
            <div className="compare-box">
              {snapshot && <img className="compare-img" src={snapshot} alt="当前 3D 视口截图" />}
              <span className="compare-tag left">当前 3D 机位</span>
            </div>
          )}
        </div>

        <div className="render-controls">
          <div className="render-row">
            <div className="segmented" role="group" aria-label="光影氛围">
              {LIGHTING_OPTIONS.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={lighting === key} onClick={() => setLighting(key)}>
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="ghost pill" onClick={() => setShowByok(v => !v)}>
              {showByok ? '收起云端 Key 设置' : '自带 API Key（可选）'}
            </button>
          </div>

          <div className="render-prompt-row">
            <input
              type="text"
              value={prompt}
              maxLength={300}
              placeholder="可选补充细节，例如：亚麻落地窗帘、柔和漫反射、地板木纹更自然"
              onChange={e => setPrompt(e.target.value)}
            />
            <button type="button" className="btn-primary pill" disabled={loading || !snapshot} onClick={generate}>
              {loading ? '正在生成实景图…' : result ? '重新生成' : '生成 AI 实景图'}
            </button>
            {result?.image && (
              <button type="button" className="pill" onClick={downloadResult}>下载高清图</button>
            )}
          </div>

          {showByok && (
            <div className="render-byok">
              <label>生图通道
                <select value={byok.provider} onChange={e => updateByok({ provider: e.target.value })}>
                  {PROVIDER_OPTIONS.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                </select>
              </label>
              <label>API Key（仅保存在当前标签页 sessionStorage，不落盘）
                <input
                  type="password"
                  value={byok.apiKey}
                  placeholder="AIza... / sk-..."
                  onChange={e => updateByok({ apiKey: e.target.value })}
                />
              </label>
              <label>自定义 Base URL（可选）
                <input
                  type="url"
                  value={byok.baseUrl}
                  placeholder="默认官方端点，可填中转地址"
                  onChange={e => updateByok({ baseUrl: e.target.value })}
                />
              </label>
              <label>指定模型名（可选）
                <input
                  type="text"
                  value={byok.model}
                  placeholder="如 gemini-2.5-flash-image / wanx2.1-imageedit"
                  onChange={e => updateByok({ model: e.target.value })}
                />
              </label>
            </div>
          )}

          {error && <p role="alert" className="notice warn">{error}</p>}
          {result?.notice && <p role="status" className="card-sub" style={{ margin: 0 }}>{result.notice}</p>}
        </div>
      </div>
    </div>
  );
}
