"""
CareLink AI — accessibility AI service (FastAPI).

Endpoints used by Frontend/src/lib/ai.ts:
  GET  /health
  POST /api/sign-language/predict     (multipart: video, language=LST, ui_language, store=false)
  POST /api/speech/transcribe         (multipart: audio, language)
  POST /api/sign-language/translate   (json: {text, target: "LST"})
  GET  /api/sign-language/vocabulary

Honesty rules (from the product spec):
  * Without a trained Tunisian Sign Language (LST) model, /predict answers 503. It never
    invents a recognition result. The frontend then shows its explicitly labelled demo mode.
  * /translate only maps text to expressions present in the vocabulary. Unknown words are
    returned as `unsupported`, so the UI never displays a wrong sign.
  * Uploaded media is processed in memory and discarded. Nothing is written to disk or logged.
  * This is a communication aid. It is not a diagnostic tool and does not replace a qualified LST interpreter.

Sign model: `app/lst_model.py` (MediaPipe hand landmarks + XGBoost, 57 TunSL signs), loaded from
`models/` (or SIGN_MODEL_DIR). It is a static-pose classifier trained on 7 signers: results must be
confirmed by the sender. A speech model can be registered the same way in `load_models()`.
"""
from __future__ import annotations

import json
import logging
import os
import re
import unicodedata
from pathlib import Path
from typing import Protocol

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

log = logging.getLogger("carelink.ai")
logging.basicConfig(level=logging.INFO)

MAX_UPLOAD_BYTES =int(os.getenv("MAX_UPLOAD_MB", "15")) * 1024 * 1024
VOCAB: list[dict] = json.loads((Path(__file__).parent / "vocabulary.json").read_text(encoding="utf-8"))


# --------------------------------------------------------------------------- model interfaces
class SignRecognizer(Protocol):
    version: str

    def predict(self, video: bytes, language: str) -> list[tuple[str, float]]:
        """Return (expression_key, confidence) pairs sorted by confidence, best first."""


class SpeechTranscriber(Protocol):
    version: str

    def transcribe(self, audio: bytes, language: str) -> str: ...


SIGN_MODEL: SignRecognizer | None = None
SPEECH_MODEL: SpeechTranscriber | None = None


def load_models() -> None:
    """Register real models here. No fake model ships with the demo: if loading fails, /predict stays 503."""
    global SIGN_MODEL, SPEECH_MODEL
    model_dir = Path(os.getenv("SIGN_MODEL_DIR", Path(__file__).resolve().parent.parent / "models"))
    if os.getenv("DISABLE_SIGN_MODEL") == "1":
        return
    if not (model_dir / "sign_language_xgb.json").exists():
        log.warning("LST model not found in %s: sign recognition stays in demonstration mode", model_dir)
        return
    try:
        from .lst_model import LSTRecognizer

        SIGN_MODEL = LSTRecognizer(model_dir, VOCAB)
        log.info("LST model loaded: %s", SIGN_MODEL.version)
    except Exception:
        log.exception("Could not load the LST model: sign recognition stays in demonstration mode")


load_models()

