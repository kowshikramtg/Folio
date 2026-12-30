import re

from .client import request


def _chunks(text: str, limit: int) -> list[str]:
    out, cur = [], ""
    for part in re.split(r"(?<=[.!?।])\s+|\n+", text):
        while len(part) > limit:
            out, part = out + [part[:limit]], part[limit:]
        if cur and len(cur) + len(part) + 1 > limit:
            out, cur = out + [cur], ""
        cur = f"{cur} {part}".strip()
    return out + [cur] if cur else out


def translate(text: str, target: str, *, formal: bool = False, source: str = "en-IN") -> tuple[str, str]:
    """Mayura for conversational style, Sarvam Translate for formal text."""
    model = "sarvam-translate:v1" if formal else "mayura:v1"
    out = []
    for piece in _chunks(text, 1900 if formal else 950):
        body = {"input": piece, "source_language_code": source, "target_language_code": target,
                "model": model, "mode": "formal" if formal else "modern-colloquial"}
        out.append(request("POST", "/translate", json=body).json()["translated_text"])
    return " ".join(out), model
