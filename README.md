# 好好装 · 纯云端 3D 家居设计与 AI 实景工作台

装修开工前，先在浏览器里摆好 3D 家具，再一键生成照片级 AI 实景效果图。  
**纯云端轻量化架构**：无需本地安装 Blender、ComfyUI 或任何显卡环境，打开网页即可体验实时 3D 试装、自然光影预览与一句话改全屋方案。

[在线试用示例户型](https://clara-kyp.github.io/haohaozhuang/)

## 核心亮点

- **清爽流畅的实时 3D 试装**：基于 React Three Fiber 的按需渲染引擎（`frameloop="demand"`）+ 自然全景 HDRI 环境反射 + 柔和接触阴影与褶皱窗帘；家具自由拖动支持**靠墙自动吸附**与**碰撞平滑贴边滑动**。
- **一键 AI 实景效果图（Before / After 对比）**：在 3D 视口内点击「✨ 生成 AI 实景图」，严格保持当前机位、墙体与家具结构，支持 **Google Gemini Image / 阿里云百炼通义万相 / OpenAI 兼容接口** 以及前端自带 Key（BYOK）；无 Key 时也可零门槛体验光影对比滑块。
- **一句话 Agent 改全屋家具**：支持单次调用操控全屋多件家具（移动、调色、增删、换风格与六面材质），例如「把沙发换成墨绿色」「加一盆绿植」「茶几往左移 30cm」。
- **户型核对与陈设清单**：上传户型图识别房间、校准实测尺寸、比较动线与收纳方案，再生成带尺寸和搭配理由的完整陈设清单。

## 快速开始

1. 打开在线版，选择「两室一厅 · 竖厅」或「带前后院 · 小户型」，点击「试用示例户型」。
2. 选中房间进入陈设规划，确认清单后进入 3D 空间自由拖拽、换材质或用一句话调整家具。
3. 调整好满意的室内机位，点击左上角 **「✨ 生成 AI 实景图」**，左右拖动滑块对比实时 3D 与实景效果。

## 云端部署（零本地重依赖）

1. **后端（Render / 任意 Python 容器）**：在 Render 导入 [render.yaml](render.yaml)，按需填入 `GEMINI_API_KEY`、`DASHSCOPE_API_KEY`、`OPENAI_API_KEY` 或 `MINIMAX_API_KEY`（完整变量见 [.env.example](.env.example)）。
2. **前端（GitHub Pages / Vercel）**：将后端 HTTPS 地址填入 GitHub Actions 变量 `AI_API_ORIGIN`，运行 **Deploy GitHub Pages** 即可。

## 本地开发与验证

```bash
npm --prefix app install
npm --prefix app test
npm --prefix app run build
python3 -m unittest discover -s backend/tests
```

本地同时启动前端与后端：

```bash
.venv/bin/python scripts/start_local.py
```

访问 `http://127.0.0.1:5173/`。模型与贴图来源参见 [模型清单](app/public/models/sources.json) 和 [贴图清单](app/public/textures/sources.json)。

[产品需求](PRD.md) · [页面路由](ROUTING.md) · [模型提示词](PROMPTS.md) · [更新记录](https://github.com/Clara-Kyp/haohaozhuang/commits/main/)
