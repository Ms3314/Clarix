from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from backend import query_router as qr
from backend import rag_service as rs
from backend import scoped_search as ss


def chunk(text, page=1):
    return SimpleNamespace(page_content=text, metadata={"page": page, "resource_id": "r1", "source": "unit3.pdf"})


# ---- keyword score, fusion, helpers --------------------------------------------------------------------------

def test_bm25_puts_the_exact_term_first_and_drops_non_matches():
    chunks = [chunk("transactions and locking"), chunk("boyce codd normal form BCNF decomposition"), chunk("indexes and b-trees")]
    assert ss.bm25_rank("what is BCNF", chunks) == [1]
    assert ss.bm25_rank("the and of", chunks) == []       # only stop words: no keyword signal
    assert ss.bm25_rank("anything", []) == []


def test_bm25_prefers_the_chunk_that_repeats_a_rare_term():
    chunks = [chunk("normal form normal form normal"), chunk("normal"), chunk("sorting and hashing")]
    assert ss.bm25_rank("normal form", chunks)[:2] == [0, 1]


def test_rrf_rewards_agreement_between_lists():
    assert set(ss.rrf([["a", "b", "c"], ["c", "b", "d"]])[:2]) == {"b", "c"}   # in both lists beats in one
    assert ss.rrf([]) == []
    assert ss.rrf([["x"], ["y"]]) == ["x", "y"]   # ties keep first-appearance order


def test_fuse_brings_a_keyword_hit_into_the_top_five_that_dense_missed():
    chunks = [chunk(f"filler passage {i} about joins") for i in range(20)] + [chunk("BCNF requires every determinant to be a key")]
    dense = chunks[:5]    # the vector search found only filler
    got = ss.fuse("BCNF determinant", dense, chunks)
    assert len(got) == ss.TOP_K == 5
    assert any("BCNF" in c.page_content for c in got) and len({c.page_content for c in got}) == 5


def test_fuse_without_file_chunks_uses_dense_alone():
    dense = [chunk(f"d{i} text") for i in range(8)]
    assert [c.page_content for c in ss.fuse("zzz", dense, [])] == [c.page_content for c in dense[:5]]


def test_fuse_with_nothing_returns_nothing():
    assert ss.fuse("q", [], []) == []
    assert ss.fuse("q", [], [], whole_file=True) == []


