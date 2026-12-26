#!/usr/bin/env python3
"""Generate speech with the DashScope Qwen TTS websocket model.

Configuration is read from the process environment, with local defaults in
``.env.local`` (ignored by Git). Secrets are never written to stdout/stderr.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENDOR = ROOT / "vendor" / "python"
if VENDOR.is_dir():
    sys.path.insert(0, str(VENDOR))

DEFAULT_URL = "wss://dashscope.aliyuncs.com/api-ws/v1/inference"
DEFAULT_MODEL = "qwen-audio-3.1-tts-plus"
DEFAULT_VOICE = "longanhuan_v3.1"

RANDOM_TEXTS = [
    "清晨的风吹过窗台，新的一天，正带着光亮向我们走来。",
    "把复杂的事情做简单，把简单的事情做到极致，时间会给出答案。",
    "科技创新不是冰冷的代码，而是让每一个普通人都能感受到的便利与温度。",
    "当你抬头看见星空，别忘了，每一颗星星都曾经穿越漫长的黑夜。",
    "今天的努力，是为了明天能够从容地说一句：我已经准备好了。",
    "一杯热茶，一本好书，一个安静的午后，就是生活赠予我们的小小幸福。",
]


def load_local_env(path: Path) -> None:
    """Load KEY=VALUE lines without overriding variables already set."""
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)


def redact(message: str, secret: str) -> str:
    if secret:
        message = message.replace(secret, "[REDACTED]")
    return " ".join(message.split())


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Synthesize speech with the configured DashScope Qwen TTS model."
    )
    parser.add_argument("--text", help="Text to speak. Omit to choose a random Chinese passage.")
    parser.add_argument("--output", type=Path, help="Output MP3 path (default: output/voice-<UTC timestamp>-<token>.mp3).")
    parser.add_argument("--model", default=None, help="Override the configured model.")
    parser.add_argument("--voice", default=None, help="Override the configured voice.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    load_local_env(ROOT / ".env.local")
    args = parse_args(argv)

    api_key = os.environ.get("DASHSCOPE_API_KEY", "").strip()
    ws_url = os.environ.get("DASHSCOPE_WS_URL", os.environ.get("DASHSCOPE_TTS_URL", DEFAULT_URL)).strip()
    model = (args.model or os.environ.get("DASHSCOPE_TTS_MODEL", DEFAULT_MODEL)).strip() or DEFAULT_MODEL
    voice = (args.voice or os.environ.get("DASHSCOPE_TTS_VOICE", DEFAULT_VOICE)).strip()

    if not api_key:
        print(
            "缺少 DASHSCOPE_API_KEY：请在 .env.local 或环境变量中配置。",
            file=sys.stderr,
        )
        return 2

    rng = random.SystemRandom()
    text = args.text.strip() if args.text is not None else rng.choice(RANDOM_TEXTS)
    if not text:
        print("待合成文本不能为空。", file=sys.stderr)
        return 2

    if args.output is None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        token = f"{rng.randrange(16**6):06x}"
        output = ROOT / "output" / f"voice-{stamp}-{token}.mp3"
    else:
        output = args.output if args.output.is_absolute() else ROOT / args.output
    output = output.resolve()

    try:
        import dashscope
        from dashscope.audio.tts_v2 import SpeechSynthesizer

        dashscope.api_key = api_key
        dashscope.base_websocket_api_url = ws_url
        synthesizer = SpeechSynthesizer(model=model, voice=voice)
        audio = synthesizer.call(text)
        if not isinstance(audio, (bytes, bytearray)) or len(audio) == 0:
            raise RuntimeError("服务未返回音频数据，请检查模型、音色和账号权限。")
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(bytes(audio))
    except Exception as exc:
        safe_message = redact(str(exc) or exc.__class__.__name__, api_key)
        print(f"语音合成失败：{safe_message}", file=sys.stderr)
        return 1

    result = {
        "ok": True,
        "provider": "dashscope",
        "api": "websocket-speech-synthesizer",
        "sdk_version": getattr(dashscope, "__version__", "unknown"),
        "model": model,
        "voice": voice,
        "text": text,
        "characters": len(text),
        "bytes": len(audio),
        "output": str(output),
    }
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
