# 织影 · AI 教学视频导演

面向学生的智能教学微课生成系统：老师上传 **PPTX / PDF / DOCX 课件或教学素材**，智能体先解析课件并识别知识点，再为每个知识点选择不同的**动态讲解图形**与**整套视觉风格**，交付可对话迭代的教学分镜。老师确认后，系统调用 Qwen TTS 用老师口吻逐镜讲解，再由 HyperFrames Skill 逐帧渲染为带声音、带动态图形、带图像标注的 MP4 微课。

运行地址：<http://127.0.0.1:4317>

项目内已沉淀 DSH Skill：[.dsh/skills/weike-teaching-video/SKILL.md](.dsh/skills/weike-teaching-video/SKILL.md)，在 DSH 中打开本项目后即可通过 `/weike-teaching-video` 调用，涵盖启动、课件上传、分镜迭代、渲染与故障排查。

## 这次升级解决了什么

| 原来的问题 | 现在的教学智能体 |
| --- | --- |
| 每个镜头都像静态图片＋标题 | 8 种真正不同的讲解图形：悬念导入、概念拆解、过程路径、对比辨析、图解观察、公式推导、例题精讲、知识总结；每个镜头都有 GSAP 入场、生长、描边、节点弹出、卡片归位、移轴或标注脉冲等时间轴动画 |
| 图片只是压暗当背景 | `image_explain` 把图片放进独立图示框，缓慢推近/平移，在模型或老师指定的百分比位置逐个弹出编号标注，左侧同步出现观察卡片；课件内嵌插图会被自动提取并参与图解 |
| 生成器只有一套固定模板 | 7 套视觉语法：黑板板书、科技蓝图、杂志编辑、手账笔记、纸艺拼贴、未来实验室、校园波普；不仅换颜色，还改变字体、背景纹理、卡片造型、装饰图形、阴影、动效曲线与节奏 |
| 只适合品牌/风景素材 | 以知识点为第一等公民：每个镜头绑定 `knowledgePointId`，讲解围绕“概念—过程—对比—例题—回顾”的教学结构展开 |
| 只能手工上传图片文字 | 自动解析真实课件：PPTX 逐页标题/正文/表格/演讲者备注并提取嵌入图片；PDF 逐页文字；DOCX 标题分段、正文、表格并提取内嵌图片 |

## 使用流程

1. 打开 <http://127.0.0.1:4317>，点「新建影片项目」。
2. 填课程名称、教学目标与学情（学段、重点、难点、时长）。选择画幅与**视觉风格**（自动匹配或指定 7 种之一）。
3. 在「课件与素材」拖入 PPTX/PDF/DOCX：
   - 页面状态显示解析出的页/节数、字数和自动生成的课件插图缩略图；
   - 可展开查看提取出的文字；
   - 也可以继续上传独立图片、视频、音频、TXT/MD 作为补充素材。
4. 点击「设计知识点与教学分镜」。系统把 HyperFrames Skill、教学法要求、课件逐页内容与插图一起交给规划模型。
5. 查看「本节要讲清的知识点」和每个动态镜头卡：
   - 卡片显示讲解图形、知识点绑定、画面标题、旁白、图形要点、动态步骤、对比项、公式、图上标注编号等；
   - 可导出 Markdown 教学分镜脚本。
6. 在「和教学导演继续磨课」用自然语言迭代，例如：
   - “把第二个知识点换成图片标注讲解，标出横纵坐标的变化。”
   - “换成科技蓝图风格，增加一个过程拆解镜头和一道随堂练习。”
   - “动画更生动，旁白更口语化，多联系学生生活。”
   每次得到新版本，保留版本历史。
7. 点击「确认分镜，生成教学微课」。进度面板依次显示：逐镜配音 → 动态图解编排 → 技能质检 → 渲染成片。
8. 在页面内播放或下载 MP4；成片同时导出到 `output/`。

## 真实端到端验证：高一数学《函数的极限》

### 输入

- 样例课件：[函数的极限_课件.pptx](examples/function-limit/函数的极限_课件.pptx)，8 页真实 PPTX：热茶冷却情境、极限定义、两幅函数图像、左右极限、0/0 型例题、方法步骤、常见误区、课堂小结，内嵌两张 1600×1000 教学图。
- 教学需求：面向高一学生，纠正“把 x 直接代入就是求极限”的误解，讲清趋近过程、左右极限与极限存在条件，并演示先变形再求值。
- 规划模型：用户本机已配置的 OpenAI 兼容多模态模型 `deepseek-v4.1-flash-1214`（视觉开启）；TTS：`qwen-audio-3.1-tts-plus` / `longanhuan_v3.1`（WebSocket 流式接口）；渲染：HyperFrames `0.10.74`。

