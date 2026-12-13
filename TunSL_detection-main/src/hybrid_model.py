import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
from mediapipe import solutions
from mediapipe.framework.formats import landmark_pb2
import numpy as np
import cv2
from xgboost import XGBClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, accuracy_score
import os


class HandLandmarkProcessor:
    """Hand landmark detection and processing pipeline using MediaPipe"""
    
    def __init__(self, model_path='../kaggle/output/hand_landmarker.task'):
        self.model_path = model_path
        self.detector = None
        self._initialize_detector()
    
    def _initialize_detector(self):
        """Initialize MediaPipe hand landmarker"""
        if not os.path.exists(self.model_path):
            raise FileNotFoundError(f"Hand landmarker model not found at {self.model_path}")
        
        base_options = python.BaseOptions(model_asset_path=self.model_path)
        options = vision.HandLandmarkerOptions(
            base_options=base_options,
            num_hands=2
            )
        self.detector = vision.HandLandmarker.create_from_options(options)
    
    def detect_landmarks(self, image_path_or_array):
        """
        Detect hand landmarks from image path or numpy array
        
        Args:
            image_path_or_array: Path to image file or numpy array
            
        Returns:
            MediaPipe detection result
        """
        if isinstance(image_path_or_array, str):
            # Load from file path
            mp_image = mp.Image.create_from_file(image_path_or_array)
        else:
            # Handle numpy array
            if isinstance(image_path_or_array, np.ndarray):
                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=image_path_or_array)
            else:
                raise ValueError("Input must be file path or numpy array")
        
        detection_result = self.detector.detect(mp_image)
        return detection_result


def process_detection(detection_result):
    """
    Process MediaPipe detection result into feature vector
    
    Args:
        detection_result: MediaPipe detection result
        
    Returns:
        numpy array with 128 features (2 handedness + 126 landmark coordinates)
    """
    detector_output = []
    handedness = detection_result.handedness
    world_landmarks = detection_result.hand_world_landmarks
    if len(handedness) > 1:
        for hand in handedness:
            detector_output.append(hand[0].score)

        for hand_world_landmarks in world_landmarks:
            for landmark in hand_world_landmarks:
                detector_output.append(landmark.x)
                detector_output.append(landmark.y)
                detector_output.append(landmark.z)

    elif len(handedness) == 1:
        detector_output.append(handedness[0][0].score)
        detector_output.append(0.0)  # Placeholder for second hand score

        for landmark in world_landmarks[0]:
                detector_output.append(landmark.x)
                detector_output.append(landmark.y)
                detector_output.append(landmark.z)
        for _ in range(21):  # Placeholder for second hand landmarks and world_handmarks
            detector_output.append(0.0)  # x
            detector_output.append(0.0)  # y
            detector_output.append(0.0)  # z

    else:
        for _ in range(128):  # Placeholder for 2 handedness + (x,y,z)*21*2 landmarks
            detector_output.append(0.0)

    return np.array(detector_output, dtype=np.float64)


def create_landmark_dataset(image_paths, labels, processor):
    """
    Create landmark dataset from image paths and labels
    
    Args:
        image_paths: List of image file paths
        labels: List of corresponding labels
        processor: HandLandmarkProcessor instance
        
    Returns:
        X: Feature matrix (num_samples, 128)
        y: Label array (num_samples,)
        valid_indices: Indices of successfully processed images
    """
    features = []
    valid_labels = []
    valid_indices = []
    
    for idx, (image_path, label) in enumerate(zip(image_paths, labels)):
        try:
            detection_result = processor.detect_landmarks(image_path)
            feature_vector = process_detection(detection_result)
            
            features.append(feature_vector)
            valid_labels.append(label)
            valid_indices.append(idx)
            
        except Exception as e:
            continue  # Skip failed images
    
    X = np.array(features, dtype=np.float64)
    y = np.array(valid_labels, dtype=np.int32)
    
    return X, y, valid_indices


