"""Decides, per tutor turn, whether to search the class notes (RAG + model) or answer from the chat alone (model only).

Cheap rules decide the clear cases for free. Only short, reference-heavy follow-ups ("explain that simpler") go to a
small LLM call. Anything unclear, any error and any timeout falls back to RETRIEVE, because wrongly skipping retrieval
is the costly mistake (a confident answer that ignores the notes) while wrongly retrieving only costs one search.
"""
import json
import os
import re
import uuid
from dataclasses import dataclass

RETRIEVE = "retrieve"
SKIP = "skip"

ROUTER_ENABLED = os.getenv("RAG_ROUTER", "on").lower() != "off"
ROUTER_MODEL = os.getenv("ROUTER_MODEL", os.getenv("TUTOR_MODEL", "deepseek/deepseek-v4-flash"))
ROUTER_TIMEOUT = 4.0
ROUTER_HISTORY_TURNS = 4      # last turns shown to the router
ROUTER_TURN_CHARS = 400       # each shown turn is cut to this

# Whole message is only courtesy: nothing to look up.
_SMALL_TALK = re.compile(
    r"^\s*(hi+|hello+|hey+|thanks?( you)?|thank u|thx|ok(ay)?|cool|great|got it|nice|bye|good (morning|evening|night)|"
    r"yes|no|yep|nope|sure|understood|makes sense)[\s!.?]*$", re.I)
# Words that point back at the previous answer instead of naming a topic.
_BACK_REFERENCE = re.compile(
    r"\b(it|that|this|those|these|them|above|previous|earlier|again|more|simpler|shorter|briefly|rephrase|"
    r"summar\w+|example|elaborate|explain)\b", re.I)
_FOLLOW_UP_MAX_WORDS = 12

ROUTER_PROMPT = """You route messages for a classroom tutor that can search the teacher's uploaded notes.
Given the recent chat and the student's new message, answer with JSON only:
{"route": "retrieve" or "skip", "query": "<standalone search query>"}

Choose "skip" ONLY if the new message can be fully answered from the chat above without looking anything up:
rewording, shortening, simplifying or summarising the tutor's previous answer, thanks, or chit-chat.
Choose "retrieve" if it asks about any course fact, definition, example, formula or page, even as a follow-up,
and whenever you are unsure. For "retrieve", "query" must make sense without the chat (replace "it" and "that"
with what they refer to). For "skip", "query" is "".

Chat:
{chat}

New message: {message}"""


@dataclass
class Route:
    route: str            # RETRIEVE or SKIP
    reason: str           # short code for logs: selection, small_talk, standalone, first_turn, llm, error, disabled...
    query: str            # what to search with (the student's message, or the router's standalone rewrite)
    ms: int = 0


def _rules(message: str, history: list | None, selection: dict | None) -> Route | None:
    """The free decision, or None when the message needs the LLM."""
    if not ROUTER_ENABLED:
        return Route(RETRIEVE, "disabled", message)
    if selection:
        return Route(RETRIEVE, "selection", message)
    if _SMALL_TALK.match(message):
        return Route(SKIP, "small_talk", message)
    if not history:
        return Route(RETRIEVE, "first_turn", message)
    if len(message.split()) > _FOLLOW_UP_MAX_WORDS or not _BACK_REFERENCE.search(message):
        return Route(RETRIEVE, "standalone", message)
    return None


def _parse(raw: str, message: str) -> Route | None:
    match = re.search(r"\{.*\}", raw or "", re.DOTALL)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except ValueError:
        return None
    if data.get("route") == SKIP:
        return Route(SKIP, "llm", message)
    if data.get("route") == RETRIEVE:
        query = str(data.get("query") or "").strip()
        return Route(RETRIEVE, "llm", query if 0 < len(query) <= 500 else message)
    return None


def _ask_llm(message: str, history: list) -> Route | None:
    from openai import OpenAI
    chat = "\n".join(f'{m["role"]}: {m["content"][:ROUTER_TURN_CHARS]}' for m in history[-ROUTER_HISTORY_TURNS:])
    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.environ["OPENROUTER_API_KEY"], timeout=ROUTER_TIMEOUT)
    reply = client.chat.completions.create(
        model=ROUTER_MODEL, temperature=0, max_tokens=200,
        messages=[{"role": "user", "content": ROUTER_PROMPT.replace("{chat}", chat).replace("{message}", message)}],
        extra_body={"reasoning": {"effort": "low"}},
    )
    return _parse(reply.choices[0].message.content, message)


def route_query(message: str, history: list | None = None, selection: dict | None = None,
                classroom_id: uuid.UUID | None = None) -> Route:
    import time
    start = time.monotonic()
    decision = _rules(message, history, selection)
    if decision is None:
        try:
            decision = _ask_llm(message, history) or Route(RETRIEVE, "unparsed", message)
        except Exception as e:  # timeout, rate limit, no credits: search anyway
            print(f"[Router] LLM router failed, retrieving: {e}")
            decision = Route(RETRIEVE, "error", message)
    decision.ms = int((time.monotonic() - start) * 1000)
    print(f"[Router] classroom={classroom_id} route={decision.route} reason={decision.reason} ms={decision.ms} "
          f"words={len(message.split())} history={len(history or [])}")
    return decision
