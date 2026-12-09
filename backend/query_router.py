"""Decides, per tutor turn, how the tutor should use the class notes: SKIP (answer from the chat), SEARCH (search all
notes) or SCOPED (search inside the one to three files the student means).

Cheap rules decide the clear cases for free. Every other turn that has chat history goes to a decision model through the
OpenRouter Decisions API (alpha), in up to two steps:
  call 1  `route`: skip / search / scoped, one choice question, always asked;
  call 2  one yes/no (`noul`) question per class file, in ONE request, asked only when call 1 says scoped with enough
          confidence. Every file whose P(yes) reaches the threshold is kept (at most ROUTER_SCOPE_MAX_FILES), so two files
          can both be chosen ("the PYQ and unit 4"). No file kept means SEARCH.
Anything unclear, any error, timeout or refusal, and any answer below a threshold falls back to SEARCH, because wrongly
skipping retrieval (a confident answer that ignores the notes) or wrongly scoping (hiding the rest of the notes) costs far
more than one wider search.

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
ROUTER_TIMEOUT = 3.0          # seconds per call, no retry: a slow router must not slow the tutor
# Thresholds. Skip and scope come from the dev sweep of evals/run_router3.py on 2026-12-09 (context/rag-pipeline.md): skip at
# P >= 0.90 had zero wrong skips on dev (0.85 had two). The per-file threshold is PROVISIONAL until the two-step dev sweep.
ROUTER_SKIP_BELOW = float(os.getenv("ROUTER_SKIP_BELOW", "0.10"))   # skip needs P(skip) >= 1 - this
ROUTER_SCOPE_P = float(os.getenv("ROUTER_SCOPE_P", "0.6"))          # call 2 runs only when P(scoped) >= this
ROUTER_FILE_P = float(os.getenv("ROUTER_FILE_P", "0.5"))            # a file is kept when its P(yes) >= this
ROUTER_SCOPE_MAX_FILES = int(os.getenv("ROUTER_SCOPE_MAX_FILES", "3"))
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
        SCOPED: ("The student names one or more specific files from the list, at most three (by name, number or description), "
                 "and wants them used, so search only inside those files. A number or word that is part of the topic, not a "
                 "file reference, does not count."),
    },
}

FILE_QUESTION = (
    "Does the student's NEW message ask for this file to be used: {name}{summary}? Answer true only if the message names it "
    "(by its name or number) or describes it unmistakably, or clearly keeps talking about it. A number or word that is part of "
    "the topic itself (for example 'second normal form' or 'layer 3') does not count. If unsure, answer false.")


@dataclass
class Route:
    route: str                       # SEARCH, SKIP or SCOPED
    reason: str                      # short code for logs: selection, small_talk, first_turn, model, error, no_file...
    query: str                       # what to search with (the student's message, or message + the question before it)
    ms: int = 0
    calls: int = 0                   # decision-model calls made (0 for the free rules, 1 or 2 otherwise)
    probs: dict = field(default_factory=dict)        # call 1: route probabilities
    file_probs: dict = field(default_factory=dict)   # call 2: {file name: P(yes)}
    files: list = field(default_factory=list)        # when SCOPED: [{"id", "name", "p"}], best first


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


def _summary(f: dict) -> str:
    return (f.get("summary") or "").strip()[:ROUTER_SUMMARY_CHARS]


def _state(message: str, history: list, listed: dict[str, dict]) -> str:
    lines = [f"- {name}: {_summary(f)}" if _summary(f) else f"- {name}" for name, f in listed.items()]
    chat = "\n".join(f'{m["role"]}: {m["content"][:ROUTER_TURN_CHARS]}' for m in history[-ROUTER_HISTORY_TURNS:]) or "(no earlier messages)"
    files = "\n".join(lines) or "(no files)"
    return f"Files in this class:\n{files}\n\nChat so far:\n{chat}\n\nNEW message: {message}"


def _route_questions() -> dict:
    return {"route": ROUTE_QUESTION}


def _file_keys(listed: dict[str, dict]) -> dict[str, str]:
    """{question key: option name}. Keys are f0, f1, ...: file names can hold any character."""
    return {f"f{i}": name for i, name in enumerate(listed)}


def _file_questions(listed: dict[str, dict]) -> dict:
    """One yes/no question per file, all sent in one request."""
    out = {}
    for key, name in _file_keys(listed).items():
        s = _summary(listed[name])
        out[key] = {"type": "noul", "instructions": FILE_QUESTION.format(name=name, summary=f" ({s})" if s else "")}
    return out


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


def _yes(answer: dict) -> float | None:
    """P(yes) from one noul answer. Jev returns it as `noul`; the older decision models used `probability`."""
    if not isinstance(answer, dict) or answer.get("type") != "noul":
        return None
    for key in ("noul", "probability"):
        v = answer.get(key)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return float(v)
    return None


def _yes_probs(answers: dict, listed: dict[str, dict]) -> dict[str, float]:
    """{file name: P(yes)} from the per-file noul answers. A refused or missing answer counts as 0 (do not use that file);
    {} when no file got a usable answer at all."""
    out = {name: _yes(answers.get(key) or {}) for key, name in _file_keys(listed).items()}
    return {name: (p or 0.0) for name, p in out.items()} if any(p is not None for p in out.values()) else {}


def _decide_route(route_p: dict, skip_below: float | None = None, scope_p: float | None = None) -> tuple[str, str]:
    """(route, reason) from call 1's probabilities. Unclear means SEARCH. The thresholds default to the module constants;
    evals/run_router3.py passes others to sweep them. SCOPED here only means "ask call 2"."""
    skip_below = ROUTER_SKIP_BELOW if skip_below is None else skip_below
    scope_p = ROUTER_SCOPE_P if scope_p is None else scope_p
    if not route_p:
        return SEARCH, "unparsed"
    top = max(route_p.values())
    if route_p.get(SKIP, 0) >= max(1 - skip_below, 0.5) and route_p.get(SKIP, 0) == top:
        return SKIP, "model"
    if route_p.get(SCOPED, 0) >= scope_p:
        return SCOPED, "model"
    return SEARCH, "model"


def _pick_files(file_p: dict[str, float], file_min: float | None = None, max_files: int | None = None) -> list[str]:
    """Names of the files to search in, best first: every file with P(yes) >= file_min, at most max_files."""
    file_min = ROUTER_FILE_P if file_min is None else file_min
    max_files = ROUTER_SCOPE_MAX_FILES if max_files is None else max_files
    keep = sorted((n for n, p in file_p.items() if p >= file_min), key=lambda n: -file_p[n])
    return keep[:max_files]


def _post(state: str, questions: dict) -> dict:
    """One Decisions API request; the `answers` object. Raises on HTTP errors and timeouts."""
    import httpx
    reply = httpx.post(
        ROUTER_URL, timeout=ROUTER_TIMEOUT,
        headers={"Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}"},
        json={"model": ROUTER_MODEL, "state": state, "questions": questions},
    )
    reply.raise_for_status()
    return reply.json().get("answers") or {}


def _ask_route(message: str, history: list, listed: dict[str, dict]) -> dict | None:
    """Call 1: the route probabilities, or None when the answer is not a verdict."""
    return _probs(_post(_state(message, history, listed), _route_questions()).get("route") or {}) or None


def _ask_files(message: str, history: list, listed: dict[str, dict]) -> dict | None:
    """Call 2: {file name: P(yes)} for every listed file, or None when the answers are not usable."""
    return _yes_probs(_post(_state(message, history, listed), _file_questions(listed)), listed) or None


def _fmt_probs(p: dict) -> str:
    return "/".join(f"{k}:{p[k]:.2f}" for k in (SKIP, SEARCH, SCOPED) if k in p) or "-"


def _fmt_files(d: Route) -> str:
    return "|".join(f'{f["name"]}:{f["p"]:.2f}' for f in d.files) or "-"


def route_query(message: str, history: list | None = None, selection: dict | None = None,
                classroom_id: uuid.UUID | None = None, files: list | None = None) -> Route:
    """files: the class's files as [{"id", "name", "summary"}], or a function returning them (called only when the model is
    asked); without files a scoped answer is impossible."""
    start = time.monotonic()
    decision = _rules(message, history, selection)
    shadow_of = None
    if decision is None:
        query = _search_query(message, history)
        listed, calls = {}, 0
        try:
            listed = _listed(files() if callable(files) else files)   # a callable is only called when the model is asked
            calls = 1
            route_p = _ask_route(message, history, listed)
            if route_p is None:
                decision = Route(SEARCH, "unparsed", query)
            else:
                route, reason = _decide_route(route_p)
                decision = Route(route if route != SCOPED else SEARCH, reason, message if route == SKIP else query, probs=route_p)
                if route == SCOPED:
                    if not listed:
                        decision.reason = "no_files"
                    else:
                        calls = 2
                        file_p = _ask_files(message, history, listed)
                        names = _pick_files(file_p) if file_p else []
                        decision.file_probs = file_p or {}
                        if not file_p:
                            decision.reason = "unparsed_files"
                        elif not names:
                            decision.reason = "no_file"
                        else:
                            decision.route, decision.reason = SCOPED, "model"
                            decision.files = [{"id": str(listed[n]["id"]), "name": listed[n]["name"], "p": file_p[n]} for n in names]
        except Exception as e:  # timeout, rate limit, no credits: search anyway (no message text in the log)
            print(f"[Router] decision model failed at call {calls}, searching: {type(e).__name__}")
            decision = Route(SEARCH, "error", query, probs=getattr(decision, "probs", {}) if decision else {})
        decision.calls = calls
        if ROUTER_SHADOW and decision.route != SEARCH:
            shadow_of = decision
            decision = Route(SEARCH, f"shadow:{shadow_of.route}", query, calls=calls, probs=shadow_of.probs, file_probs=shadow_of.file_probs)
    decision.ms = int((time.monotonic() - start) * 1000)
    shown = shadow_of or decision   # in shadow mode the log shows what the model chose, and `applied` what the tutor did
    applied = f" applied={decision.route}" if shadow_of else ""
    print(f"[Router] classroom={classroom_id} route={shown.route} reason={shown.reason} calls={decision.calls} "
          f"probs={_fmt_probs(shown.probs)} files={_fmt_files(shown)} ms={decision.ms} shadow={int(ROUTER_SHADOW)}{applied}")
    return decision
