---
name: weike-teaching-video
description: 在 D:\hackathon\weike 中制作面向学生的 AI 教学微课：解析 PPTX/PDF/DOCX 课件，提取知识点，调用 HyperFrames Skill 与规划模型设计动态分镜，对话迭代后由 Qwen TTS 配音并渲染 MP4。也用于排查分镜超长、HyperFrames check 失败、TTS 超时与缓存复用。
whenToUse: 当用户要求用课件生成教学视频、把知识点做成动画微课、修改/迭代织影智能体的分镜与风格、重启或排查本地视频导演服务时使用。
---

# 织影 · AI 教学视频导演

项目根目录：`D:\hackathon\weike`。本地服务：<http://127.0.0.1:4317>（只监听 127.0.0.1）。详细架构与实测记录见 [README.md](../../../README.md)，TTS 配置见 [README_TTS.md](../../../README_TTS.md)。

## 安全约束（先读）

- 密钥只留在 `.env.local` 与 `.data/settings.json`，两者均在 `.gitignore` 中；**绝不读取、打印或提交密钥**，API 返回体也不含密钥。
- 不要提交 `output/`、`.data/`、`vendor/`、`.tmp/`、`__pycache__/`。
- 渲染使用 HyperFrames Skill 的 launcher（`~/.agents/skills/hyperframes/scripts/plugin-cli.mjs`），并设置 `HYPERFRAMES_NO_TELEMETRY=1`。
- 用户已有项目不得擅自重写或覆盖；先确认目标 `project.id`。

## 工作流程

1. **启动服务**（若未运行）：
   ```powershell
   cd D:\hackathon\weike
   npm start
   ```
   运行前先 `GET /api/health` 确认 `hyperframes.installed=true`、`tts.configured=true`、`styles` 有 7 套风格。

2. **创建课程项目**：`POST /api/projects`，字段 `title`、`brief`（学段、知识点、难点、时长）、`aspectRatio`（`16:9`/`9:16`/`1:1`）、`stylePreset`（`auto` 或 7 套风格之一）、`voice`。

3. **上传课件**：`POST /api/projects/{id}/materials`，原始请求体为文件二进制，请求头 `Content-Type` 与 `X-File-Name`（URL 编码文件名）。`extract_courseware.py` 会自动解析 PPTX/PDF/DOCX 的逐页文字与嵌入插图，并把插图注册为可引用的 `image` 素材。

4. **生成分镜**：`POST /api/projects/{id}/storyboard/generate`，`{"mode":"auto"}`。提示词注入已安装的 HyperFrames `SKILL.md` 全文与哈希、教学法要求、7 套风格语法、8 种讲解图形 Schema。超过 12 镜会自动聚焦合并（保留开场、总结与全部知识点），并在 `lastGeneration.compaction` 记录。

5. **对话迭代**：`POST /api/projects/{id}/storyboard/revise`，`{"feedback":"..."}`。支持换风格、增加过程/例题/图解镜头、压缩节奏等；每次生成新版本并保留历史。

6. **渲染成片**：`POST /api/projects/{id}/render`，随后轮询 `GET /api/projects/{id}` 直到 `status` 为 `completed` 或 `failed`。管线为：Qwen TTS 逐镜配音 → 按 pattern/style 生成 GSAP 工程 → `lint` → `check` → `render` → FFprobe 与导出封面。
   - 成片：`GET /api/projects/{id}/video`（支持 Range），下载加 `?download=1`；本地文件在 `output/`。
   - 分镜脚本：`GET /api/projects/{id}/storyboard.md`。
   - 预览封面：`GET /api/projects/{id}/poster`。

## 8 种讲解图形与 7 套风格

pattern：`hook`（悬念导入）、`concept`（概念拆解）、`process`（过程路径）、`compare`（对比辨析）、`image_explain`（图解观察：图像推近 + 百分比坐标标注）、`formula`（公式推导）、`example`（例题精讲）、`summary`（知识总结）。

stylePreset：`chalk` 黑板板书、`blueprint` 科技蓝图、`editorial` 杂志编辑、`notebook` 手账笔记、`papercraft` 纸艺拼贴、`neonlab` 未来实验室、`campus` 校园波普。每套风格改变字体、背景纹理、卡片造型、装饰、配色与动效曲线，不只是换色。

## 常见故障与处理

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `模型分镜格式不合法：单个分镜最多允许 12 个场景` | 旧版服务未加载自动压缩逻辑，或模型输出过多 | 重启服务加载 `src/director.js`；当前版本会自动压缩到约 10 镜并保留全部知识点 |
| `HyperFrames check 失败（退出码 1）` + `dur is not defined` / `ctx is not defined` | 动画模板把服务端变量泄漏进浏览器脚本 | 检查 `src/composition.js` 的 `ambientAnimation`/`animationsFor` 中未插值的 `${...}`；生成后用 `node --check` 或 `check --json` 验证 |
| `第 N 镜配音失败：websocket connection could not established within 5s` | DashScope WebSocket 瞬时握手超时 | `src/tts.js` 已内置 1.2s→3s→6s→10s 退避重试与逐镜哈希缓存；点击重试会复用旧成功文件，必要时可直接重试 |
| `InvalidApiKey` / `403 Endpoint.AccessDenied` | TTS Key 与端点不匹配 | 当前配置为 `qwen-audio-3.1-tts-plus` + `wss://dashscope.aliyuncs.com/api-ws/v1/inference`；不要把第三方 MaaS Key 混用到 TTS |
| 模型输出被截断 / `LLM_BAD_JSON` | 多镜头改稿超出 completion 预算 | 检查 `LLM_MAX_TOKENS`（默认 16000）或简化简报；系统会在截断后要求压缩重试 |
| 需要恢复/修改配置 | 本地环境 | `DASHSCOPE_*` 在 `.env.local`；LLM 与风格在网页「模型与引擎设置」/`.data/settings.json` |

## 验证命令

```powershell
cd D:\hackathon\weike
node --test --test-isolation=none tests/tts.test.js tests/director.test.js tests/composition.test.js
Get-Content .env.local | Select-String '^DASHSCOPE_TTS_MODEL='   # 只查看模型名，不打印密钥
```

样例课件位于 `examples/function-limit/`，可直接用它验证课件解析与两幅真实函数图像的 `image_explain` 讲解。
