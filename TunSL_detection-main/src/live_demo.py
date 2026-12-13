"""
Live webcam test of the TunSL hybrid model (MediaPipe hand landmarks + XGBoost).

Usage (from the TunSL_detection-main folder):
    python src/live_demo.py                # default webcam
    python src/live_demo.py --camera 1     # another camera

Keys: q / Esc = quit, m = toggle mirrored display (detection always runs on the raw frame).
Requires models/hand_landmarker.task, models/sign_language_xgb.json and models/label_mapping.json
(the last two are produced by notebooks/hand_landmark_detection.ipynb).
"""
import argparse
import json
import os
import sys
import time
import unicodedata
from collections import deque

import cv2
import numpy as np
import pandas as pd
import mediapipe as mp
from mediapipe import solutions
from mediapipe.framework.formats import landmark_pb2
from xgboost import XGBClassifier

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hybrid_model import HandLandmarkProcessor, process_detection  # same features as training

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(ROOT, "models")
FEATURE_COLUMNS = ["handedness_0", "handedness_1"] + [f"landmark_{j}" for j in range(126)]


def ascii_text(s: str) -> str:
    """cv2.putText can't draw accents (métro -> metro)."""
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()


def draw_hands(frame_rgb, result):
    for hand in result.hand_landmarks:
        proto = landmark_pb2.NormalizedLandmarkList()
        proto.landmark.extend([landmark_pb2.NormalizedLandmark(x=l.x, y=l.y, z=l.z) for l in hand])
        solutions.drawing_utils.draw_landmarks(
            frame_rgb, proto, solutions.hands.HAND_CONNECTIONS,
            solutions.drawing_styles.get_default_hand_landmarks_style(),
            solutions.drawing_styles.get_default_hand_connections_style())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--model", default=os.path.join(MODELS, "sign_language_xgb.json"))
    ap.add_argument("--labels", default=os.path.join(MODELS, "label_mapping.json"))
    ap.add_argument("--landmarker", default=os.path.join(MODELS, "hand_landmarker.task"))
    ap.add_argument("--smooth", type=int, default=8, help="frames averaged for a stable prediction")
    ap.add_argument("--min-conf", type=float, default=0.40, help="below this, show 'incertain'")
    args = ap.parse_args()

    for p in (args.model, args.labels, args.landmarker):
        if not os.path.exists(p):
            sys.exit(f"Missing file: {p}\nRun notebooks/hand_landmark_detection.ipynb first.")

    with open(args.labels, encoding="utf-8") as f:
        label_to_word = {int(k): v for k, v in json.load(f).items()}

    model = XGBClassifier()
    model.load_model(args.model)
    model.set_params(device="cpu")  # inference on 1 sample: CPU is fastest and always available

    processor = HandLandmarkProcessor(model_path=args.landmarker)

    cap = cv2.VideoCapture(args.camera, cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY)
    if not cap.isOpened():
        sys.exit(f"Cannot open camera {args.camera}")

    history = deque(maxlen=args.smooth)
    mirror = True
    fps_t, fps = time.time(), 0.0
    print("Camera open. q/Esc = quit, m = mirror.")

    while True:
        ok, frame = cap.read()
        if not ok:
            break

        # Detect on the un-mirrored frame: training photos are not mirrored, so flipping
        # before detection would swap left/right hands and change the features.
        rgb = np.ascontiguousarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        result = processor.detect_landmarks(rgb)

        lines = []
        if result.handedness:
            feats = pd.DataFrame([process_detection(result)], columns=FEATURE_COLUMNS)
            history.append(model.predict_proba(feats)[0])
            draw_hands(rgb, result)
        else:
            history.clear()

        frame = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        if mirror:  # display only
            frame = cv2.flip(frame, 1)

        if history:
            probs = np.mean(history, axis=0)
            top = np.argsort(probs)[::-1][:3]
            best = top[0]
            if probs[best] >= args.min_conf:
                lines.append((f"{ascii_text(label_to_word[best])}  {probs[best]:.0%}", (0, 200, 0), 1.2))
            else:
                lines.append(("incertain...", (0, 200, 255), 1.2))
            for i in top[1:]:
                lines.append((f"{ascii_text(label_to_word[i])}  {probs[i]:.0%}", (220, 220, 220), 0.7))
        else:
            lines.append(("Aucune main detectee", (0, 0, 255), 1.0))

        now = time.time()
        fps = 0.9 * fps + 0.1 * (1.0 / max(now - fps_t, 1e-6))
        fps_t = now

        cv2.rectangle(frame, (0, 0), (frame.shape[1], 40 + 35 * len(lines)), (0, 0, 0), -1)
        y = 40
        for text, color, scale in lines:
            cv2.putText(frame, text, (15, y), cv2.FONT_HERSHEY_DUPLEX, scale, color, 2, cv2.LINE_AA)
            y += 35
        cv2.putText(frame, f"{fps:.0f} FPS", (frame.shape[1] - 110, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (200, 200, 200), 1)

        cv2.imshow("TunSL - test camera (q pour quitter)", frame)
        key = cv2.waitKey(1) & 0xFF
        if key in (ord("q"), 27):
            break
        if key == ord("m"):
            mirror = not mirror

    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
