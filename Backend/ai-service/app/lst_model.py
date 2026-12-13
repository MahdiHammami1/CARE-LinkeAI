"""
Tunisian Sign Language (LST) recognizer: MediaPipe hand landmarks + XGBoost.

Model trained in TunSL_detection-main/notebooks/hand_landmark_detection.ipynb on the
"(First ever) Tunisian Sign Language Dataset" (Chakroun & Jerbi, 2023, CC BY 4.0): 57 signs.

The uploaded media is decoded in memory (PyAV / Pillow), never written to disk.
Each sign is a static hand pose: frames are sampled from the clip, classified one by one,
and the probabilities of the frames where a hand is visible are averaged.
"""
from __future__ import annotations

import io
import json
import threading
from pathlib import Path

import numpy as np

FEATURE_COLUMNS = ["handedness_0", "handedness_1"] + [f"landmark_{j}" for j in range(126)]
MAX_FRAMES = 24          # frames classified per clip
MIN_HAND_FRAMES = 2      # below this, the clip is considered "no hand visible"


def features(detection) -> np.ndarray:
    """Same 128-feature layout as training (TunSL_detection-main/src/hybrid_model.py::process_detection)."""
    out: list[float] = []
    hands = detection.handedness
    world = detection.hand_world_landmarks
    if len(hands) > 1:
        out += [h[0].score for h in hands[:2]]
        for hand in world[:2]:
            for lm in hand:
                out += [lm.x, lm.y, lm.z]
    elif len(hands) == 1:
        out += [hands[0][0].score, 0.0]
        for lm in world[0]:
            out += [lm.x, lm.y, lm.z]
        out += [0.0] * 63
    else:
        out = [0.0] * 128
    return np.asarray(out, dtype=np.float64)


def decode_frames(data: bytes, max_frames: int = MAX_FRAMES) -> list[np.ndarray]:
    """Decode a video (webm/mp4/...) or a single image from memory into RGB frames."""
    try:
        import av

        with av.open(io.BytesIO(data)) as container:
            frames = [f.to_ndarray(format="rgb24") for f in container.decode(video=0)]
        if frames:
            if len(frames) > max_frames:
                idx = np.linspace(0, len(frames) - 1, max_frames).round().astype(int)
                frames = [frames[i] for i in idx]
            return frames
    except Exception:
        pass
    from PIL import Image  # not a video: maybe a still image

    try:
        return [np.asarray(Image.open(io.BytesIO(data)).convert("RGB"))]
    except Exception as e:
        raise ValueError("Unsupported media: send a video (webm/mp4) or an image") from e


class LSTRecognizer:
    def __init__(self, model_dir: str | Path, vocab: list[dict]):
        import mediapipe as mp
        import pandas as pd
        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision
        from xgboost import XGBClassifier

        model_dir = Path(model_dir)
        self._mp, self._pd = mp, pd
        self._model = XGBClassifier()
        self._model.load_model(str(model_dir / "sign_language_xgb.json"))
        self._model.set_params(device="cpu")
        labels = json.loads((model_dir / "label_mapping.json").read_text(encoding="utf-8"))
        self._labels = {int(k): v for k, v in labels.items()}

        # model class (dataset folder name) -> vocabulary key
        label_to_key = {v["tsl_label"]: v["key"] for v in vocab if v.get("tsl_label")}
        missing = set(self._labels.values()) - set(label_to_key)
        if missing:
            raise RuntimeError(f"vocabulary.json has no entry for model classes: {sorted(missing)}")
        self._class_keys = [label_to_key[self._labels[i]] for i in range(len(self._labels))]

        options = vision.HandLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(model_dir / "hand_landmarker.task")),
            num_hands=2,
        )
        self._detector = vision.HandLandmarker.create_from_options(options)
        self._lock = threading.Lock()  # MediaPipe detectors are not thread-safe
        self.version = f"tunsl-mediapipe-xgboost-1.0 ({len(self._labels)} signs)"

    def predict(self, video: bytes, language: str) -> list[tuple[str, float]]:
        frames = decode_frames(video)
        rows = []
        with self._lock:
            for rgb in frames:
                img = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
                det = self._detector.detect(img)
                if det.handedness:
                    rows.append(features(det))
        if len(rows) < min(MIN_HAND_FRAMES, len(frames)):
            return []  # no hand visible: the API answers "nothing recognised"
        probs = self._model.predict_proba(self._pd.DataFrame(rows, columns=FEATURE_COLUMNS)).mean(axis=0)
        order = np.argsort(probs)[::-1]
        return [(self._class_keys[i], float(probs[i])) for i in order[:5]]