### 课件解析结果

- 识别 8 页、约 1134 字；
- 自动提取并注册两张课件插图：第 3 页 `limit-curve.png`、第 4 页 `left-right-limit.png`，尺寸 1600×1000；
- 课件正文与两张真实图片一起交给多模态模型。

### 模型产出的教学分镜

自动选用 **黑板板书（chalk）** 风格，提炼 **4 个知识点**，设计 **7 个不同的动态镜头**：

| 镜头 | 讲解图形 | 教学内容 | 实际动态 |
| --- | --- | --- | --- |
| 1 | `hook` 悬念导入 | 90°C 热茶在 25°C 房间会越来越接近几度？ | 问号缩放旋转；标题按字弹跳入场；提示箭头循环轻跳 |
| 2 | `formula` 公式推导 | `lim(x→x₀) f(x) = A` 三个符号逐项解释 | 公式缩放弹出后呼吸脉冲；括号展开；虚线轨道缓慢旋转；三条要点依次浮现 |
| 3 | `image_explain` 图解观察 | 第 3 页空心点图：x=1 无定义，但左右都趋近 2 | 图框滑入；曲线图整体推近/平移；三个标注按模型给出的坐标逐个脉冲弹出；左侧观察卡同步出现 |
| 4 | `compare` 对比辨析 | 极限（趋近趋势） ≠ 函数值（这一刻取值） | 左右卡片相向滑入；VS 徽章旋转弹出；两边要点依次高亮；中间对比关系 |
| 5 | `image_explain` 图解观察 | 第 4 页左右极限图：左=1、右=2，极限不存在 | 第二幅真实插图推近；三个标注逐个定位并脉冲；左侧三点结论随旁白出现 |
| 6 | `example` 例题精讲 | 求 `lim(x→1)(x²−1)/(x−1)`：代入得 0/0 → 因式分解 → 约分 → 得 2 | 左侧例题提示卡入场；右侧解题板推进；三个步骤的勾选徽章依次弹出 |
| 7 | `summary` 知识总结 | 看类型 → 变形 → 求值 → 检验 | 纵向连线生长；四张回顾卡由下向上依次归位；每张卡的完成勾选弹出 |

模型为两幅图生成的标注与真实画面吻合，例如第一幅图的“空心点”指向约 `(44%, 48%)`，第二幅图“左极限=1”和“右极限=2”分别落在约 `(27%, 52%)` 与 `(60%, 38%)`。

### 真实成片

- 成片：[函数的极限-05ff.mp4](output/函数的极限-05ff.mp4)
- 规格：H.264、1920×1080、30 fps、69.3 秒、2079 帧、约 17.1 MiB；
- 音频：AAC 双声道 48 kHz，真实 Qwen 老师口吻讲解 7 段；平均音量 -23.8 dB、峰值 -3.6 dB；
- 教学旁白较长，系统自动将 7 个镜头从计划 57.0 秒扩展到 69.3 秒，未截断讲解；
- 配音具备弹性：单镜 WebSocket 握手超时等瞬时网络故障会按 1.2s → 3s → 6s → 10s 退避最多尝试 5 次；鉴权/配置错误不盲目重试；每段成功音频按文本、音色、模型哈希记录在 `voice/voice-manifest.json`，若后一镜失败，点击重试会复用已成功的前序配音，不必整节课重新合成；升级前已经成功的旧配音也会根据上次失败记录中的逐镜完成事件经 FFprobe 验证后接管进缓存；
- 已切换为 `qwen-audio-3.1-tts-next` HTTPS 音频生成接口（见 [README_TTS.md](README_TTS.md)）：接入脚本、默认模型与端点已更新，新的端到端验证（5 镜、科技蓝图风格）通过 lint/check 并产出 55.2 秒带声成片；模型变更会使旧配音缓存键自动失效，重试旧项目时会用新模型重新配音；
- HyperFrames `lint`、运行时 `check`、布局、对比度、动效、音频检查全部通过；
- 已对 7 个镜头逐一出帧目视检查：黑板纹理、虚线粉笔手绘感卡片、大号衬线标题、公式轨道、对比卡、真实图像标注框、例题步骤板与知识回顾图均为不同的教学图形；
- 又抽取每镜“入场阶段”和“稳定阶段”两帧做像素差：7 个镜头均有变化，其中两处 `image_explain` 约 50% 像素发生变化（推近、标注脉冲），对比/总结/例题约 11%–16% 变化，证实不是静态图片。

### 真实迭代验证

