"""Vision-model chunker for past papers (PYQs): reads each page as an image and returns one chunk per question.

Why: OCR + regex (qp_chunker.py) breaks on scans: it garbles question numbers, takes the subject/year/exam type once per
PDF (so every later paper in a multi-paper PDF inherits the first paper's header) and misses marks printed per section.
A vision model reads the page the way a person does. Measured on 25 scanned pages (about 19 papers), see
context/rag-pipeline.md: DeepSeek V4.1 Flash 1017 found all 174 questions for about $0.0002 per paper.

One call per page. Pages are stitched afterwards:
- a page with no paper header continues the previous paper, so it inherits subject, year and exam type;
- if its first question has the same number as the previous page's last question, it is that question's rest and is joined;
- questions with no marks of their own take the marks of the question before them in the same paper.

Never raises: any failure returns None and the caller falls back to OCR + regex. Chunks have the same metadata keys as
qp_chunker.chunk_question_paper, so retrieval and the quiz hints need no change.
"""
import base64
import json
import os
import re
from typing import Callable, Optional

from langchain_core.documents import Document

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
PYQ_VLM_MODEL = os.getenv("PYQ_VLM_MODEL", "deepseek/deepseek-v4.1-flash-1017")
# Preferred provider. OpenRouter filters out providers that do not accept images and falls back to another one.
PYQ_VLM_PROVIDER = os.getenv("PYQ_VLM_PROVIDER", "ambient")
PYQ_VLM_ENABLED = os.getenv("PYQ_VLM", "on").lower() not in ("0", "off", "false", "no")
RENDER_DPI = 130
MAX_PAGES = 40
TIMEOUT = 120.0
MAX_TOKENS = 8000

PROMPT = """This is one page of a scanned PDF that holds one or more university question papers back to back.
Read the page image and return JSON only:
{"papers": [{"subject": str|null, "year": int|null, "exam_type": str|null, "max_marks": int|null,
  "questions": [{"number": int, "section": "A"|"B"|null, "marks": int|null, "text": str}]}]}
Rules:
- One entry in "papers" per paper that starts or continues on this page. A paper header ("FACULTY OF ENGINEERING ... Subject: ...") starts a new paper.
  Take subject, year and exam_type from that paper's own header. year = the year of the exam. exam_type = the wording of the header, e.g. "main", "backlog", "main and backlog", "regular and backlog".
  If the page has no header (it continues a paper from the page before), use null for subject, year, exam_type and max_marks.
- One entry in "questions" per numbered question. Keep its sub-parts (a), (b), (c) inside that question's text. Copy the text as printed; do not answer it and do not fix its wording. Describe a diagram in square brackets, e.g. [graph with 7 nodes].
- "marks" = marks for that question. Papers print marks per section, such as "(10 x 2 = 20 Marks)" or "(5 x 10 = 50 Marks)": each Part A question is 2, each Part B question is 10. A note such as "Each question carries 14 Marks" applies to every question. If a question prints its own marks, use those. If you cannot tell, null.
- Ignore watermarks, stamps, page numbers and handwriting in the margins.
- If the page has no questions, return {"papers": []}."""


def render_pages(file_path: str) -> list[bytes]:
    """JPEG bytes of each page (PyMuPDF; no poppler needed, so this also runs on Vercel)."""
    import fitz
    out = []
    with fitz.open(file_path) as doc:
        for i, page in enumerate(doc):
            if i >= MAX_PAGES:
                break
            out.append(page.get_pixmap(dpi=RENDER_DPI).tobytes("jpeg"))
    return out


def call_vision(prompt: str, images: list[bytes], max_tokens: int = MAX_TOKENS) -> str:
    """One OpenRouter call with one or more page images; returns the reply text. Raises on any HTTP error.

    Also used by syllabus_extract.py for scanned syllabus files."""
    import httpx
    content = [{"type": "text", "text": prompt}]
    for image in images:
        content.append({"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(image).decode()}})
    body = {
        "model": PYQ_VLM_MODEL, "temperature": 0, "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": content}],
        "response_format": {"type": "json_object"},
        "reasoning": {"enabled": False},
    }
    if PYQ_VLM_PROVIDER:
        body["provider"] = {"order": [PYQ_VLM_PROVIDER], "allow_fallbacks": True}
    r = httpx.post(OPENROUTER_URL, json=body, timeout=TIMEOUT,
                   headers={"Authorization": "Bearer " + os.environ["OPENROUTER_API_KEY"]})
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"] or ""