def test_whole_file_returns_twelve_spread_over_the_pages_in_page_order():
    chunks = [chunk(f"passage {i} on topic {i}", page=i // 2 + 1) for i in range(80)]   # 40 pages, 2 chunks each
    dense = chunks[60:70]    # relevance alone would cluster in the last pages
    got = ss.fuse("summarize this unit", dense, chunks, whole_file=True)
    pages = [c.metadata["page"] for c in got]
    assert len(got) == ss.WHOLE_FILE_K == 12
    assert pages == sorted(pages) and pages[0] <= 4 and pages[-1] >= 37
    assert len(set(pages)) >= 10


def test_whole_file_of_a_small_file_returns_it_all_in_page_order():
    chunks = [chunk("c", page=3), chunk("b", page=1), chunk("a", page=2)]
    assert [c.metadata["page"] for c in ss.fuse("summary", [], chunks, whole_file=True)] == [1, 2, 3]


@pytest.mark.parametrize("message,expected", [
    ("summarize unit 3", True), ("Give me an overview of the parsing notes", True), ("main points of the file", True),
    ("what are the key topics in unit 2", True), ("what does unit 4 cover", True), ("list the topics", True),
    ("what is BCNF in unit 3 notes", False), ("explain deadlock from unit 5", False), ("define a primary key", False),
])
def test_wants_whole_file(message, expected):
    assert ss.wants_whole_file(message) is expected


# ---- the Chroma glue -----------------------------------------------------------------------------------------

class FakeStore:
    def __init__(self, n=700, fail_dense=False):
        self.n, self.fail_dense, self.filter_seen = n, fail_dense, None
        self._collection = MagicMock()
        self._collection.get.side_effect = self._get

    def _get(self, where, include, limit, offset):
        assert where == {"resource_id": "r1"}
        ids = range(offset, min(offset + limit, self.n))
        return {"documents": [f"chunk {i} words" for i in ids], "metadatas": [{"page": i // 5 + 1, "resource_id": "r1"} for i in ids]}

    def similarity_search(self, query, k, filter):
        self.filter_seen = filter
        if self.fail_dense:
            raise RuntimeError("embeddings down")
        return [chunk(f"chunk {i} words") for i in range(3)]


def test_scoped_query_filters_by_resource_pages_through_the_file_and_fuses():
    store = FakeStore(n=700)
    with patch.object(rs, "get_vectorstore", return_value=store):
        out = rs.scoped_query_resources("chunk 650 words", "class-id", "r1")
    assert store.filter_seen == {"resource_id": "r1"}
    assert store._collection.get.call_count == 3            # 300 + 300 + 100
    assert any(c.page_content == "chunk 650 words" for c in out) and len(out) == 5


def test_scoped_query_survives_a_failed_dense_search():
    with patch.object(rs, "get_vectorstore", return_value=FakeStore(n=10, fail_dense=True)):
        out = rs.scoped_query_resources("chunk 7 words", "class-id", "r1")
    assert out and out[0].page_content == "chunk 7 words"


def test_scoped_query_returns_empty_when_the_collection_cannot_be_opened():
    with patch.object(rs, "get_vectorstore", side_effect=RuntimeError("no chroma")):
        assert rs.scoped_query_resources("q", "class-id", "r1") == []


# ---- the tutor: scoped, fallback, skip -----------------------------------------------------------------------

def _stream_answer(route, scoped_result, normal_result):
    """Run stream_rag_response with everything external stubbed; returns the mocks and the sources event."""
    fake_chunk = SimpleNamespace(choices=[SimpleNamespace(finish_reason=None, delta=SimpleNamespace(content="Answer."))])
    client = MagicMock()
    client.chat.completions.create.return_value = iter([fake_chunk])
    with patch("backend.query_router.route_query", return_value=route), \
         patch.object(rs, "scoped_query_resources", return_value=scoped_result) as scoped, \
         patch.object(rs, "query_resources", return_value=normal_result) as normal, \
         patch.object(rs, "_resolve_syllabus", return_value="syllabus"), \
         patch("openai.OpenAI", return_value=client), patch.dict("os.environ", {"OPENROUTER_API_KEY": "k"}):
        events = list(rs.stream_rag_response("summarize unit 3", "class-id", [{"role": "user", "content": "hi"}]))
    return scoped, normal, client, events


def test_scoped_route_searches_only_that_file_and_cites_it():
    doc = chunk("text", 2)
    route = qr.Route(qr.SCOPED, "model", "summarize unit 3", resource_id="r1", resource_name="unit3.pdf")
    scoped, normal, _, events = _stream_answer(route, [doc], [chunk("other")])
    assert scoped.call_args.args[2] == "r1" and scoped.call_args.kwargs["whole_file"] is True
    assert not normal.called
    sources = dict((k, v) for k, v in events)["sources"]
    assert sources[0]["name"] == "unit3.pdf" and sources[0]["page"] == 2


def test_scoped_search_finding_nothing_falls_back_to_all_notes():
    route = qr.Route(qr.SCOPED, "model", "summarize unit 3", resource_id="r1", resource_name="unit3.pdf")
    scoped, normal, _, events = _stream_answer(route, [], [chunk("from elsewhere", 4)])
    assert scoped.called and normal.called
    assert dict(events)["sources"][0]["page"] == 4


def test_skip_route_searches_nothing_and_uses_the_no_notes_prompt():
    route = qr.Route(qr.SKIP, "model", "thanks")
    scoped, normal, client, events = _stream_answer(route, [], [])
    assert not scoped.called and not normal.called
    system = client.chat.completions.create.call_args.kwargs["messages"][0]["content"]
    assert system.startswith("You are a teaching assistant") and "No notes were searched" in system
