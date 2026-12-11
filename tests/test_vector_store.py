import json
import uuid
from types import SimpleNamespace

import pytest

from backend import rag_service as rs

CLASS_ID = uuid.UUID("11111111-1111-1111-1111-111111111111")


class Recorder(rs._CollectionStore):
    """The real store with the database and the embedding call replaced, so the SQL it builds can be read."""

    def __init__(self, rows=None):
        super().__init__(CLASS_ID)
        self.calls, self.rows = [], rows or []

    def _run(self, sql, params, many=False):
        self.calls.append((sql, params))
        return self.rows if sql.lstrip().upper().startswith("SELECT") else None

    @staticmethod
    def _embed(texts):
        return [[0.5, -0.25, 0.125] for _ in texts]


def doc(text, **meta):
    return SimpleNamespace(page_content=text, metadata={"resource_id": "22222222-2222-2222-2222-222222222222", **meta})


def test_every_search_is_limited_to_the_classroom():
    store = Recorder()
    store.search_embedded([1.0, 0.0], 5)
    sql, params = store.calls[0]
    assert "classroom_id = CAST(:classroom_id AS uuid)" in sql and params["classroom_id"] == str(CLASS_ID)
    assert "ORDER BY embedding <=> CAST(:q AS halfvec) LIMIT :k" in sql and params["q"] == "[1,0]" and params["k"] == 5


def test_filters_become_column_conditions():
    where, params = Recorder()._where({"chunk_type": "question", "answer_type": "short", "year": 2024})
    assert "chunk_type = :f0" in where and "answer_type = :f1" in where and "year = :f2" in where
    assert (params["f0"], params["f1"], params["f2"]) == ("question", "short", 2024)


def test_not_equal_filter_keeps_rows_with_no_value():
    where, params = Recorder()._where({"chunk_type": {"$ne": "question"}})
    assert "chunk_type IS DISTINCT FROM :f0" in where and params["f0"] == "question"


def test_resource_filter_casts_to_uuid_and_unknown_fields_are_refused():
    where, _ = Recorder()._where({"resource_id": "abc"})
    assert "resource_id = CAST(:f0 AS uuid)" in where
    with pytest.raises(ValueError):
        Recorder()._where({"page": 3})
    with pytest.raises(ValueError):
        Recorder()._where({"year": {"$gt": 2000}})


def test_rows_come_back_as_documents_with_their_metadata():
    store = Recorder(rows=[("some text", {"page": 3, "source": "unit1.pdf"})])
    out = store.search_embedded([1.0], 3)
    assert out[0].page_content == "some text" and out[0].metadata == {"page": 3, "source": "unit1.pdf"}


def test_add_documents_stores_metadata_filter_columns_and_the_vector():
    store = Recorder()
    store.add_documents([doc("Q1 text", chunk_type="question", year=2024, answer_type="long", page=None, marks=10)])
    sql, rows = store.calls[0]
    assert sql.startswith("INSERT INTO chunk_embeddings") and len(rows) == 1
    row = rows[0]
    assert (row["chunk_type"], row["year"], row["answer_type"]) == ("question", 2024, "long")
    assert row["embedding"] == "[0.5,-0.25,0.125]" and row["classroom_id"] == str(CLASS_ID)
    meta = json.loads(row["meta"])
    assert meta["marks"] == 10 and "page" not in meta       # None values are not stored, as before


def test_a_chunk_without_a_resource_id_is_refused():
    with pytest.raises(ValueError):
        Recorder().add_documents([SimpleNamespace(page_content="x", metadata={})])


def test_rows_are_inserted_in_batches():
    store = Recorder()
    store.add_documents([doc(f"t{i}") for i in range(rs.INSERT_BATCH * 2 + 1)])
    assert [len(c[1]) for c in store.calls] == [rs.INSERT_BATCH, rs.INSERT_BATCH, 1]


def test_file_chunks_read_in_index_order_and_delete_is_per_file():
    store = Recorder()
    store.file_chunks("abc", 3000)
    assert "ORDER BY seq LIMIT :n" in store.calls[0][0] and store.calls[0][1]["n"] == 3000
    store.delete_resource("abc")
    assert store.calls[1][0].startswith("DELETE FROM chunk_embeddings")