def call_vision_model(image: bytes) -> str:
    """The reply for one past-paper page."""
    return call_vision(PROMPT, [image])


def parse_reply(text: str) -> list[dict]:
    """The "papers" list of a reply. Raises ValueError when the reply is not JSON, so a bad page is never silently skipped."""
    text = re.sub(r"<think>.*?</think>", "", text or "", flags=re.DOTALL).strip()
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.MULTILINE).strip()
    try:
        papers = json.loads(text).get("papers", [])
    except Exception as e:
        raise ValueError("page reply is not valid JSON") from e
    if not isinstance(papers, list):
        raise ValueError('"papers" is not a list')
    return [p for p in papers if isinstance(p, dict) and isinstance(p.get("questions"), list)]


def normalize_exam_type(value) -> Optional[str]:
    """'Main & Backlog' -> 'main_and_backlog', matching the regex chunker's snake_case style."""
    if not value or not isinstance(value, str):
        return None
    s = re.sub(r"[^a-z0-9]+", "_", value.lower().replace("&", " and ")).strip("_")
    return s or None


def _int(value) -> Optional[int]:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _has_header(paper: dict) -> bool:
    return bool(paper.get("subject") or paper.get("year") or paper.get("exam_type"))


def stitch(pages: list[list[dict]]) -> list[dict]:
    """Per-page reply lists -> one list of papers, each {subject, year, exam_type, questions}, in reading order."""
    papers: list[dict] = []
    for page_papers in pages:
        for i, p in enumerate(page_papers):
            questions = [q for q in p["questions"] if isinstance(q, dict) and str(q.get("text") or "").strip()]
            continues = bool(papers) and i == 0 and not _has_header(p)
            if continues:
                current = papers[-1]
                if questions and current["questions"] and _int(questions[0].get("number")) == _int(current["questions"][-1].get("number")):
                    first = questions.pop(0)     # the rest of a question that began on the previous page
                    current["questions"][-1]["text"] += " " + str(first["text"]).strip()
                current["questions"].extend(questions)
            else:
                papers.append({"subject": p.get("subject"), "year": _int(p.get("year")),
                               "exam_type": normalize_exam_type(p.get("exam_type")), "questions": list(questions)})
    for paper in papers:      # a question with no marks takes the marks of the one before it in the same paper
        last = None
        for q in paper["questions"]:
            m = _int(q.get("marks"))
            if m is None:
                m = last
            q["marks"] = m
            last = m
    return papers


def _answer_type(marks: Optional[int], section: Optional[str]) -> str:
    if marks is not None:
        return "short" if marks <= 5 else "long"
    if section:
        return "short" if section.upper() == "A" else "long"
    return "unknown"


def to_documents(papers: list[dict], extra_metadata: Optional[dict] = None) -> list[Document]:
    """Same metadata keys as qp_chunker.chunk_question_paper."""
    docs = []
    for paper in papers:
        for n, q in enumerate(paper["questions"], 1):
            section = q.get("section") if isinstance(q.get("section"), str) else None
            section = section.upper() if section else None
            marks = q.get("marks")
            docs.append(Document(page_content=" ".join(str(q["text"]).split()), metadata={
                "subject": paper.get("subject"), "year": paper.get("year"), "exam_type": paper.get("exam_type"),
                "chunk_type": "question", "question_number": _int(q.get("number")) or n, "marks": marks,
                "answer_type": _answer_type(marks, section), "section": section, **(extra_metadata or {}),
            }))
    return docs


def vlm_chunk_question_paper(
    file_path: str,
    extra_metadata: Optional[dict] = None,
    read_page: Callable[[bytes], str] = call_vision_model,
    renderer: Callable[[str], list[bytes]] = render_pages,
) -> Optional[list[Document]]:
    """One Document per question, or None when this can't be used (disabled, no key, a page failed, no questions).

    A single failed page returns None rather than a paper with a hole in it: the regex chunker then takes the whole file.
    """
    if not PYQ_VLM_ENABLED or not os.getenv("OPENROUTER_API_KEY"):
        return None
    try:
        images = renderer(file_path)
        if not images:
            return None
        per_page = [parse_reply(read_page(img)) for img in images]
        docs = to_documents(stitch(per_page), extra_metadata)
        print(f"[QP VLM] {len(images)} pages -> {len(docs)} question chunks")
        return docs or None
    except Exception as e:
        print(f"[QP VLM] failed, falling back to OCR + regex: {type(e).__name__}: {e}")
        return None
