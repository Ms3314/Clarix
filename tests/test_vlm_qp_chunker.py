import json
from unittest.mock import patch

import pytest

from backend.rag_pipeline.indexing import vlm_qp_chunker as v


def q(n, text, section=None, marks=None):
    return {"number": n, "section": section, "marks": marks, "text": text}


HEADER = {"subject": "Compiler Design", "year": 2024, "exam_type": "Main & Backlog", "max_marks": 70}


def reply(*papers):
    return json.dumps({"papers": list(papers)})


def run(replies, **kw):
    it = iter(replies)
    return v.vlm_chunk_question_paper("x.pdf", extra_metadata={"resource_id": "r1"}, read_page=lambda img: next(it),
                                      renderer=lambda path: [b"img"] * len(replies), **kw)


@pytest.fixture(autouse=True)
def key(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    monkeypatch.setattr(v, "PYQ_VLM_ENABLED", True)


def test_one_chunk_per_question_with_the_regex_chunkers_metadata_keys():
    docs = run([reply({**HEADER, "questions": [q(1, "Define LEX.", "A", 2), q(11, "Explain SLR.", "B", 10)]})])
    assert [d.page_content for d in docs] == ["Define LEX.", "Explain SLR."]
    m = docs[1].metadata
    assert m == {"subject": "Compiler Design", "year": 2024, "exam_type": "main_and_backlog", "chunk_type": "question",
                 "question_number": 11, "marks": 10, "answer_type": "long", "section": "B", "resource_id": "r1"}
    assert docs[0].metadata["answer_type"] == "short"


def test_a_continuation_page_inherits_the_header_and_marks():
    page1 = reply({**HEADER, "questions": [q(1, "A?", None, 14), q(2, "B?", None, 14)]})
    page2 = reply({"subject": None, "year": None, "exam_type": None, "questions": [q(3, "C?"), q(4, "D?")]})
    docs = run([page1, page2])
    assert len(docs) == 4
    assert {d.metadata["year"] for d in docs} == {2024}
    assert docs[3].metadata["marks"] == 14 and docs[3].metadata["subject"] == "Compiler Design"


def test_a_question_split_over_two_pages_is_joined():
    page1 = reply({**HEADER, "questions": [q(1, "a) First part.", None, 14)]})
    page2 = reply({"questions": [q(1, "b) Second part."), q(2, "Next.")]})
    docs = run([page1, page2])
    assert [d.page_content for d in docs] == ["a) First part. b) Second part.", "Next."]


def test_a_new_header_starts_a_new_paper_with_its_own_year():
    page1 = reply({**HEADER, "questions": [q(1, "A?", None, 14)]})
    page2 = reply({"subject": "Compiler Design", "year": 2025, "exam_type": "Backlog", "questions": [q(1, "B?", None, 14)]})
    docs = run([page1, page2])
    assert [d.metadata["year"] for d in docs] == [2024, 2025]


def test_exam_type_is_normalised():
    assert v.normalize_exam_type("Regular & Backlog") == "regular_and_backlog"
    assert v.normalize_exam_type("main_and_backlog") == "main_and_backlog"
    assert v.normalize_exam_type(None) is None


def test_a_bad_page_makes_the_whole_file_fall_back():
    page1 = reply({**HEADER, "questions": [q(1, "A?", None, 14)]})
    assert run([page1, "not json at all"]) is None


def test_a_failing_call_or_no_questions_falls_back():
    def boom(img):
        raise RuntimeError("provider down")
    assert v.vlm_chunk_question_paper("x.pdf", read_page=boom, renderer=lambda p: [b"i"]) is None
    assert run([reply()]) is None


def test_off_switch_and_missing_key_skip_the_model(monkeypatch):
    called = []
    kw = dict(read_page=lambda i: called.append(1) or reply(), renderer=lambda p: [b"i"])
    monkeypatch.setattr(v, "PYQ_VLM_ENABLED", False)
    assert v.vlm_chunk_question_paper("x.pdf", **kw) is None
    monkeypatch.setattr(v, "PYQ_VLM_ENABLED", True)
    monkeypatch.delenv("OPENROUTER_API_KEY")
    assert v.vlm_chunk_question_paper("x.pdf", **kw) is None
    assert called == []


def test_index_resource_uses_the_vision_chunks_and_skips_ocr(monkeypatch):
    from backend import rag_service as rs
    from backend.rag_pipeline.indexing.vlm_qp_chunker import Document
    docs = [Document(page_content="Q", metadata={"chunk_type": "question"})]
    added = []

    class Store:
        _collection = type("C", (), {"name": "c"})()
        def add_documents(self, d): added.extend(d)

    with patch("backend.rag_pipeline.indexing.vlm_qp_chunker.vlm_chunk_question_paper", return_value=docs), \
         patch("backend.rag_pipeline.indexing.extractors.extract_text", side_effect=AssertionError("OCR must not run")), \
         patch.object(rs, "get_vectorstore", return_value=Store()), \
         patch("backend.summaries.ensure_summary"):
        import uuid
        assert rs.index_resource("x.pdf", uuid.uuid4(), uuid.uuid4(), "pyq", "paper.pdf") is True
    assert added == docs