在不覆盖已交付成片的前提下，直接用真实多模态模型做了二次分镜预检：反馈“换成科技蓝图风格，增加过程拆解和随堂练习，旁白更精炼”。模型成功返回第 2 版：风格切为 `blueprint`，镜头从 7 个扩展到 9 个，新增 `process` 冷却过程拆解与 `example` 随堂练习，同时保留两处图像讲解。该轮输出约 8792 completion tokens，因此默认输出预算提升到 16000，并加入截断感知的压缩重试，避免大课件/多镜头改稿被静默截断。

## 架构

```text
课件上传（PPTX/PDF/DOCX/图片/文本）
        │
        ├─ extract_courseware.py（DSH bundled Python：python-pptx / python-docx / pypdf / Pillow）
        │      逐页文字、标题、表格、备注、内嵌插图
        ▼
素材库 + 课件逐页文本 + 自动提取的插图（可引用 id）
        │
        ├─ 读取 ~/.agents/skills/hyperframes/SKILL.md（全文 + SHA-256）
        ├─ 教学法提示词 + 7 种风格语法 + 8 种讲解图形 Schema
        ▼
多模态规划模型（OpenAI 兼容）
        │
        ▼
分镜 JSON：知识点、pattern、points/steps/compare/callouts/formula、stylePreset
        │  ├─ 归一化、限幅、纯文本转义
        │  ├─ 版本历史 / 教学 Markdown 导出
        │  └─ 自然语言反馈迭代（整套重写）
        ▼
Qwen TTS 逐镜合成 → FFprobe 实际音频时长
        ▼
src/composition.js：按 pattern 生成图形 DOM；按 style 生成整套 CSS；输出 GSAP paused 根时间轴
        ▼
HyperFrames Skill Launcher：lint → check → render
        ▼
H.264 + AAC MP4 + 自动预览封面 → output/
```

### 关键文件

| 文件 | 作用 |
| --- | --- |
| `extract_courseware.py` | PPTX/PDF/DOCX 解析与内嵌插图提取，UTF-8 JSON 输出 |
| `src/styles.js` | 7 套风格设计令牌、8 种讲解图形的元数据 |
| `src/materials.js` | 上传、类型识别、课件解析调用、派生插图注册、FFprobe |
| `src/director.js` | 教学法提示词、Skill 注入、结构化分镜归一化、真实 LLM 生成/改稿、离线教学演示导演、Markdown 导出 |
| `src/composition.js` | 动态教学视频编译器：讲解图形 DOM、7 套 CSS 语法、GSAP 时间轴、音轨与时长适配 |
| `src/llm.js` | OpenAI 兼容 Chat Completions、JSON 模式回退、超时/限流重试、finish_reason 记录 |
| `src/tts.js` / `tts_dashscope.py` | Qwen TTS 逐镜配音、重试与哈希缓存、实际时长检测 |
| `src/renderer.js` | 真实管线：TTS → 构建工程 → lint → check → render → FFprobe → 导出/封面 |
| `src/server.js` | 本地仅 `127.0.0.1` 的 API、流式上传/视频 Range/封面/分镜 Markdown |
| `public/` | 教学版单页工作台：知识点地图、7 风格选择器、动态图解分镜卡、磨课输入与渲染进度 |
| `examples/function-limit/` | 真实数学课样例：8 页 PPTX、两张示意图、素材与课件 |
| `tests/` | 8 项测试：Skill、归一化、教学演示导演、真实接口 Mock、7 风格、8 图形、时间轴、旁白适配 |

## 分镜 Schema 摘要

```json
{
  "title": "微课标题",
  "stylePreset": "chalk | blueprint | editorial | notebook | papercraft | neonlab | campus",
  "knowledgePoints": [{"id":"kp-1","title":"知识点","explanation":"准确解释","example":"例子"}],
  "scenes": [{
    "pattern": "hook | concept | process | compare | image_explain | formula | example | summary",
    "knowledgePointId": "kp-1",
    "narration": "老师口吻的口语讲解",
    "onScreenText": "短标题",
    "visual": {
      "formula": "核心表达式",
      "points": ["要点 1", "要点 2"],
      "steps": [{"title":"步骤","detail":"解释"}],
      "compare": {"left":{"title":"A","items":[]},"right":{"title":"B","items":[]}},
      "callouts": [{"x":44,"y":48,"label":"空心点","text":"图上说明"}],
      "animation": "zoom-pan"
    }
  }]
}
```

后端对不可信模型输出做严格归一化：未知 pattern 回退、坐标 `x/y` 限定在图像内、要点与步骤限长、知识引用补全、自由色值校验、所有文字 HTML 转义。生成的视频脚本不使用 `Date.now()`、`Math.random()`、定时器或 `.play()`，动画完全由暂停的 GSAP 时间轴决定。

