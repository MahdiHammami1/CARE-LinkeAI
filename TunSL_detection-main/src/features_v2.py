"""
Signer-invariant hand features (v2) for TunSL.

Fixes two problems of the v1 features (src/hybrid_model.py::process_detection):
  1. hand order: v1 stores hands in MediaPipe's output order, which is not stable; v2 puts
     each hand in a fixed slot by its handedness label (Right slot, Left slot).
  2. hand size: v1 uses raw world coordinates (metres); v2 centres every hand on its wrist and
     divides by palm size, and adds finger joint angles, which do not depend on morphology.
Plus the position of the left hand relative to the right one (image coordinates, palm units).

Layout (per hand slot, Right then Left): present flag (1) + normalised 21x3 coords (63)
+ 15 joint angles (15) + 5 fingertip-to-wrist distances (5) = 84; two slots = 168; + 3 inter-hand = 171.
"""
import numpy as np

N_FEATURES = 171
FEATURE_NAMES = [f"f{i}" for i in range(N_FEATURES)]

# landmark indices: 0 wrist; thumb 1-4, index 5-8, middle 9-12, ring 13-16, pinky 17-20
FINGERS = [(1, 2, 3, 4), (5, 6, 7, 8), (9, 10, 11, 12), (13, 14, 15, 16), (17, 18, 19, 20)]
TIPS = [4, 8, 12, 16, 20]


def _angle(a, b, c):
    v1, v2 = a - b, c - b
    cos = np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-9)
    return float(np.arccos(np.clip(cos, -1.0, 1.0)))


def hand_features(world: np.ndarray) -> np.ndarray:
    """world: (21, 3) world landmarks of one hand -> 83 values."""
    centred = world - world[0]
    palm = np.linalg.norm(centred[9]) + 1e-9  # wrist -> middle-finger MCP
    norm = centred / palm
    angles = []
    for f in FINGERS:
        pts = [world[0]] + [world[i] for i in f]  # wrist, mcp, pip, dip, tip
        angles += [_angle(pts[j - 1], pts[j], pts[j + 1]) for j in range(1, 4)]
    tips = [np.linalg.norm(norm[t]) for t in TIPS]
    return np.concatenate([norm.ravel(), angles, tips])


def features_v2(detection) -> np.ndarray:
    """MediaPipe HandLandmarkerResult -> 171 features (zeros for a missing hand)."""
    slots = {"Right": None, "Left": None}
    image_wrist, image_palm = {}, {}
    for i, h in enumerate(detection.handedness):
        label = h[0].category_name
        if label in slots and slots[label] is None:
            slots[label] = np.array([[l.x, l.y, l.z] for l in detection.hand_world_landmarks[i]])
            img = np.array([[l.x, l.y] for l in detection.hand_landmarks[i]])
            image_wrist[label] = img[0]
            image_palm[label] = np.linalg.norm(img[9] - img[0]) + 1e-9
    out = []
    for label in ("Right", "Left"):
        if slots[label] is None:
            out += [0.0] * 84
        else:
            out += [1.0] + list(hand_features(slots[label]))
    if slots["Right"] is not None and slots["Left"] is not None:
        rel = (image_wrist["Left"] - image_wrist["Right"]) / image_palm["Right"]
        out += [float(rel[0]), float(rel[1]), float(np.linalg.norm(rel))]
    else:
        out += [0.0, 0.0, 0.0]
    return np.asarray(out, dtype=np.float64)