# --------------------------------------------------------------------------- app
app = FastAPI(title="CareLink AI — accessibility service", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


def model_version() -> str:
    return SIGN_MODEL.version if SIGN_MODEL else "not connected"


async def read_limited(f: UploadFile) -> bytes:
    data = await f.read(MAX_UPLOAD_BYTES + 1)
    await f.close()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File too large")
    if not data:
        raise HTTPException(400, "Empty file")
    return data


def label(entry: dict, lang: str) -> str:
    return entry.get(f"label_{lang}") or entry["label_fr"]


@app.get("/health")
def health():
    return {
        "status": "ok",
        "demo": SIGN_MODEL is None,
        "model_version": model_version(),
        "sign_model": SIGN_MODEL is not None,
        "speech_model": SPEECH_MODEL is not None,
        "vocabulary_size": len(VOCAB),
        "validated_entries": sum(1 for v in VOCAB if v.get("validation_status") == "validated"),
    }


@app.post("/api/sign-language/predict")
async def predict(
    video: UploadFile = File(...),
    language: str = Form("LST"),
    ui_language: str = Form("fr"),
    store: str = Form("false"),
):
    if language != "LST":
        raise HTTPException(400, "Only Tunisian Sign Language (LST) is supported")
    data = await read_limited(video)  # kept in memory only; `store` is ignored: recordings are never stored
    if SIGN_MODEL is None:
        del data
        raise HTTPException(503, "No LST recognition model is connected (demonstration mode).")
    try:
        ranked = SIGN_MODEL.predict(data, language)
    except ValueError as e:
        raise HTTPException(415, str(e))
    finally:
        del data
    by_key = {v["key"]: v for v in VOCAB}
    ranked = [(k, c) for k, c in ranked if k in by_key]
    if not ranked:
        return {"demo": False, "expression_key": None, "text": "", "confidence": 0.0, "alternatives": [], "model_version": model_version()}
    best_key, best_conf = ranked[0]
    return {
        "demo": False,
        "expression_key": best_key,
        "text": label(by_key[best_key], ui_language),
        "confidence": round(float(best_conf), 3),
        "alternatives": [{"key": k, "text": label(by_key[k], ui_language), "confidence": round(float(c), 3)} for k, c in ranked[1:4]],
        "model_version": model_version(),
    }


@app.post("/api/speech/transcribe")
async def transcribe(audio: UploadFile = File(...), language: str = Form("fr")):
    data = await read_limited(audio)
    if SPEECH_MODEL is None:
        del data
        raise HTTPException(503, "No speech model is connected; use the browser's speech recognition or type.")
    try:
        text = SPEECH_MODEL.transcribe(data, language)
    finally:
        del data
    return {"demo": False, "text": text, "language": language}


class TranslateIn(BaseModel):
    text: str = Field(..., max_length=1000)
    target: str = "LST"


STOP = set("le la les de des du un une je vous tu il elle et a à the i you is to and of in est ai avez suis pour avec votre mon ma my your في من على و".split())


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^\w\s]", " ", s)


AR_PREFIXES = ("وال", "بال", "فال", "كال", "لل", "ال", "و", "ب", "ل", "ف")


def token_matches(w: str, k: str) -> bool:
    if k == w or (len(k) > 4 and w.startswith(k)):
        return True
    # Arabic clitics: للسبيطار -> سبيطار, والدار -> دار
    return any(w.startswith(p) and len(w) - len(p) >= 3 and w[len(p):] == k for p in AR_PREFIXES)


# (keyword tokens, vocabulary key), longest keywords first so "grand-mère" wins over "mère"
KEYWORDS = sorted(
    ((tuple(norm(k).split()), v["key"]) for v in VOCAB for k in v.get("keywords", []) if norm(k).split()),
    key=lambda kv: -len(kv[0]),
)


@app.post("/api/sign-language/translate")
def translate(body: TranslateIn):
    if body.target != "LST":
        raise HTTPException(400, "Only LST is supported")
    words = [w for w in norm(body.text).split() if w]
    matched, used = [], set()
    i = 0
    while i < len(words):
        for toks, key in KEYWORDS:
            n = len(toks)
            if i + n <= len(words) and all(token_matches(words[i + j], toks[j]) for j in range(n)):
                if all(m["key"] != key for m in matched):
                    matched.append({"key": key, "start": i, "end": i + n - 1})
                used.update(range(i, i + n))
                i += n
                break
        else:
            i += 1
    unsupported = [w for i, w in enumerate(words) if i not in used and w not in STOP and len(w) > 2]
    # keyword matching is deterministic, not a neural translation: flagged as demo until a validated model exists
    return {"demo": True, "matched": matched, "unsupported": unsupported}


@app.get("/api/sign-language/vocabulary")
def vocabulary():
    return VOCAB
