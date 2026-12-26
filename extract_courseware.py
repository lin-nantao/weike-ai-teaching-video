#!/usr/bin/env python3
"""Extract structured teaching content and embedded illustrations from courseware.

Designed for the DSH bundled Python (python-pptx, python-docx, pypdf, Pillow).
Output is UTF-8 JSON on stdout. No network or credential access is performed.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


def clean(text) -> str:
    value = str(text or "").replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    value = re.sub(r"[ \t]+", " ", value)
    value = re.sub(r"\n{3,}", "\n\n", value)
    return value.strip()


def save_image(blob: bytes, ext: str, original_name: str, image_dir: Path, page: int | None, index: int, seen: set, images: list) -> None:
    try:
        from PIL import Image

        digest = hashlib.sha1(blob).hexdigest()
        if digest in seen or len(blob) < 3500:
            return
        with Image.open(io.BytesIO(blob)) as im:
            width, height = im.size
            if width < 100 or height < 80 or width * height < 24000:
                return
            seen.add(digest)
            image_dir.mkdir(parents=True, exist_ok=True)
            page_tag = f"slide-{page:02d}" if page else "inline"
            stem = re.sub(r"[^a-zA-Z0-9._-]+", "-", original_name or "illustration")
            stem = re.sub(r"-+", "-", stem).strip("-")[:48] or "illustration"
            out_ext = ".png"
            out_path = image_dir / f"{page_tag}-{index:02d}-{stem[:32]}{out_ext}"
            if (ext or "").lower() in {"jpg", "jpeg", "png", "webp", "gif"} and ext.lower() != "gif":
                out_ext = "." + ext.lower()
                out_path = out_path.with_suffix(out_ext)
                out_path.write_bytes(blob)
            elif getattr(im, "is_animated", False):
                im.seek(0)
                im.convert("RGBA").save(out_path, format="PNG")
            else:
                if im.mode in {"RGBA", "LA", "P"}:
                    im.convert("RGBA").save(out_path, format="PNG")
                else:
                    im.convert("RGB").save(out_path, format="PNG")
            images.append({
                "path": str(out_path),
                "ext": out_path.suffix.lstrip("."),
                "width": width,
                "height": height,
                "bytes": out_path.stat().st_size,
                "page": page,
                "name": original_name or f"第 {page or '?'} 页插图 {index}",
                "mime": "image/jpeg" if out_ext in {".jpg", ".jpeg"} else "image/png" if out_ext == ".png" else f"image/{out_ext.lstrip('.')}",
            })
    except Exception:
        return


def extract_pptx(path: Path, asset_dir: Path) -> dict:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    prs = Presentation(str(path))
    sections, images, seen = [], [], set()
    for slide_no, slide in enumerate(prs.slides, start=1):
        texts, notes = [], []
        for shape in slide.shapes:
            try:
                if getattr(shape, "has_text_frame", False) and shape.text_frame:
                    value = clean(shape.text_frame.text)
                    if value:
                        texts.append(value)
                if getattr(shape, "has_table", False) and shape.has_table:
                    rows = []
                    for row in shape.table.rows:
                        cells = [clean(cell.text) for cell in row.cells]
                        if any(cells):
                            rows.append(" | ".join(cells))
                    if rows:
                        texts.append("[表格]\n" + "\n".join(rows))
                if getattr(shape, "shape_type", None) == MSO_SHAPE_TYPE.PICTURE or hasattr(shape, "image"):
                    try:
                        img = shape.image
                        save_image(img.blob, img.ext, getattr(shape, "name", "illustration"), asset_dir, slide_no, len(images) + 1, seen, images)
                    except Exception:
                        pass
            except Exception:
                continue
        try:
            if slide.has_notes_slide:
                note = clean(slide.notes_slide.notes_text_frame.text)
                if note:
                    notes.append(note)
        except Exception:
            pass
        joined = "\n".join(dict.fromkeys(texts))
        title = ""
        try:
            if slide.shapes.title is not None:
                title = clean(slide.shapes.title.text)
        except Exception:
            title = ""
        if not title:
            first = next((line.strip() for line in joined.splitlines() if line.strip()), "")
            title = first[:48] or f"第 {slide_no} 页"
        sections.append({"index": slide_no, "title": title, "text": joined, "notes": "\n".join(notes)})
    return {
        "type": "pptx",
        "title": clean(prs.core_properties.title) or path.stem,
        "pageCount": len(sections),
        "sections": sections,
        "images": images,
    }


def extract_pdf(path: Path, asset_dir: Path) -> dict:
    from pypdf import PdfReader

    reader = PdfReader(str(path))
    sections = []
    for page_no, page in enumerate(reader.pages, start=1):
        try:
            text = clean(page.extract_text() or "")
        except Exception:
            text = ""
        if not text:
            text = "（本页没有可提取的文字，可能是扫描图片或纯图形内容。）"
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        title = lines[0][:52] if lines else f"第 {page_no} 页"
        sections.append({"index": page_no, "title": title, "text": text, "notes": ""})
    metadata_title = ""
    try:
        metadata_title = clean(reader.metadata.title) if reader.metadata else ""
    except Exception:
        pass
    return {"type": "pdf", "title": metadata_title or path.stem, "pageCount": len(sections), "sections": sections, "images": []}


def extract_docx(path: Path, asset_dir: Path) -> dict:
    from docx import Document

    doc = Document(str(path))
    sections, images, seen = [], [], set()
    current = {"index": 1, "title": "", "text": "", "notes": ""}
    chunks = []

    def flush():
        nonlocal current, chunks
        body = clean("\n".join(chunks))
        if current["title"] or body:
            current["title"] = current["title"] or (next((line.strip() for line in body.splitlines() if line.strip()), "正文")[:48])
            current["text"] = body
            current["index"] = len(sections) + 1
            sections.append(current)
        chunks = []

    for para in doc.paragraphs:
        value = clean(para.text)
        if not value:
            continue
        style = (getattr(getattr(para, "style", None), "name", "") or "").lower()
        if style.startswith("heading") or style.startswith("title") or style.startswith("标题"):
            if current["title"] or chunks:
                flush()
            current = {"index": len(sections) + 1, "title": value[:60], "text": "", "notes": ""}
        else:
            chunks.append(value)
    flush()
    for table in doc.tables:
        rows = []
        for row in table.rows:
            cells = [clean(cell.text) for cell in row.cells]
            if any(cells):
                rows.append(" | ".join(cells))
        if rows:
            if not sections:
                sections.append({"index": 1, "title": "表格", "text": "[表格]\n" + "\n".join(rows), "notes": ""})
            else:
                sections[-1]["text"] += "\n[表格]\n" + "\n".join(rows)
    # Extract raster illustrations from the document package.
    try:
        for rel in doc.part.rels.values():
            if "image" not in getattr(rel, "reltype", ""):
                continue
            try:
                part = rel.target_part
                ext = str(getattr(part, "partname", "")).rsplit(".", 1)[-1].lower()
                save_image(part.blob, ext, Path(str(getattr(part, "partname", "illustration"))).stem, asset_dir, None, len(images) + 1, seen, images)
            except Exception:
                continue
    except Exception:
        pass
    return {
        "type": "docx",
        "title": clean(doc.core_properties.title) or path.stem,
        "pageCount": len(sections),
        "sections": sections,
        "images": images,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--type", required=True, choices=["pptx", "pdf", "docx"])
    parser.add_argument("--assets-dir", required=True)
    args = parser.parse_args()
    path = Path(args.input)
    asset_dir = Path(args.assets_dir)
    try:
        if args.type == "pptx":
            result = extract_pptx(path, asset_dir)
        elif args.type == "pdf":
            result = extract_pdf(path, asset_dir)
        else:
            result = extract_docx(path, asset_dir)
        result["charCount"] = sum(len(section.get("text", "")) + len(section.get("notes", "")) for section in result["sections"])
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"error": f"{type(exc).__name__}: {exc}"}, ensure_ascii=False), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
