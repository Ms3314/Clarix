"""Decides, per tutor turn, how the tutor should use the class notes: SKIP (answer from the chat), SEARCH (search all
notes) or SCOPED (search inside one named file).

Cheap rules decide the clear cases for free. Every other turn that has chat history goes to a decision model through the
OpenRouter Decisions API (alpha): one call, two choice questions (`route`, and `document` over the class files), read from
the probabilities. Anything unclear, any error, timeout or refusal, and any answer below a threshold falls back to SEARCH,
because wrongly skipping retrieval (a confident answer that ignores the notes) or wrongly scoping (hiding the rest of the
notes) costs far more than one wider search.

ROUTER_SHADOW=on computes and logs the model's decision but still searches all notes, to watch it on real traffic first.
RAG_ROUTER=off turns the whole router off (always SEARCH).
"""
import os
import re
import time
import uuid
from dataclasses import dataclass, field

SEARCH = "search"
SKIP = "skip"
SCOPED = "scoped"
RETRIEVE = SEARCH   # old name, kept for callers that still import it

ROUTER_ENABLED = os.getenv("RAG_ROUTER", "on").lower() != "off"
ROUTER_SHADOW = os.getenv("ROUTER_SHADOW", "off").lower() == "on"
# Pinned to the exact id the evals measured (evals/run_router3.py). Do not point this at a floating alias such as
# "typesafe/jev-latest": a new snapshot can move the probabilities and silently break the thresholds below.
ROUTER_MODEL = os.getenv("ROUTER_MODEL", "typesafe/jev-1.14")
ROUTER_URL = "https://openrouter.ai/api/alpha/decisions"
ROUTER_TIMEOUT = 3.0          # seconds, no retry: a slow router must not slow the tutor
# Thresholds, from the dev sweep of evals/run_router3.py on 2026-12-09 (see context/rag-pipeline.md): skip at P >= 0.90 had
# zero wrong skips on dev (0.85 had two). Scope 0.6 balances recall against wrongly hiding other notes; doc_p did not matter.
ROUTER_SKIP_BELOW = float(os.getenv("ROUTER_SKIP_BELOW", "0.10"))   # skip needs P(skip) >= 1 - this
ROUTER_SCOPE_P = float(os.getenv("ROUTER_SCOPE_P", "0.6"))          # scoped needs P(scoped) >= this ...
ROUTER_DOC_P = float(os.getenv("ROUTER_DOC_P", "0.5"))              # ... and P(chosen file) >= this
ROUTER_HISTORY_TURNS = 4      # last turns shown to the router
ROUTER_TURN_CHARS = 400       # each shown turn is cut to this
ROUTER_MAX_FILES = 40         # files listed to the router; later ones cannot be scoped to
ROUTER_SUMMARY_CHARS = 200

# Whole message is only courtesy: nothing to look up, no model call needed.
_SMALL_TALK = re.compile(
    r"^\s*(hi+|hello+|hey+|thanks?( you)?|thank u|thx|ok(ay)?|cool|great|got it|nice|bye|good (morning|evening|night)|"
    r"yes|no|yep|nope|sure|understood|makes sense)[\s!.?]*$", re.I)
_FOLLOW_UP_MAX_WORDS = 12     # shorter than this, a message probably leans on the previous turn

ROUTE_QUESTION = {
    "type": "choice",
    "instructions": ("A student sent a new message to a classroom tutor that can search the teacher's uploaded files. "
                     "Pick the one action the tutor should take first."),
    "criteria": {
        SKIP: "The chat above is enough: thanks, chit-chat, or only shortening, reformatting or translating the previous answer.",
        SEARCH: "Search all of the class notes: a course question, a request to re-explain a topic, or any message that does not name one specific file.",
        SCOPED: ("The student names ONE specific file from the list (by its name, number or description) and wants it used, "
                 "so search only inside that file. A number or word that is part of the topic, not a file reference, does not count."),
    },
}


@dataclass
class Route:
    route: str                       # SEARCH, SKIP or SCOPED
    reason: str                      # short code for logs: selection, small_talk, first_turn, model, error, disabled...
    query: str                       # what to search with (the student's message, or message + the question before it)
    ms: int = 0
    probs: dict = field(default_factory=dict)   # the model's route probabilities, when it was asked
    resource_id: str | None = None   # the file to search in, when route is SCOPED
    resource_name: str | None = None


def _search_query(message: str, history: list | None) -> str:
    """What to search with. A short follow-up is searched together with the question before it, so "what about
    insertion in it" still finds B-tree notes."""
    if history and len(message.split()) <= _FOLLOW_UP_MAX_WORDS:
        previous = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
        if previous:
            return f"{previous[:ROUTER_TURN_CHARS]}\n{message}"
    return message


def _rules(message: str, history: list | None, selection: dict | None) -> Route | None:
    """The free decision, or None when the decision model should be asked."""
    if not ROUTER_ENABLED:
        return Route(SEARCH, "disabled", message)
    if selection:
        return Route(SEARCH, "selection", message)
    if _SMALL_TALK.match(message):
        return Route(SKIP, "small_talk", message)
    if not history:
        return Route(SEARCH, "first_turn", message)
    return None


def _listed(files: list | None) -> dict[str, dict]:
    """{option name: file} for the files shown to the router. Two files with one name get a numbered name, so each
    option maps to exactly one file."""
    out: dict[str, dict] = {}
    for f in (files or [])[:ROUTER_MAX_FILES]:
        name, n = f["name"], 1
        while name in out:
            n += 1
            name = f'{f["name"]} [{n}]'
        out[name] = f
    return out