def create_xgboost_model(num_classes, **kwargs):
    """
    Create XGBoost classifier with default parameters
    
    Args:
        num_classes: Number of classes for classification
        **kwargs: Additional XGBoost parameters
        
    Returns:
        XGBClassifier instance
    """
    default_params = {
        'n_estimators': 300,
        'max_depth': 6,
        'learning_rate': 0.05,
        'subsample': 0.8,
        'colsample_bytree': 0.8,
        'objective': 'multi:softmax',
        'num_class': num_classes,
        'reg_lambda': 1.0,
        'random_state': 42
    }
    
    # Update with any provided kwargs
    default_params.update(kwargs)
    
    model = XGBClassifier(**default_params)
    return model


def train_hybrid_model(X_train, y_train, X_val, y_val, num_classes, **kwargs):
    """
    Train XGBoost model on landmark features
    
    Args:
        X_train: Training features
        y_train: Training labels
        X_val: Validation features
        y_val: Validation labels
        num_classes: Number of classes
        **kwargs: Additional XGBoost parameters
        
    Returns:
        Trained XGBoost model
    """
    model = create_xgboost_model(num_classes, **kwargs)
    
    # Train the model
    model.fit(X_train, y_train)
    
    # Evaluate on validation set
    y_pred = model.predict(X_val)
    val_accuracy = accuracy_score(y_val, y_pred)
    
    return model, val_accuracy


def save_hybrid_model(model, processor, filepath="../kaggle/output/sign_language_xgb.json"):
    """
    Save the trained hybrid model
    
    Args:
        model: Trained XGBoost model
        processor: HandLandmarkProcessor instance
        filepath: Path to save the model
    """
    model.save_model(filepath)


def load_hybrid_model(filepath="../kaggle/output/sign_language_xgb.json", landmark_model_path='../kaggle/output/hand_landmarker.task'):
    """
    Load the trained hybrid model
    
    Args:
        filepath: Path to the saved model
        landmark_model_path: Path to MediaPipe hand landmarker model
        
    Returns:
        Tuple of (XGBoost model, HandLandmarkProcessor)
    """
    xgb_model = XGBClassifier()
    xgb_model.load_model(filepath)
    
    # Initialize processor
    processor = HandLandmarkProcessor(
        model_path=landmark_model_path
    )
    
    return xgb_model, processor


def predict_single_image(image_path_or_array, model_path='./kaggle/output/hybrid_model.pkl', 
                        landmark_model_path='hand_landmarker.task', label_to_word=None):
    """
    Predict sign language for a single image using the hybrid approach
    
    Args:
        image_path_or_array: Path to image file or numpy array
        model_path: Path to saved hybrid model
        landmark_model_path: Path to MediaPipe hand landmarker model
        label_to_word: Dictionary mapping class indices to word labels
        
    Returns:
        Dictionary with prediction results
    """
    # Load the model and processor
    xgb_model, processor = load_hybrid_model(model_path, landmark_model_path)
    
    try:
        # Detect landmarks
        detection_result = processor.detect_landmarks(image_path_or_array)
        
        # Process landmarks into feature vector
        feature_vector = process_detection(detection_result)
        
        # Reshape for prediction (model expects 2D array)
        features = feature_vector.reshape(1, -1)
        
        # Make prediction
        predicted_class_idx = xgb_model.predict(features)[0]
        
        # Get prediction probabilities if available
        try:
            probabilities = xgb_model.predict_proba(features)[0]
            confidence = float(np.max(probabilities))
            
            # Get top 3 predictions
            top_3_indices = np.argsort(probabilities)[-3:][::-1]
            if label_to_word:
                top_3_predictions = [(label_to_word[idx], float(probabilities[idx])) for idx in top_3_indices]
            else:
                top_3_predictions = [(int(idx), float(probabilities[idx])) for idx in top_3_indices]
                
        except:
            # Fallback if predict_proba not available
            confidence = 1.0
            if label_to_word:
                top_3_predictions = [(label_to_word[predicted_class_idx], 1.0)]
            else:
                top_3_predictions = [(int(predicted_class_idx), 1.0)]
        
        # Get predicted word
        if label_to_word:
            predicted_word = label_to_word[predicted_class_idx]
        else:
            predicted_word = str(predicted_class_idx)
        
        results = {
            'predicted_class': predicted_word,
            'confidence': confidence,
            'class_index': int(predicted_class_idx),
            'top_3_predictions': top_3_predictions,
            'num_hands_detected': len(detection_result.hand_landmarks) if detection_result.hand_landmarks else 0,
            'hand_landmarks_available': len(detection_result.hand_landmarks) > 0 if detection_result.hand_landmarks else False
        }
        
        return results
        
    except Exception as e:
        return {
            'error': str(e),
            'predicted_class': 'unknown',
            'confidence': 0.0,
            'class_index': -1,
            'top_3_predictions': [],
            'num_hands_detected': 0,
            'hand_landmarks_available': False
        }

