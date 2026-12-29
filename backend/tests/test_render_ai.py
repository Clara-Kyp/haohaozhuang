import base64
import io
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from backend.main import app
from backend.render_ai import RenderPreviewInput, build_render_prompt, resolve_render_provider


def _sample_data_url():
    img = Image.new("RGB", (64, 48), (220, 210, 195))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


class RenderAITests(unittest.TestCase):
    def test_health_exposes_ai_render_feature(self):
        with TestClient(app) as client:
            res = client.get("/api/health").json()
            self.assertTrue(res["features"]["ai_render"])

    def test_render_preview_demo_mode_without_keys(self):
        env = {k: v for k, v in os.environ.items() if k not in {
            "RENDER_PROVIDER", "GEMINI_API_KEY", "DASHSCOPE_API_KEY", "OPENAI_API_KEY"
        }}
        with patch.dict(os.environ, env, clear=True):
            with TestClient(app) as client:
                resp = client.post("/api/render-preview", json={
                    "image": _sample_data_url(),
                    "style": "奶油风",
                    "room_type": "living",
                    "lighting": "afternoon",
                    "prompt": "亚麻窗帘柔光",
                })
                self.assertEqual(resp.status_code, 200)
                body = resp.json()
                self.assertEqual(body["mode"], "demo")
                self.assertTrue(body["image"].startswith("data:image/jpeg;base64,"))
                self.assertIn("奶油风", body["prompt"])
                self.assertIn("STRICT STRUCTURE PRESERVATION", body["prompt"])

    def test_resolve_provider_prefers_byok_key(self):
        payload = RenderPreviewInput(
            image=_sample_data_url(),
            provider="auto",
            api_key="AIzaTestKey123456",
        )
        provider, key, base, model = resolve_render_provider(payload)
        self.assertEqual(provider, "gemini")
        self.assertEqual(key, "AIzaTestKey123456")
        self.assertIn("googleapis.com", base)
        self.assertTrue(model)

    def test_prompt_contains_lighting_and_refinement(self):
        payload = RenderPreviewInput(
            image=_sample_data_url(),
            style="原木风",
            room_type="bedroom",
            lighting="evening",
            prompt="床头增加暖光壁灯",
        )
        prompt = build_render_prompt(payload)
        self.assertIn("bedroom", prompt)
        self.assertIn("2700K", prompt)
        self.assertIn("床头增加暖光壁灯", prompt)


if __name__ == "__main__":
    unittest.main()
