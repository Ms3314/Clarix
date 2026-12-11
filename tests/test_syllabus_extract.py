import json

import pytest

from backend import syllabus_extract as se


def test_clean_lines_drops_bullets_blanks_and_duplicates():
    out = se.clean_lines(["- Unit 1: Sorting", "  ", "Unit 1: sorting", "• Unit 2:  Graphs  "])
    assert out == "Unit 1: Sorting\nUnit 2: Graphs"


def test_parse_lines_reads_json_and_fenced_json():
    assert se.parse_lines(json.dumps({"lines": ["A", "B"]})) == "A\nB"
    assert se.parse_lines('```json\n{"lines": ["A"]}\n```') == "A"
    assert se.parse_lines('{"lines": []}') == ""


def test_parse_lines_rejects_garbage_with_a_message_for_the_teacher():
    with pytest.raises(se.SyllabusError):
        se.parse_lines("sorry, I can't")


def test_an_image_goes_to_the_vision_reader():
    seen = []
    text = se.extract_syllabus(b"\xff\xd8jpeg", "image/jpeg", read_images=lambda imgs: seen.append(len(imgs)) or '{"lines": ["Unit 1: A"]}')
    assert text == "Unit 1: A" and seen == [1]


def test_wrong_type_too_big_and_empty_results_are_refused():
    with pytest.raises(se.SyllabusError):
        se.extract_syllabus(b"hello", "text/plain", read_images=lambda i: "")
    with pytest.raises(se.SyllabusError):
        se.extract_syllabus(b"x" * (se.MAX_BYTES + 1), "image/png", read_images=lambda i: "")
    with pytest.raises(se.SyllabusError):
        se.extract_syllabus(b"png", "image/png", read_images=lambda i: '{"lines": []}')


def test_a_failing_vision_call_is_reported_not_raised_raw():
    def boom(imgs):
        raise RuntimeError("provider down")
    with pytest.raises(se.SyllabusError):
        se.extract_syllabus(b"png", "image/png", read_images=boom)


def _pdf(text):
    fitz = pytest.importorskip("fitz")
    doc = fitz.open()
    page = doc.new_page()
    if text:
        page.insert_textbox(fitz.Rect(40, 40, 550, 800), text, fontsize=11)
    data = doc.tobytes()
    doc.close()
    return data


def test_a_text_pdf_is_read_directly_without_the_model():
    body = "Unit 1: Introduction to algorithms and complexity analysis\n" * 6 + "Unit 2: Sorting and searching in detail\n" * 4
    text = se.extract_syllabus(_pdf(body), "application/pdf", read_images=lambda i: pytest.fail("model must not run"))
    assert "Unit 2: Sorting" in text


def test_a_scanned_pdf_goes_to_the_vision_reader():
    seen = []
    text = se.extract_syllabus(_pdf(""), "application/pdf", read_images=lambda imgs: seen.append(len(imgs)) or '{"lines": ["Unit 1: Scanned"]}')
    assert text == "Unit 1: Scanned" and seen == [1]
