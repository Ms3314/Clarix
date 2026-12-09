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


# ---- several files, merged results -----------------------------------------------------------------------------

def test_per_file_budget_gives_every_named_file_a_share():
    assert ss.per_file_budget(1, False) == 5 and ss.per_file_budget(1, True) == 12
    assert ss.per_file_budget(2, False) == 5 and ss.per_file_budget(3, False) == 3
    assert ss.per_file_budget(2, True) == 6 and ss.per_file_budget(3, True) == 4


def test_fuse_results_merges_lists_and_rewards_chunks_found_by_both():
    a, b, c, d = (chunk(t) for t in "abcd")
    out = ss.fuse_results([[a, b, c], [c, d, a]], limit=3)
    assert [x.page_content for x in out][:2] == ["a", "c"] and len({x.page_content for x in out}) == 3
    assert ss.fuse_results([], 5) == [] and ss.fuse_results([[a]], 5) == [a]


# ---- the Chroma glue -----------------------------------------------------------------------------------------

class FakeStore:
    """A collection with files r1 (n chunks) and r2 (n chunks); records the filters it was asked for."""

    def __init__(self, n=700, fail_dense=False):
        self.n, self.fail_dense, self.filters = n, fail_dense, []
        self._collection = MagicMock()
        self._collection.get.side_effect = self._get
        self.embed_calls = 0

    def _embed(self, texts):
        self.embed_calls += 1
        return [[0.0, 1.0]]

    def _get(self, where, include, limit, offset):
        rid = where["resource_id"]
        ids = range(offset, min(offset + limit, self.n))
        return {"documents": [f"{rid} chunk {i} words" for i in ids],
                "metadatas": [{"page": i // 5 + 1, "resource_id": rid} for i in ids]}

    def search_embedded(self, embedding, k, filter):
        self.filters.append(filter)
        if self.fail_dense:
            raise RuntimeError("embeddings down")
        rid = filter["resource_id"]
        return [chunk(f"{rid} chunk {i} words") for i in range(3)]


def test_scoped_query_filters_by_resource_pages_through_the_file_and_fuses():
    store = FakeStore(n=700)
    with patch.object(rs, "get_vectorstore", return_value=store):
        out = rs.scoped_query_resources("r1 chunk 650 words", "class-id", ["r1"])
    assert store.filters == [{"resource_id": "r1"}]
    assert store._collection.get.call_count == 3            # 300 + 300 + 100
    assert any(c.page_content == "r1 chunk 650 words" for c in out) and len(out) == 5


def test_scoped_query_over_two_files_embeds_once_and_represents_both():
    store = FakeStore(n=50)
    with patch.object(rs, "get_vectorstore", return_value=store):
        out = rs.scoped_query_resources("chunk 7 words", "class-id", ["r1", "r2"])
    assert store.embed_calls == 1 and store.filters == [{"resource_id": "r1"}, {"resource_id": "r2"}]
    owners = {c.page_content.split()[0] for c in out}
    assert owners == {"r1", "r2"} and len(out) == 2 * ss.per_file_budget(2, False)


def test_scoped_query_accepts_a_single_id_string():
    store = FakeStore(n=10)
    with patch.object(rs, "get_vectorstore", return_value=store):
        assert rs.scoped_query_resources("chunk 3 words", "class-id", "r1")


def test_scoped_query_survives_a_failed_dense_search():
    with patch.object(rs, "get_vectorstore", return_value=FakeStore(n=10, fail_dense=True)):
        out = rs.scoped_query_resources("r1 chunk 7 words", "class-id", ["r1"])
    assert out and out[0].page_content == "r1 chunk 7 words"


def test_scoped_query_returns_empty_when_the_collection_cannot_be_opened_or_no_ids():
    with patch.object(rs, "get_vectorstore", side_effect=RuntimeError("no chroma")):
        assert rs.scoped_query_resources("q", "class-id", ["r1"]) == []
    assert rs.scoped_query_resources("q", "class-id", []) == []


# ---- the tutor: scoped, fallback, skip, rewrite ----------------------------------------------------------------

def scoped_route(*ids):
    return qr.Route(qr.SCOPED, "model", "summarize unit 3", files=[{"id": i, "name": f"{i}.pdf", "p": 0.9} for i in ids])


def _stream_answer(route, scoped_result, normal_result, rewrite=None, enabled=False):
    """Run stream_rag_response with everything external stubbed; returns the mocks and the events."""
    from backend import query_rewriter as rw
    fake_chunk = SimpleNamespace(choices=[SimpleNamespace(finish_reason=None, delta=SimpleNamespace(content="Answer."))])
    client = MagicMock()
    client.chat.completions.create.return_value = iter([fake_chunk])
    with patch("backend.query_router.route_query", return_value=route), \
         patch.object(rw, "REWRITE_ENABLED", enabled), \
         patch.object(rw, "rewrite_query", return_value=(rewrite, 5)) as rewriter, \
         patch.object(rs, "scoped_query_resources", return_value=scoped_result) as scoped, \
         patch.object(rs, "query_resources", return_value=normal_result) as normal, \
         patch.object(rs, "_resolve_syllabus", return_value="syllabus"), \
         patch("openai.OpenAI", return_value=client), patch.dict("os.environ", {"OPENROUTER_API_KEY": "k"}):
        events = list(rs.stream_rag_response("summarize unit 3", "class-id", [{"role": "user", "content": "hi"}]))
    return scoped, normal, client, events, rewriter


def test_scoped_route_searches_only_the_chosen_files_and_cites_them():
    scoped, normal, _, events, _ = _stream_answer(scoped_route("r1", "r2"), [chunk("text", 2)], [chunk("other")])
    assert scoped.call_args.args[2] == ["r1", "r2"] and scoped.call_args.kwargs["whole_file"] is True
    assert not normal.called
    sources = dict(events)["sources"]
    assert sources[0]["name"] == "unit3.pdf" and sources[0]["page"] == 2


def test_scoped_search_finding_nothing_falls_back_to_all_notes():
    scoped, normal, _, events, _ = _stream_answer(scoped_route("r1"), [], [chunk("from elsewhere", 4)])
    assert scoped.called and normal.called
    assert dict(events)["sources"][0]["page"] == 4


def test_skip_route_searches_nothing_and_uses_the_no_notes_prompt():
    scoped, normal, client, events, rewriter = _stream_answer(qr.Route(qr.SKIP, "model", "thanks"), [], [])
    assert not scoped.called and not normal.called
    system = client.chat.completions.create.call_args.kwargs["messages"][0]["content"]
    assert "No notes were searched" in system


def test_rewrite_is_off_by_default_and_ignored_on_skip():
    *_, rewriter = _stream_answer(qr.Route(qr.SEARCH, "model", "q"), [], [chunk("n")], rewrite="better q", enabled=False)
    assert not rewriter.called
    scoped, normal, _, _, rewriter = _stream_answer(qr.Route(qr.SKIP, "model", "q"), [], [], rewrite="better q", enabled=True)
    assert not normal.called   # the skip route never searches, even with a rewrite ready


def test_rewrite_searches_with_both_queries_and_merges():
    def by_query(q, classroom_id, *a, **k):
        q = q.split(chr(10))[0]
        return [chunk(f"{q} top", 1), chunk(f"{q} second", 1), chunk(f"{q} third", 1), chunk("shared", 2)]
    route = qr.Route(qr.SEARCH, "model", "what about it")
    with patch.object(rs, "query_resources", side_effect=by_query) as normal:
        out = rs.retrieve_for_route(route, "class-id", "what about it", None, rewritten="insertion in a B-tree")
    assert normal.call_count == 2
    texts = [c.page_content for c in out]
    assert len(texts) == 4 and texts[0] == "shared"      # found by both searches, so first; the context stays the same size
    assert "what about it top" in texts and "insertion in a B-tree top" in texts
    # an identical rewrite is not searched twice
    with patch.object(rs, "query_resources", side_effect=by_query) as normal:
        rs.retrieve_for_route(route, "class-id", "what about it", None, rewritten="What about it")
    assert normal.call_count == 1


def test_a_failed_rewrite_means_the_original_query_alone():
    route = qr.Route(qr.SEARCH, "model", "what about it")
    with patch.object(rs, "query_resources", return_value=[chunk("a")]) as normal:
        out = rs.retrieve_for_route(route, "class-id", "what about it", None, rewritten=None)
    assert normal.call_count == 1 and [c.page_content for c in out] == ["a"]
