"""Shared HTTP access to Sarvam. The key never leaves this package."""
import time

import httpx

from ...core import config

BASE = "https://api.sarvam.ai"


class SarvamError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def request(method: str, path: str, *, timeout: float = 90, retries: int = 2, **kw) -> httpx.Response:
    if not config.SARVAM_API_KEY:
        raise SarvamError("SARVAM_API_KEY is not configured in backend/.env", 503)
    headers = {"api-subscription-key": config.SARVAM_API_KEY, **kw.pop("headers", {})}
    for attempt in range(retries + 1):
        try:
            r = httpx.request(method, BASE + path, headers=headers, timeout=timeout, **kw)
        except httpx.HTTPError as e:
            if attempt == retries:
                raise SarvamError(f"Could not reach Sarvam ({type(e).__name__})")
        else:
            if r.status_code < 300:
                return r
            if r.status_code not in (429, 500, 502, 503) or attempt == retries:
                try:
                    body = r.json()
                    msg = (body.get("error") or {}).get("message") or body.get("message") or r.text
                except Exception:
                    msg = r.text
                raise SarvamError(f"Sarvam returned {r.status_code}: {str(msg)[:300]}")
        time.sleep(1.5 * (attempt + 1))
    raise SarvamError("Sarvam request failed")
