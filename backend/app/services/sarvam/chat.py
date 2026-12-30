import json
import re

from .client import SarvamError, request

MODEL = "sarvam-105b"
VISION_MODEL = "gemma4"


def complete(messages: list[dict], *, max_tokens: int = 1600, temperature: float = 0.3,
             model: str = MODEL, schema: dict | None = None, effort: str | None = "none") -> str:
    body: dict = {"model": model, "messages": messages, "max_tokens": max_tokens, "temperature": temperature}
    if effort and model == MODEL:
        body["reasoning_effort"] = effort
    if schema:
        body["response_format"] = {"type": "json_schema",
                                   "json_schema": {"name": "result", "schema": schema, "strict": True}}
    data = request("POST", "/v2/chat/completions", json=body, timeout=150).json()
    text = (data["choices"][0]["message"].get("content") or "").strip()
    if not text:
        raise SarvamError("The model returned an empty response. Please try again.")
    return text


def complete_json(messages: list[dict], schema: dict, **kw) -> dict:
    text = complete(messages, schema=schema, **kw)
    text = re.sub(r"^```(?:json)?|```$", "", text.strip()).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        raise SarvamError("The model returned malformed structured output. Please try again.")