def evaluate_hybrid_model(X_test, y_test, model_path='./kaggle/output/hybrid_model.pkl', 
                         landmark_model_path='hand_landmarker.task'):
    """
    Evaluate the hybrid model on test data
    
    Args:
        X_test: Test features
        y_test: Test labels
        model_path: Path to saved hybrid model
        landmark_model_path: Path to MediaPipe hand landmarker model
        
    Returns:
        Dictionary with evaluation metrics
    """
    # Load model
    xgb_model, _ = load_hybrid_model(model_path, landmark_model_path)
    
    # Make predictions
    y_pred = xgb_model.predict(X_test)
    
    # Calculate metrics
    accuracy = accuracy_score(y_test, y_pred)
    
    results = {
        'accuracy': accuracy,
        'classification_report': classification_report(y_test, y_pred, output_dict=True),
        'num_samples': len(y_test),
        'correct_predictions': int(np.sum(y_test == y_pred)),
        'wrong_predictions': int(np.sum(y_test != y_pred))
    }
    
    return results

# Visualization functions (optional, can be moved to separate utils file)
def draw_landmarks_on_image(rgb_image, detection_result):
    """
    Draw hand landmarks on image for visualization
    
    Args:
        rgb_image: RGB image as numpy array
        detection_result: MediaPipe detection result
        
    Returns:
        Annotated image
    """
    hand_landmarks_list = detection_result.hand_landmarks
    handedness_list = detection_result.handedness
    annotated_image = np.copy(rgb_image)
    
    if not hand_landmarks_list:
        return annotated_image
    
    # Constants for drawing
    MARGIN = 10
    FONT_SIZE = 1
    FONT_THICKNESS = 1
    HANDEDNESS_TEXT_COLOR = (88, 205, 54)
    
    # Loop through detected hands
    for idx in range(len(hand_landmarks_list)):
        hand_landmarks = hand_landmarks_list[idx]
        handedness = handedness_list[idx]
        
        # Draw landmarks
        hand_landmarks_proto = landmark_pb2.NormalizedLandmarkList()
        hand_landmarks_proto.landmark.extend([
            landmark_pb2.NormalizedLandmark(x=landmark.x, y=landmark.y, z=landmark.z) 
            for landmark in hand_landmarks
        ])
        
        solutions.drawing_utils.draw_landmarks(
            annotated_image,
            hand_landmarks_proto,
            solutions.hands.HAND_CONNECTIONS,
            solutions.drawing_styles.get_default_hand_landmarks_style(),
            solutions.drawing_styles.get_default_hand_connections_style()
        )
        
        # Add handedness text
        height, width, _ = annotated_image.shape
        x_coordinates = [landmark.x for landmark in hand_landmarks]
        y_coordinates = [landmark.y for landmark in hand_landmarks]
        text_x = int(min(x_coordinates) * width)
        text_y = int(min(y_coordinates) * height) - MARGIN
        
        cv2.putText(annotated_image, f"{handedness[0].category_name}",
                   (text_x, text_y), cv2.FONT_HERSHEY_DUPLEX,
                   FONT_SIZE, HANDEDNESS_TEXT_COLOR, FONT_THICKNESS, cv2.LINE_AA)
    
    return annotated_image