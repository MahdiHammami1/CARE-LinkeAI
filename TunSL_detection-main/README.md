# Tunisian Sign Language (TSL) Detection

A machine learning project for recognizing Tunisian Sign Language using computer vision and deep learning techniques. This project implements a hybrid approach combining ResNet-based image classification with MediaPipe hand landmark detection and XGBoost classification to address domain generalization challenges.

## Project Overview

This project tackles the recognition of Tunisian Sign Language (TunSL) using two different approaches:

1. **ResNet50-based Image Classification**: A traditional deep learning approach using transfer learning
2. **Hybrid Hand Landmark Detection + XGBoost**: A novel approach using MediaPipe for hand landmark extraction and XGBoost for classification

The hybrid approach was developed to address the domain generalization problem encountered with the ResNet model, which tends to overfit to environmental factors (backgrounds, clothing, lighting) rather than focusing on actual hand gestures.

## Dataset

This project uses the [**(First ever) Tunisian Sign Language Dataset**](https://www.kaggle.com/datasets/warcoder/tunisian-sign-language-dataset) by Chakroun, Wassim; Jerbi, Rihab (2023), available under [Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).

## Methodology

### Approach 1: ResNet50 Transfer Learning

The initial approach used a pre-trained ResNet50 model with custom classification layers:

**Architecture:**
- Pre-trained ResNet50 backbone (frozen initially)
- Custom classification head with dropout layers
- Batch normalization for improved training stability
- Data augmentation (rotation, translation, contrast, brightness, hue)

**Results:**
- High validation accuracy on same-distribution data
- Potential overfitting to environmental factors rather than hand gestures

### Approach 2: Hybrid Hand Landmark Detection + XGBoost

To address the domain generalization problem, we developed a hybrid approach:

**Pipeline:**
1. **Hand Landmark Extraction**: MediaPipe Hand Landmarker detects 21 key points per hand
2. **Feature Engineering**: Extract world coordinates (x, y, z) for up to 2 hands + handedness scores
3. **XGBoost Classification**: Train gradient boosting classifier on landmark features

**Advantages:**
- **Domain Invariant**: Focuses on hand pose rather than visual appearance
- **Robust to Environmental Changes**: Unaffected by backgrounds, lighting, clothing
- **Efficient**: Faster inference compared to deep neural networks
- **Interpretable**: Clear understanding of which hand landmarks contribute to predictions

## Honest evaluation (read before quoting an accuracy)

The notebook reports ~90% validation accuracy, but it splits train/validation **after** augmentation,
and the dataset images are frames extracted from videos: near-identical frames of the same signer end up
on both sides. `scripts/evaluate_signer_independent.py` measures accuracy on the original images when a
whole recording session (signer, background, clothing; found by clustering image appearance, since the
signer is not recorded in the file names) is held out:

| Split | Accuracy |
|---|---|
| Random split of original images | 87% |
| **Unseen recording session (7-fold grouped)** | **19%** (22% on signs the model was trained on) |

Chance level is 1.8% (57 signs). Signer-invariant features (`src/features_v2.py`: hands ordered by
handedness label, palm-size normalisation, joint angles) did not help (18%). The limit is the data: each
sign is performed by only 1 to 3 people. **Expect low accuracy on a new person**; recognising signers
reliably needs recordings from many more signers.

## Attribution & License

**Dataset Citation:**
```
Chakroun, Wassim; Jerbi, Rihab (2023), "(First ever) Tunisian Sign Language Dataset", 
Mendeley Data, V1, doi: 10.17632/fbjjgzgv7f.1
```

**Changes Made to Original Dataset:**
- Applied data augmentation techniques (rotation, translation, contrast adjustment)
- Converted images to MediaPipe-compatible format
- Generated hand landmark annotations
- Created train/validation splits