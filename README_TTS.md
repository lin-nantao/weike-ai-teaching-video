# Qwen TTS 接入（DashScope WebSocket 流式）

`tts_dashscope.py` 通过 DashScope WebSocket SDK 调用 `qwen-audio-3.1-tts-plus`，默认音色 `longanhuan_v3.1`，默认连接北京地域的公共推理端点 `wss://dashscope.aliyuncs.com/api-ws/v1/inference`（可在 `.env.local` 中覆盖）。

## 配置

密钥与端点保存在 `.env.local`（不纳入 Git），可用变量：

| 变量 | 说明 |
| --- | --- |
| `DASHSCOPE_API_KEY` | DashScope API Key |
| `DASHSCOPE_WS_URL` | WebSocket 推理地址 |
| `DASHSCOPE_TTS_MODEL` | 模型名，当前 `qwen-audio-3.1-tts-plus` |
| `DASHSCOPE_TTS_VOICE` | 音色 ID，当前 `longanhuan_v3.1` |

## 使用

```powershell
# 随机选择一段中文文本并配音
& 'D:\Anaconda3\python.exe' .\tts_dashscope.py

# 指定文本和输出位置
& 'D:\Anaconda3\python.exe' .\tts_dashscope.py --text "要朗读的内容" --output output/voice.mp3
```

依赖位于 `vendor/python`（`dashscope==2.1.8`），项目内重试与配音缓存逻辑见 `src/tts.js`。
