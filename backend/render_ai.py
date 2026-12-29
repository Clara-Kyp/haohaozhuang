"""纯云端多通道 AI 实景效果图渲染管线（支持 Gemini / 阿里云百炼 / OpenAI 兼容 + BYOK）。"""
import base64
import io
import os
import re
import time
from typing import Literal

import httpx
from fastapi import HTTPException
from PIL import Image, ImageEnhance, ImageFilter
from pydantic import BaseModel, Field

LIGHTING_PRESETS = {
    "morning": "soft natural morning sunlight streaming through the window, crisp airy daylight, gentle warm shadows",
    "afternoon": "golden afternoon sunbeams casting soft diagonal light across the floor, warm inviting interior ambiance",
    "evening": "cozy evening interior lighting, warm 2700K floor lamps and subtle indirect ceiling cove glow, twilight outside the window",
    "studio": "balanced overcast architectural daylight, soft diffused global illumination, clean editorial interior photography",
}

ROOM_LABELS = {
    "living": "living room",
    "bedroom": "bedroom",
    "kitchen": "kitchen",
    "bath": "bathroom",
    "dining": "dining room",
    "study": "home study",
    "circulation": "entryway",
    "court": "balcony courtyard",
    "other": "interior room",
}


class RenderPreviewInput(BaseModel):
    image: str = Field(max_length=16_100_000)
    style: str = Field(default="奶油风", max_length=40)
    room_type: str = Field(default="living", max_length=24)
    lighting: Literal["morning", "afternoon", "evening", "studio"] = "afternoon"
    prompt: str = Field(default="", max_length=600)
    scene_summary: str = Field(default="", max_length=800)
    # 可选 BYOK（Bring Your Own Key），仅当前请求内存使用，不落盘
    provider: Literal["auto", "gemini", "dashscope", "openai", "demo"] = "auto"
    api_key: str | None = Field(default=None, max_length=256)
    base_url: str | None = Field(default=None, max_length=256)
    model: str | None = Field(default=None, max_length=120)


def _decode_data_url(value: str) -> tuple[str, bytes]:
    match = re.fullmatch(r"data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)", value)
    if not match:
        raise HTTPException(422, "3D 截图格式无效，需为 PNG、JPG 或 WebP。")
    try:
        raw = base64.b64decode(match.group(2), validate=True)
    except ValueError:
        raise HTTPException(422, "3D 截图数据损坏。")
    if len(raw) > 12_000_000:
        raise HTTPException(413, "截图体积过大。")
    return match.group(1), raw


def build_render_prompt(payload: RenderPreviewInput) -> str:
    room = ROOM_LABELS.get(payload.room_type, "interior room")
    lighting = LIGHTING_PRESETS.get(payload.lighting, LIGHTING_PRESETS["afternoon"])
    parts = [
        f"Transform this 3D interior layout preview into an ultra-photorealistic architectural photography shot of a {room} in {payload.style} style.",
        "STRICT STRUCTURE PRESERVATION: Keep the exact camera angle, room walls, window position, ceiling shape, and every furniture piece's exact position, scale, and orientation unchanged.",
        f"LIGHTING & ATMOSPHERE: {lighting}, physically accurate global illumination, soft contact shadows, subtle ambient occlusion in wall corners.",
        "MATERIALS & REALISM: Upgrade flat 3D surfaces into realistic tactile materials—natural wood grain with subtle sheen, woven linen/boucle fabric with soft folds, realistic plaster walls, delicate sheer curtains, lifelike foliage, editorial Architectural Digest photography, shot on 24mm tilt-shift lens, 8k detail.",
    ]
    if payload.scene_summary.strip():
        parts.append(f"SCENE DETAILS: {payload.scene_summary.strip()}")
    if payload.prompt.strip():
        parts.append(f"USER REFINEMENT: {payload.prompt.strip()}")
    return "\n".join(parts)


