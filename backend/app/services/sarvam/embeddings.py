import numpy as np

from .client import request

MODEL = "embeddinggemma-2"


def _embed(inputs: list[str]) -> list[np.ndarray]:
    out: list[np.ndarray] = []
    for i in range(0, len(inputs), 32):
        data = request("POST", "/v2/embeddings", json={"model": MODEL, "input": inputs[i:i + 32]}).json()["data"]
        out += [np.asarray(d["embedding"], dtype=np.float32) for d in sorted(data, key=lambda d: d["index"])]
    return out


def embed_documents(items: list[tuple[str, str]]) -> list[bytes]:
    """items are (title, text); returns float32 blobs."""
    return [v.tobytes() for v in _embed([f"title: {t or 'none'} | text: {x[:6000]}" for t, x in items])]


def embed_query(q: str) -> np.ndarray:
    return _embed([f"task: search result | query: {q[:4000]}"])[0]