def _state(message: str, history: list, listed: dict[str, dict]) -> str:
    lines = []
    for name, f in listed.items():
        summary = (f.get("summary") or "").strip()[:ROUTER_SUMMARY_CHARS]
        lines.append(f"- {name}: {summary}" if summary else f"- {name}")
    chat = "\n".join(f'{m["role"]}: {m["content"][:ROUTER_TURN_CHARS]}' for m in history[-ROUTER_HISTORY_TURNS:]) or "(no earlier messages)"
    files = "\n".join(lines) or "(no files)"
    return f"Files in this class:\n{files}\n\nChat so far:\n{chat}\n\nNEW message: {message}"


def _questions(listed: dict[str, dict]) -> dict:
    questions = {"route": ROUTE_QUESTION}
    if listed:
        questions["document"] = {
            "type": "choice",
            "instructions": "Which one file from the list does the student's NEW message refer to? If it refers to none, pick the closest topic match.",
            "criteria": {name: (f.get("summary") or "").strip()[:ROUTER_SUMMARY_CHARS] or name for name, f in listed.items()},
        }
    return questions


def _probs(answer: dict) -> dict[str, float]:
    """{option: probability} from a choice answer; {} for a refusal or anything unparseable."""
    if not isinstance(answer, dict) or answer.get("type") not in (None, "choice"):
        return {}
    p = answer.get("probabilities")
    try:
        if isinstance(p, dict) and p:
            return {str(k): float(v) for k, v in p.items()}
        if isinstance(p, list) and p and isinstance(p[0], dict):
            return {str(x.get("key") or x.get("name")): float(x.get("probability", 0)) for x in p}
    except (TypeError, ValueError):
        pass
    return {}


def _decide(route_p: dict, doc_p: dict, listed: dict[str, dict], skip_below: float | None = None,
            scope_p: float | None = None, doc_min: float | None = None) -> tuple[str, str | None, str]:
    """(route, option name of the file, reason) from the probabilities and the thresholds. Unclear means SEARCH.
    The thresholds default to the module constants; evals/run_router3.py passes others to sweep them."""
    skip_below = ROUTER_SKIP_BELOW if skip_below is None else skip_below
    scope_p = ROUTER_SCOPE_P if scope_p is None else scope_p
    doc_min = ROUTER_DOC_P if doc_min is None else doc_min
    if not route_p:
        return SEARCH, None, "unparsed"
    top = max(route_p.values())
    if route_p.get(SKIP, 0) >= max(1 - skip_below, 0.5) and route_p.get(SKIP, 0) == top:
        return SKIP, None, "model"
    if route_p.get(SCOPED, 0) >= scope_p:
        if not doc_p:
            return SEARCH, None, "no_document"
        name, p = max(doc_p.items(), key=lambda kv: kv[1])
        if name not in listed:
            return SEARCH, None, "unknown_file"   # the model named a file this class does not have
        if p >= doc_min:
            return SCOPED, name, "model"
        return SEARCH, None, "low_document_p"
    return SEARCH, None, "model"


def _ask_model(message: str, history: list, listed: dict[str, dict]) -> tuple[dict, dict] | None:
    """(route probabilities, document probabilities) or None when the answer is not a verdict."""
    import httpx
    reply = httpx.post(
        ROUTER_URL, timeout=ROUTER_TIMEOUT,
        headers={"Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}"},
        json={"model": ROUTER_MODEL, "state": _state(message, history, listed), "questions": _questions(listed)},
    )
    reply.raise_for_status()
    answers = reply.json().get("answers") or {}
    route_p = _probs(answers.get("route") or {})
    if not route_p:
        return None
    return route_p, _probs(answers.get("document") or {})


def _fmt_probs(p: dict) -> str:
    return "/".join(f"{k}:{p[k]:.2f}" for k in (SKIP, SEARCH, SCOPED) if k in p) or "-"


def route_query(message: str, history: list | None = None, selection: dict | None = None,
                classroom_id: uuid.UUID | None = None, files: list | None = None) -> Route:
    """files: the class's files as [{"id", "name", "summary"}], or a function returning them (called only when the model is
    asked); without files a scoped answer is impossible."""
    start = time.monotonic()
    decision = _rules(message, history, selection)
    shadow_of = None
    if decision is None:
        query = _search_query(message, history)
        listed = _listed(files() if callable(files) else files)   # a callable is only called when the model is asked
        try:
            asked = _ask_model(message, history, listed)
        except Exception as e:  # timeout, rate limit, no credits: search anyway (no message text in the log)
            print(f"[Router] decision model failed, searching: {type(e).__name__}")
            asked = None
            decision = Route(SEARCH, "error", query)
        if asked is None and decision is None:
            decision = Route(SEARCH, "unparsed", query)
        elif asked is not None:
            route_p, doc_p = asked
            route, name, reason = _decide(route_p, doc_p, listed)
            decision = Route(route, reason, message if route == SKIP else query, probs=route_p)
            if route == SCOPED:
                decision.resource_id, decision.resource_name = str(listed[name]["id"]), listed[name]["name"]
            if ROUTER_SHADOW and route != SEARCH:
                shadow_of = decision
                decision = Route(SEARCH, f"shadow:{route}", query, probs=route_p)
    decision.ms = int((time.monotonic() - start) * 1000)
    shown = shadow_of or decision   # in shadow mode the log shows what the model chose, and `applied` what the tutor did
    applied = f" applied={decision.route}" if shadow_of else ""
    print(f"[Router] classroom={classroom_id} route={shown.route} reason={shown.reason} "
          f"probs={_fmt_probs(shown.probs)} file={shown.resource_name or '-'} ms={decision.ms} shadow={int(ROUTER_SHADOW)}{applied}")
    return decision