def resolve_render_provider(payload: RenderPreviewInput) -> tuple[str, str | None, str | None, str | None]:
    """按请求参数与环境变量解析实际生图通道。"""
    requested = payload.provider
    if requested == "demo":
        return "demo", None, None, None

    if requested == "auto":
        env_provider = (os.getenv("RENDER_PROVIDER") or "").strip().lower()
        if env_provider in {"gemini", "dashscope", "openai"}:
            requested = env_provider
        elif payload.api_key:
            # 简单按常见前缀猜测
            key = payload.api_key.strip()
            if key.startswith("AIza"):
                requested = "gemini"
            elif key.startswith("sk-"):
                requested = "dashscope" if (payload.base_url and "dashscope" in payload.base_url) else "openai"
            else:
                requested = "gemini"
        elif os.getenv("GEMINI_API_KEY"):
            requested = "gemini"
        elif os.getenv("DASHSCOPE_API_KEY"):
            requested = "dashscope"
        elif os.getenv("OPENAI_API_KEY"):
            requested = "openai"
        else:
            return "demo", None, None, None

    if requested == "gemini":
        key = (payload.api_key or os.getenv("GEMINI_API_KEY") or "").strip()
        base = (payload.base_url or os.getenv("GEMINI_BASE_URL") or "https://generativelanguage.googleapis.com").rstrip("/")
        model = (payload.model or os.getenv("GEMINI_IMAGE_MODEL") or "gemini-2.5-flash-image").strip()
        return ("gemini", key, base, model) if key else ("demo", None, None, None)

    if requested == "dashscope":
        key = (payload.api_key or os.getenv("DASHSCOPE_API_KEY") or "").strip()
        base = (payload.base_url or os.getenv("DASHSCOPE_IMAGE_BASE_URL") or "https://dashscope.aliyuncs.com").rstrip("/")
        model = (payload.model or os.getenv("DASHSCOPE_IMAGE_MODEL") or "wanx2.1-imageedit").strip()
        return ("dashscope", key, base, model) if key else ("demo", None, None, None)

    if requested == "openai":
        key = (payload.api_key or os.getenv("OPENAI_API_KEY") or "").strip()
        base = (payload.base_url or os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        model = (payload.model or os.getenv("OPENAI_IMAGE_MODEL") or "gpt-image-1").strip()
        return ("openai", key, base, model) if key else ("demo", None, None, None)

    return "demo", None, None, None


async def _render_gemini(mime: str, raw: bytes, prompt: str, key: str, base: str, model: str) -> str:
    url = f"{base}/v1beta/models/{model}:generateContent"
    body = {
        "contents": [{
            "parts": [
                {"text": prompt},
                {"inline_data": {"mime_type": mime, "data": base64.b64encode(raw).decode()}},
            ]
        }],
        "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
    }
    async with httpx.AsyncClient(timeout=110) as client:
        resp = await client.post(url, params={"key": key}, json=body)
        if resp.status_code in (401, 403):
            raise HTTPException(503, "Gemini API Key 无效或未开通图像生成权限。")
        resp.raise_for_status()
        data = resp.json()
    for candidate in data.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            inline = part.get("inlineData") or part.get("inline_data")
            if inline and inline.get("data"):
                out_mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                return f"data:{out_mime};base64,{inline['data']}"
    raise HTTPException(502, "Gemini 未返回图像数据，请更换提示词或模型重试。")


async def _render_openai(mime: str, raw: bytes, prompt: str, key: str, base: str, model: str) -> str:
    url = f"{base}/images/edits"
    ext = "png" if mime == "image/png" else "jpg"
    files = {"image": (f"scene.{ext}", raw, mime)}
    form = {"model": model, "prompt": prompt, "size": "1536x1024", "response_format": "b64_json"}
    async with httpx.AsyncClient(timeout=110) as client:
        resp = await client.post(url, headers={"Authorization": f"Bearer {key}"}, data=form, files=files)
        if resp.status_code in (401, 403):
            raise HTTPException(503, "OpenAI 兼容 API Key 无效或无图像编辑权限。")
        resp.raise_for_status()
        data = resp.json()
    item = (data.get("data") or [{}])[0]
    if item.get("b64_json"):
        return f"data:image/png;base64,{item['b64_json']}"
    if item.get("url"):
        async with httpx.AsyncClient(timeout=60) as client:
            img_resp = await client.get(item["url"])
            img_resp.raise_for_status()
            out_mime = img_resp.headers.get("content-type", "image/png").split(";")[0]
            return f"data:{out_mime};base64,{base64.b64encode(img_resp.content).decode()}"
    raise HTTPException(502, "图像接口未返回有效图片。")


async def _render_dashscope(mime: str, raw: bytes, prompt: str, key: str, base: str, model: str) -> str:
    data_url = f"data:{mime};base64,{base64.b64encode(raw).decode()}"
    url = f"{base}/api/v1/services/aigc/image2image/image-synthesis"
    headers = {"Authorization": f"Bearer {key}", "X-DashScope-Async": "enable"}
    payload = {
        "model": model,
        "input": {"function": "stylization_all", "prompt": prompt, "base_image_url": data_url},
        "parameters": {"n": 1},
    }
    async with httpx.AsyncClient(timeout=110) as client:
        submit = await client.post(url, headers=headers, json=payload)
        if submit.status_code in (401, 403):
            raise HTTPException(503, "阿里云百炼 API Key 无效或未开通通义万相图像编辑服务。")
        submit.raise_for_status()
        task_id = submit.json().get("output", {}).get("task_id")
        if not task_id:
            raise HTTPException(502, "阿里云百炼未返回任务编号。")
        task_url = f"{base}/api/v1/tasks/{task_id}"
        for _ in range(36):
            poll = await client.get(task_url, headers={"Authorization": f"Bearer {key}"})
            poll.raise_for_status()
            out = poll.json().get("output", {})
            status = out.get("task_status")
            if status == "SUCCEEDED":
                img_url = (out.get("results") or [{}])[0].get("url")
                if not img_url:
                    break
                img_resp = await client.get(img_url)
                img_resp.raise_for_status()
                out_mime = img_resp.headers.get("content-type", "image/png").split(";")[0]
                return f"data:{out_mime};base64,{base64.b64encode(img_resp.content).decode()}"
            if status in ("FAILED", "CANCELED"):
                raise HTTPException(502, out.get("message") or "阿里云百炼实景渲染失败。")
            await _sleep(2.0)
    raise HTTPException(504, "阿里云百炼实景渲染超时，请稍后重试。")


async def _sleep(seconds: float):
    import asyncio
    await asyncio.sleep(seconds)


def _demo_film_grade(raw: bytes, lighting: str) -> str:
    """无云端生图 Key 时的零门槛演示滤镜：模拟摄影级色温、柔光晕影与胶片对比度，并明确标记为 demo 模式。"""
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    # 轻微柔光高光叠加（bloom）
    glow = img.filter(ImageFilter.GaussianBlur(radius=14))
    blended = Image.blend(img, glow, 0.14)
    # 按光影预设微调色温与对比度
    r, g, b = blended.split()
    if lighting == "evening":
        r = r.point(lambda v: min(255, int(v * 1.08)))
        g = g.point(lambda v: min(255, int(v * 0.98)))
        b = b.point(lambda v: min(255, int(v * 0.84)))
    elif lighting == "morning":
        r = r.point(lambda v: min(255, int(v * 1.02)))
        b = b.point(lambda v: min(255, int(v * 1.05)))
    elif lighting == "afternoon":
        r = r.point(lambda v: min(255, int(v * 1.07)))
        g = g.point(lambda v: min(255, int(v * 1.02)))
        b = b.point(lambda v: min(255, int(v * 0.92)))
    graded = Image.merge("RGB", (r, g, b))
    graded = ImageEnhance.Contrast(graded).enhance(1.12)
    graded = ImageEnhance.Color(graded).enhance(1.08)
    graded = ImageEnhance.Sharpness(graded).enhance(1.18)
    buf = io.BytesIO()
    graded.save(buf, format="JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


async def render_preview(payload: RenderPreviewInput) -> dict:
    started = time.time()
    mime, raw = _decode_data_url(payload.image)
    prompt = build_render_prompt(payload)
    provider, key, base, model = resolve_render_provider(payload)

    if provider == "demo":
        return {
            "image": _demo_film_grade(raw, payload.lighting),
            "mode": "demo",
            "provider": "demo",
            "model": "preview-grade",
            "prompt": prompt,
            "elapsed_ms": int((time.time() - started) * 1000),
            "notice": "当前为无 Key 光影预览模式。填入 Gemini / 阿里云百炼 / OpenAI API Key 即可一键生成照片级 AI 实景大图。",
        }

    try:
        if provider == "gemini":
            out_image = await _render_gemini(mime, raw, prompt, key, base, model)
        elif provider == "dashscope":
            out_image = await _render_dashscope(mime, raw, prompt, key, base, model)
        else:
            out_image = await _render_openai(mime, raw, prompt, key, base, model)
    except HTTPException:
        raise
    except httpx.HTTPStatusError as err:
        raise HTTPException(502, f"{provider} 实景渲染失败（HTTP {err.response.status_code}）。")
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as err:
        raise HTTPException(502, f"{provider} 实景渲染请求异常，请检查网络或 API Key 后重试。")

    return {
        "image": out_image,
        "mode": "cloud_ai",
        "provider": provider,
        "model": model,
        "prompt": prompt,
        "elapsed_ms": int((time.time() - started) * 1000),
        "notice": f"已由云端 {provider}（{model}）按当前 3D 机位与家具结构生成实景效果图。",
    }
