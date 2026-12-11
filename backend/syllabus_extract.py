"""Turn an uploaded syllabus file into editable text for the classroom form.

Teachers often have the syllabus as a PDF or a photo, not as text. A text PDF is read directly; a scanned PDF or a photo
is read by the same vision model that reads past papers (rag_pipeline/indexing/vlm_qp_chunker.py). The result fills the
Syllabus box, one chapter or topic per line, and the teacher can edit it before saving; nothing is stored here.
"""
import json
import os
import re

MAX_BYTES = int(os.getenv("MAX_SYLLABUS_MB", "10")) * 1024 * 1024
MAX_PAGES = 8                  # a syllabus is a few pages; more is probably the wrong file
MAX_CHARS = 8000               # what the tutor prompt can reasonably carry
MIN_TEXT_CHARS = 200           # fewer characters than this from a PDF means it is a scan
IMAGE_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}

PROMPT = """These images are the pages of a course syllabus. List what the course covers, one chapter or topic per line, in the order given.
Keep unit or chapter numbers and titles as printed (for example "Unit 3: Normalization and functional dependencies"); you may add the sub-topics after a colon.
Leave out the university name, exam rules, marks schemes, books and references. Do not invent anything that is not on the pages.
Return JSON only: {"lines": ["...", "..."]}. If the pages contain no syllabus, return {"lines": []}."""


class SyllabusError(Exception):
    """A problem the teacher can act on; the message is shown to them."""


def clean_lines(lines) -> str:
    seen, out = set(), []
    for line in lines:
        line = re.sub(r"\s+", " ", str(line)).strip(" \t-•*·")
        if line and line.lower() not in seen:
            seen.add(line.lower())
            out.append(line)
    return "\n".join(out)[:MAX_CHARS].strip()


def parse_lines(reply: str) -> str:
    reply = re.sub(r"<think>.*?</think>", "", reply or "", flags=re.DOTALL).strip()
    reply = re.sub(r"^```(?:json)?|```$", "", reply, flags=re.MULTILINE).strip()
    try:
        lines = json.loads(reply).get("lines", [])
    except Exception as e:
        raise SyllabusError("Could not read that file. Try a clearer scan or paste the text.") from e
    return clean_lines(lines if isinstance(lines, list) else [])


def pdf_text_or_images(data: bytes) -> tuple[str, list[bytes]]:
    """(text, []) for a text PDF, ("", page images) for a scan."""
    import fitz
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as e:
        raise SyllabusError("That PDF could not be opened.") from e
    with doc:
        pages = list(doc)[:MAX_PAGES]
        text = "\n".join(p.get_text() for p in pages).strip()
        if len(text) >= MIN_TEXT_CHARS:
            return text, []
        return "", [p.get_pixmap(dpi=130).tobytes("jpeg") for p in pages]


def extract_syllabus(data: bytes, content_type: str, read_images=None) -> str:
    """Editable syllabus text from a PDF or image. Raises SyllabusError with a message for the teacher."""
    if len(data) > MAX_BYTES:
        raise SyllabusError(f"File must be under {MAX_BYTES // (1024 * 1024)} MB.")
    if data.startswith(b"%PDF-"):
        text, images = pdf_text_or_images(data)
        if text:
            return text[:MAX_CHARS]
    elif (content_type or "").lower() in IMAGE_TYPES:
        images = [data]
    else:
        raise SyllabusError("Upload a PDF or an image (PNG or JPG).")
    if not os.getenv("OPENROUTER_API_KEY") and read_images is None:
        raise SyllabusError("Reading scanned syllabi is not set up on this server. Paste the text instead.")
    if read_images is None:
        from backend.rag_pipeline.indexing.vlm_qp_chunker import call_vision
        read_images = lambda imgs: call_vision(PROMPT, imgs, 3000)
    try:
        text = parse_lines(read_images(images))
    except SyllabusError:
        raise
    except Exception as e:
        print(f"[Syllabus] vision read failed: {type(e).__name__}: {e}")
        raise SyllabusError("Could not read that file right now. Try again or paste the text.") from e
    if not text:
        raise SyllabusError("No syllabus found in that file.")
    return text