**过长分镜的自动聚焦：** 提示词要求单节微课理想 5–9 镜、硬上限 12 镜。若模型仍返回超过 12 个镜头，后端不会直接报错或粗暴截掉结尾，而是保留开场导入与结尾总结、保证每个知识点至少有一个代表镜头、优先保留不同讲解图形，再按知识点把重复/次要镜头的旁白与要点并入保留镜头，自动压缩到约 10 个教学节拍。项目记录 `lastGeneration.compaction`（原始数量、最终数量、合并数量），界面显示“已自动聚焦 N → M 镜”，让老师知道发生过合并，而不是内容被静默丢弃。

## 启动、配置与开发

```powershell
cd D:\hackathon\weike
npm start                 # http://127.0.0.1:4317
# 测试
node --test --test-isolation=none tests/director.test.js tests/composition.test.js
```

当前服务由后台 Node 进程运行。依赖：

- Node.js 26.15.1（要求 ≥22.19）
- `D:\Anaconda3\python.exe` + 项目 `vendor/python/dashscope==2.1.8`（TTS）
- DSH bundled Python（`extract_courseware.py` 所需 `python-pptx 1.0.2`、`python-docx 1.2.0`、`pypdf 6.21.4`、`Pillow 12.3.0`；自动定位，也可用 `COURSEWARE_PYTHON` 指定）
- HyperFrames CLI `0.10.74` 与 `~/.agents/skills/hyperframes` 完整技能
- FFmpeg/FFprobe 9.1（`C:\Program Files\FFmpeg\bin`）
- TTS：`.env.local` 中已有 `DASHSCOPE_API_KEY`、`DASHSCOPE_WS_URL`、`DASHSCOPE_TTS_MODEL=qwen-audio-3.1-tts-plus`、`DASHSCOPE_TTS_VOICE`；详见 [README_TTS.md](README_TTS.md)
- 教学规划模型：页面「模型与引擎设置」或 `.data/settings.json`；支持 `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_VISION`、`LLM_MAX_TOKENS`（默认 16000）

测试结果：**12/12 通过**。覆盖 7 套风格各自生成不同视觉语法；8 种 pattern 全部输出对应动态 DOM 与 GSAP tween；`image_explain` 输出课件提取图片、真实坐标 pin、缩放/平移与脉冲；旁白时长会扩展镜头窗口；模型输出 HTML/脚本被转义；Mock OpenAI 请求携带 HyperFrames Skill 与完整教学提示；真实 LLM 改稿在提高输出预算后成功返回第 2 版；超过 12 镜的 16 镜输出自动聚焦压缩为 10 镜并保留全部知识点；TTS 瞬时握手超时自动重试，鉴权错误不重试；已验证成功后配音缓存可复用，且升级前已生成的旧配音可经 FFprobe 校验后接管、只补配缺失镜头。

## 数据、隐私与兼容性

- 服务只监听 `127.0.0.1`，未新增云端上传或外部托管。
- TTS Key 与规划模型 Key 不会出现在健康检查、设置、项目、导出分镜接口中；验证脚本已逐接口确认。
- 原有项目 `prj_18943bdc311d`《微课堂1.2》和 `prj_5948ea06bb26`《冬日茶叙》保持原样，没有迁移、重写或覆盖；新能力落在独立的新项目《函数的极限》中。
- `.data/`、`.env.local`、`vendor/` 已被 `.gitignore` 忽略；`output/` 保存成片。
- 仓库提交时 `output/`（约 60 MB 的本地生成视频）也被忽略，样例课件与源码全部纳入版本控制；本地生成的成片仍可在工作区 `output/` 中查看。
- 渲染时设置 `HYPERFRAMES_NO_TELEMETRY=1`。

## 当前边界

- 扫描版 PDF / 纯图片 PDF 暂无 OCR，只能读到占位提示；旧版二进制 `.ppt` / `.doc` 需先另存为 `.pptx` / `.docx`。PDF 内嵌插图目前不提取，主要提取逐页文字；PPTX/DOCX 内嵌位图插图会自动提取。
- 真实生成质量依赖已配置的规划模型；离线教学演示导演是规则回退方案，不能替代真正多模态模型的语义理解。
- 视频素材可作为带动态构图的讲解素材，但生成器重点验证的是课件文本与静态示意图；未实现逐字词级卡拉 OK 字幕、自动出题评分、学生答题记录。
- 备课模型输出可能较长；已把默认 completion budget 提到 16000，并且截断后自动要求压缩重试。极端大型课件建议在简报中限定“选取最核心的 3–4 个知识点、约 60 秒”。
- 目前界面是中文、本地单用户；7 套风格和版式针对横屏 1920×1080 做过实际成片验证，竖屏/方形有响应式 CSS 并有单元测试，但尚未逐一实际渲染 7×各画幅的组合。
