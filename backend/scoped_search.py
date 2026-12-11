"""Search inside ONE file: dense results (from the vector store, filtered to the file) fused with a keyword score over the same
file's chunks by reciprocal rank fusion. Pure functions, no network: rag_service.scoped_query_resources fetches the chunks.

A "chunk" here is anything with `.page_content` and `.metadata` (a langchain Document). Chunks are identified by their text.
"""
import math
import re

RRF_K = 60            # reciprocal rank fusion constant: score = sum 1 / (RRF_K + rank)
BM25_K1, BM25_B = 1.5, 0.75
TOP_K = 5             # chunks returned for an ordinary question about a file
WHOLE_FILE_K = 12     # chunks returned when the student wants the whole file (summary, main points)

_WORD = re.compile(r"[a-z0-9]+")
_STOP = frozenset("a an and are as at be by for from how in is it of on or that the this to was what when which who why with "
                  "about can does do explain tell me my please give i you we them they their its into than then there these those".split())
_WHOLE_FILE = re.compile(
    r"\b(summar(y|ies|ize|ise|izing|ising)|overview|outline|recap|revis(e|ion)|"
    r"(main|key|important|major) (points?|ideas?|topics?|concepts?|takeaways?)|takeaways?|"
    r"(all|every|each) (the )?(topics?|points?|concepts?|sections?|headings?)|"
    r"(list|name) (the )?(topics?|concepts?|headings?|sections?)|"
    r"(what|which) (does|do|is|are)\b.{0,50}\b(cover|contain|include|talk about|about)|"
    r"go (through|over)|walk me through|table of contents)\b", re.I)


def wants_whole_file(message: str) -> bool:
    """True when the message asks about the file as a whole ("summarize unit 3", "main points of ...") rather than one fact."""
    return bool(_WHOLE_FILE.search(message))


def tokens(text: str) -> list[str]:
    return [w for w in _WORD.findall(text.lower()) if w not in _STOP]


def bm25_rank(query: str, chunks: list) -> list[int]:
    """Indexes of `chunks` ordered best first by Okapi BM25 against the query; chunks with no matching word are left out."""
    q = set(tokens(query))
    docs = [tokens(c.page_content) for c in chunks]
    if not q or not docs:
        return []
    n = len(docs)
    avg = (sum(len(d) for d in docs) / n) or 1.0
    df = {t: sum(t in set(d) for d in docs) for t in q}
    scored = []
    for i, d in enumerate(docs):
        score = 0.0
        for t in q:
            tf = d.count(t)
            if not tf:
                continue
            idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
            score += idf * tf * (BM25_K1 + 1) / (tf + BM25_K1 * (1 - BM25_B + BM25_B * len(d) / avg))
        if score > 0:
            scored.append((score, i))
    scored.sort(key=lambda x: (-x[0], x[1]))
    return [i for _, i in scored]


def rrf(rankings: list[list], k: int = RRF_K) -> list:
    """Reciprocal rank fusion of ranked lists of hashable keys: best first. Ties keep the order of first appearance."""
    score: dict = {}
    for ranking in rankings:
        for rank, key in enumerate(ranking, start=1):
            score[key] = score.get(key, 0.0) + 1.0 / (k + rank)
    return sorted(score, key=lambda key: -score[key])


def _page(chunk) -> float:
    try:
        return float(chunk.metadata.get("page"))
    except (TypeError, ValueError):
        return float("inf")


def spread_pick(chunks: list, order: list[int], n: int) -> list[int]:
    """n chunk indexes spread over the file: the chunks in page order are cut into n runs and the best-ranked chunk of each
    run is taken (`order` is the ranking, best first). Returned in page order. A file with <= n chunks is returned whole."""
    if len(chunks) <= n:
        return sorted(range(len(chunks)), key=lambda i: (_page(chunks[i]), i))
    by_page = sorted(range(len(chunks)), key=lambda i: (_page(chunks[i]), i))
    rank = {i: r for r, i in enumerate(order)}
    picked = []
    for j in range(n):
        run = by_page[j * len(by_page) // n:(j + 1) * len(by_page) // n]
        picked.append(min(run, key=lambda i: (rank.get(i, len(chunks)), by_page.index(i))))
    return picked


def fuse(query: str, dense: list, file_chunks: list, whole_file: bool = False, k: int | None = None) -> list:
    """The chunks to answer from.

    dense: the vector search results for this file, best first. file_chunks: every chunk of the file (may be empty when
    they could not be fetched; then the dense order is used alone). Ordinary question: the top TOP_K by fusion, best first.
    Whole-file request: WHOLE_FILE_K chunks spread across the file's pages, in page order.
    k overrides TOP_K / WHOLE_FILE_K (several files share the budget).
    """
    pool = {c.page_content: c for c in file_chunks}
    for c in dense:
        pool.setdefault(c.page_content, c)
    chunks = list(pool.values())
    texts = [c.page_content for c in chunks]
    keyword = [texts[i] for i in bm25_rank(query, chunks)]
    fused = rrf([[c.page_content for c in dense], keyword])
    if whole_file:
        index = {t: i for i, t in enumerate(texts)}
        order = [index[t] for t in fused]
        return [chunks[i] for i in spread_pick(chunks, order, k or WHOLE_FILE_K)]
    return [pool[t] for t in fused[:k or TOP_K]]


def per_file_budget(n_files: int, whole_file: bool) -> int:
    """Chunks taken from each of n files so that every named file is represented: one file gets TOP_K (5) or WHOLE_FILE_K (12);
    several share a budget but keep at least 3 (question) or 4 (whole file) each."""
    if n_files <= 1:
        return WHOLE_FILE_K if whole_file else TOP_K
    return max(4, WHOLE_FILE_K // n_files) if whole_file else max(3, 8 // n_files + 1)


def fuse_results(lists: list[list], limit: int) -> list:
    """Reciprocal rank fusion of several result lists (for example the original query's and a rewritten query's), best first,
    each chunk once (identified by its text)."""
    pool = {c.page_content: c for lst in lists for c in lst}
    return [pool[t] for t in rrf([[c.page_content for c in lst] for lst in lists])[:limit]]
