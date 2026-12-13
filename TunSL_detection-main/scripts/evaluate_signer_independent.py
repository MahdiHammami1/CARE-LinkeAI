"""
Honest evaluation of the TunSL landmark + XGBoost model.

The dataset images are frames extracted from videos: consecutive frames are near-duplicates
and the signer is not recorded in the file names. A random split (as in the notebook, done
after augmentation) therefore puts near-identical frames in train and validation and
overstates accuracy.

Here, on the ORIGINAL images only (no augmentation):
  A. random stratified split            -> comparable to the notebook figure
  B. grouped split by recording session -> sessions are found by clustering image appearance
     (background, clothing, lighting), a proxy for "signer the model has never seen".

Landmarks are cached in outputs/landmarks_original.npz.

Usage: python scripts/evaluate_signer_independent.py --dataset "<...>/Data" [--sessions 7]
"""
import argparse
import glob
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TUNSL = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(TUNSL, "src"))
CACHE = os.path.join(TUNSL, "outputs", "landmarks_original.npz")
COLS = ["handedness_0", "handedness_1"] + [f"landmark_{j}" for j in range(126)]


def extract(dataset):
    from hybrid_model import HandLandmarkProcessor, process_detection
    from features_v2 import features_v2

    labels = json.load(open(os.path.join(TUNSL, "models", "label_mapping.json"), encoding="utf-8"))
    word_to_id = {w: int(i) for i, w in labels.items()}
    proc = HandLandmarkProcessor(model_path=os.path.join(TUNSL, "models", "hand_landmarker.task"))
    X, X2, y, thumbs, paths = [], [], [], [], []
    files = sorted(glob.glob(os.path.join(dataset, "*", "*", "*.jpg")))
    for n, f in enumerate(files):
        word = os.path.basename(os.path.dirname(f))
        im = Image.open(f).convert("RGB")
        det = proc.detect_landmarks(np.ascontiguousarray(np.asarray(im)))
        X.append(process_detection(det))
        X2.append(features_v2(det))
        y.append(word_to_id[word])
        thumbs.append(np.asarray(im.resize((16, 16)), dtype=np.float32).ravel() / 255.0)
        paths.append(os.path.relpath(f, dataset))
        if n % 500 == 0:
            print(f"  landmarks {n}/{len(files)}", flush=True)
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    np.savez_compressed(CACHE, X=np.array(X), X2=np.array(X2), y=np.array(y), thumbs=np.array(thumbs), paths=np.array(paths))


def make_model(n_classes):
    from xgboost import XGBClassifier

    # same hyper-parameters as the notebook
    return XGBClassifier(n_estimators=256, max_depth=7, learning_rate=0.1, subsample=0.8, colsample_bytree=0.8,
                         objective="multi:softprob", num_class=n_classes, reg_lambda=2.0, reg_alpha=2.0,
                         tree_method="hist", device="cuda")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--sessions", type=int, default=7, help="number of appearance clusters (7 signers in the paper)")
    ap.add_argument("--features", choices=["v1", "v2"], default="v1", help="v1 = notebook features, v2 = src/features_v2.py")
    args = ap.parse_args()

    if not os.path.exists(CACHE) or "X2" not in np.load(CACHE).files:
        print("Extracting landmarks from the original images (one-time)...")
        extract(args.dataset)
    d = np.load(CACHE)
    X1, y, thumbs = d["X"], d["y"], d["thumbs"]
    keep = X1[:, :2].sum(axis=1) != 0  # same rule as the notebook: drop images without a detected hand
    X = (X1 if args.features == "v1" else d["X2"])[keep]
    y, thumbs = y[keep], thumbs[keep]
    global COLS
    COLS = [f"f{i}" for i in range(X.shape[1])]
    print(f"features {args.features}: {X.shape[1]} values per image")
    n_classes = int(y.max()) + 1
    print(f"{len(y)} images with a hand, {n_classes} classes")

    import pandas as pd
    from sklearn.cluster import KMeans
    from sklearn.metrics import accuracy_score, f1_score
    from sklearn.model_selection import GroupKFold, train_test_split

    # A. random split
    Xtr, Xva, ytr, yva = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)
    m = make_model(n_classes).fit(pd.DataFrame(Xtr, columns=COLS), ytr)
    acc_a = accuracy_score(yva, m.predict(pd.DataFrame(Xva, columns=COLS)))
    print(f"\nA. random split (original images):           accuracy {acc_a:.3f}")

    # B. grouped by recording session (appearance clusters)
    groups = KMeans(n_clusters=args.sessions, n_init=10, random_state=0).fit_predict(thumbs)
    all_true, all_pred, seen_mask = [], [], []
    for k, (tr, va) in enumerate(GroupKFold(n_splits=args.sessions).split(X, y, groups)):
        # a sign recorded in a single session has no training example in its fold:
        # re-encode the classes present in training; unseen signs count as errors
        train_classes = np.unique(y[tr])
        enc = {c: i for i, c in enumerate(train_classes)}
        m = make_model(len(train_classes)).fit(pd.DataFrame(X[tr], columns=COLS), np.array([enc[c] for c in y[tr]]))
        pred = train_classes[m.predict(pd.DataFrame(X[va], columns=COLS)).astype(int)]
        seen = np.isin(y[va], train_classes)
        all_true += list(y[va]); all_pred += list(pred); seen_mask += list(seen)
        acc_seen = accuracy_score(y[va][seen], pred[seen]) if seen.any() else float("nan")
        print(f"   held-out session {k}: {len(va):4d} images, {len(set(y[va])):2d} signs "
              f"({(~seen).sum():3d} images of signs absent from training) | accuracy {accuracy_score(y[va], pred):.3f}, "
              f"on known signs {acc_seen:.3f}")
    t, p, s = np.array(all_true), np.array(all_pred), np.array(seen_mask)
    acc_b, acc_b_seen = accuracy_score(t, p), accuracy_score(t[s], p[s])
    print(f"B. unseen recording session: accuracy {acc_b:.3f} | on signs the model was trained on {acc_b_seen:.3f} "
          f"| macro-F1 {f1_score(t, p, average='macro'):.3f}")

    out = {"random_split_accuracy": round(float(acc_a), 4),
           "unseen_session_accuracy": round(float(acc_b), 4),
           "unseen_session_accuracy_known_signs": round(float(acc_b_seen), 4),
           "unseen_session_macro_f1": round(float(f1_score(t, p, average="macro")), 4),
           "images": int(len(y)), "sessions": args.sessions, "features": args.features}
    path = os.path.join(TUNSL, "outputs", f"evaluation_{args.features}.json")
    with open(path, "w") as f:
        json.dump(out, f, indent=1)
    print(f"saved {os.path.relpath(path, TUNSL)}")


if __name__ == "__main__":
    main()
