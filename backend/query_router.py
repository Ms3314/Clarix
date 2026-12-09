"""Decides, per tutor turn, whether to search the class notes (RAG + model) or answer from the chat alone (model only).

Cheap rules decide the clear cases for free. Every other turn that has chat history goes to a decision model
(Clef-flash by default: about 40 ms and $0.04 per million input tokens). Anything unclear, any error and any timeout falls back to RETRIEVE, because wrongly skipping retrieval
is the costly mistake (a confident answer that ignores the notes) while wrongly retrieving only costs one search.
"""
import os
import re
import uuid
from dataclasses import dataclass

RETRIEVE = "retrieve"
SKIP = "skip"

ROUTER_ENABLED = os.getenv("RAG_ROUTER", "on").lower() != "off"
# A decision model (OpenRouter Decisions API, alpha): scores a typed question, writes no text. Swap with
# ROUTER_MODEL=typesafe/jev-1.14 (or inception/mercury-decide, liquid/d1.2).
ROUTER_MODEL = os.getenv("ROUTER_MODEL", "cloudflare/clef-flash")
ROUTER_URL = "https://openrouter.ai/api/alpha/decisions"
ROUTER_TIMEOUT = 3.0
ROUTER_SKIP_BELOW = float(os.getenv("ROUTER_SKIP_BELOW", "0.15"))   # skip only when P(needs notes) is this low
ROUTER_HISTORY_TURNS = 4      # last turns shown to the router (clef-flash reads about 2K tokens)
ROUTER_TURN_CHARS = 400       # each shown turn is cut to this

# Whole message is only courtesy: nothing to look up, no model call needed.
_SMALL_TALK = re.compile(
    r"^\s*(hi+|hello+|hey+|thanks?( you)?|thank u|thx|ok(ay)?|cool|great|got it|nice|bye|good (morning|evening|night)|"
    r"yes|no|yep|nope|sure|understood|makes sense)[\s!.?]*$", re.I)
_FOLLOW_UP_MAX_WORDS = 12     # shorter than this, a message probably leans on the previous turn

QUESTION = {
    "type": "noul",
    "instructions": (
        "A student is chatting with a classroom tutor that can search the teacher's uploaded notes. "
        "Is the student's NEW message something that needs the notes searched? Answer true for any course fact, "
        "definition, example, formula, page or new topic, and also when the student wants a topic RE-EXPLAINED "
        "(explain it again, differently, slower, step by step, from scratch, or in simpler terms), because a fresh "
        "explanation should come from the notes. Answer false only for thanks and chit-chat, or when the student "
        "only wants the previous answer reformatted or compressed (shorter, one sentence, bullets, a table, a "
        "summary, translated, more casual) with nothing new to explain. If unsure, answer true."
    ),
}


@dataclass
class Route:
    route: str            # RETRIEVE or SKIP
    reason: str           # short code for logs: selection, small_talk, standalone, first_turn, llm, error, disabled...
    query: str            # what to search with (the student's message, or the router's standalone rewrite)
    ms: int = 0
    p: float | None = None   # the decision model's P(needs notes), when it was asked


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
        return Route(RETRIEVE, "disabled", message)
    if selection:
        return Route(RETRIEVE, "selection", message)
    if _SMALL_TALK.match(message):
        return Route(SKIP, "small_talk", message)
    if not history:
        return Route(RETRIEVE, "first_turn", message)
    return None


def _parse(data: dict, message: str, query: str) -> Route | None:
    answer = (data.get("answers") or {}).get("needs_notes") or {}
    if answer.get("type") != "noul" or not isinstance(answer.get("probability"), (int, float)):
        return None   # refusal or missing answer: not a verdict
    p = float(answer["probability"])
    if p < ROUTER_SKIP_BELOW:
        return Route(SKIP, f"model p={p:.2f}", message, p=p)
    return Route(RETRIEVE, f"model p={p:.2f}", query, p=p)


def _ask_model(message: str, history: list, query: str) -> Route | None:
    import httpx
    chat = "\n".join(f'{m["role"]}: {m["content"][:ROUTER_TURN_CHARS]}' for m in history[-ROUTER_HISTORY_TURNS:])
    reply = httpx.post(
        ROUTER_URL, timeout=ROUTER_TIMEOUT,
        headers={"Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}"},
        json={"model": ROUTER_MODEL, "state": f"Chat so far:\n{chat}\n\nNEW message: {message}",
              "questions": {"needs_notes": QUESTION}},
    )
    reply.raise_for_status()
    return _parse(reply.json(), message, query)


def route_query(message: str, history: list | None = None, selection: dict | None = None,
                classroom_id: uuid.UUID | None = None) -> Route:
    import time
    start = time.monotonic()
    decision = _rules(message, history, selection)
    if decision is None:
        try:
            query = _search_query(message, history)
            decision = _ask_model(message, history, query) or Route(RETRIEVE, "unparsed", query)
        except Exception as e:  # timeout, rate limit, no credits: search anyway
            print(f"[Router] decision model failed, retrieving: {e}")
            decision = Route(RETRIEVE, "error", _search_query(message, history))
    decision.ms = int((time.monotonic() - start) * 1000)
    print(f"[Router] classroom={classroom_id} route={decision.route} reason={decision.reason} ms={decision.ms} "
          f"words={len(message.split())} history={len(history or [])}")
    return decision
