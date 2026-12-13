import tensorflow as tf
from keras.applications import ResNet50, resnet50
import numpy as np
import matplotlib.pyplot as plt


def create_resnet50_model(num_classes, input_shape=(224, 224, 3)):
    # Load pretrained ResNet50
    base_model = ResNet50(
        weights='imagenet',
        include_top=False,
        input_shape=input_shape,
        pooling='max'
    )

    # Freeze ResNet50 layers initially
    base_model.trainable = False

    # Create custom model
    inputs = tf.keras.Input(shape=input_shape)

    # Preprocess inputs for ResNet50 (expects values in [0, 255])
    preprocessed = resnet50.preprocess_input(inputs * 255.0)

    # Pass through ResNet50 backbone
    features = base_model(preprocessed, training=False)

    # Add custom classification head
    x = tf.keras.layers.Dropout(0.3, name='dropout_1')(features)
    x = tf.keras.layers.Dense(512, activation='relu', name='dense_1')(x)
    x = tf.keras.layers.BatchNormalization(name='bn_1')(x)
    x = tf.keras.layers.Dropout(0.2, name='dropout_2')(x)
    x = tf.keras.layers.Dense(256, activation='relu', name='dense_2')(x)
    x = tf.keras.layers.BatchNormalization(name='bn_2')(x)
    x = tf.keras.layers.Dropout(0.1, name='dropout_3')(x)

    # Final classification layer
    outputs = tf.keras.layers.Dense(
        num_classes, 
        activation='softmax', 
        name='classification_head'
    )(x)

    # Create the model
    model = tf.keras.Model(inputs=inputs, outputs=outputs, name='ResNet50_TSL_Classifier')
    
    return model


def compile_resnet_model(model, learning_rate=1e-3):
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=learning_rate),
        loss='sparse_categorical_crossentropy',
        metrics=['accuracy']
    )


def create_resnet_callbacks(checkpoint_path='./kaggle/output/best_resnet_tsl_model.weights.h5'):
    callbacks = [
        tf.keras.callbacks.EarlyStopping(
            monitor='val_accuracy',
            patience=7,
            restore_best_weights=True,
            verbose=1
        ),
        tf.keras.callbacks.ReduceLROnPlateau(
            monitor='val_loss',
            factor=0.5,
            patience=3,
            min_lr=1e-7,
            verbose=1
        ),
        tf.keras.callbacks.ModelCheckpoint(
            checkpoint_path,
            monitor='val_accuracy',
            save_best_only=True,
            verbose=1,
            save_weights_only=True
        )
    ]
    return callbacks


def train_resnet_model(model, train_ds, val_ds, epochs=20, callbacks=None):
    if callbacks is None:
        callbacks = create_resnet_callbacks()
    
    history = model.fit(
        train_ds,
        validation_data=val_ds,
        epochs=epochs,
        callbacks=callbacks,
        verbose=1
    )
    
    return history


def predict_single_image(model, image_path, label_to_word, img_height=224, img_width=224):
    # Load and preprocess the image
    image = tf.io.read_file(image_path)
    image = tf.image.decode_jpeg(image, channels=3)
    image = tf.image.resize(image, [img_height, img_width])
    image = tf.cast(image, tf.float32) / 255.0
    
    # Add batch dimension
    image = tf.expand_dims(image, axis=0)
    
    # Make prediction
    predictions = model.predict(image, verbose=0)
    predicted_class_idx = np.argmax(predictions[0])
    confidence = np.max(predictions[0])
    
    # Get predicted word
    predicted_word = label_to_word[predicted_class_idx]
    
    # Get top 3 predictions
    top_3_indices = np.argsort(predictions[0])[-3:][::-1]
    top_3_predictions = [(label_to_word[idx], predictions[0][idx]) for idx in top_3_indices]
    
    results = {
        'predicted_class': predicted_word,
        'confidence': float(confidence),
        'class_index': int(predicted_class_idx),
        'top_3_predictions': top_3_predictions,
        'all_probabilities': predictions[0].tolist()
    }
    
    return results


def predict_image_array(model, image_array, label_to_word):
    # Ensure image is in the right format
    if image_array.dtype != np.float32:
        image_array = image_array.astype(np.float32) / 255.0
    
    # Resize if needed
    if image_array.shape[:2] != (224, 224):
        image_array = tf.image.resize(image_array, [224, 224]).numpy()
    
    # Add batch dimension
    image_batch = np.expand_dims(image_array, axis=0)
    
    # Make prediction
    predictions = model.predict(image_batch, verbose=0)
    predicted_class_idx = np.argmax(predictions[0])
    confidence = np.max(predictions[0])
    
    # Get predicted word
    predicted_word = label_to_word[predicted_class_idx]
    
    # Get top 3 predictions
    top_3_indices = np.argsort(predictions[0])[-3:][::-1]
    top_3_predictions = [(label_to_word[idx], predictions[0][idx]) for idx in top_3_indices]
    
    results = {
        'predicted_class': predicted_word,
        'confidence': float(confidence),
        'class_index': int(predicted_class_idx),
        'top_3_predictions': top_3_predictions,
        'all_probabilities': predictions[0].tolist()
    }
    
    return results


def visualize_prediction_with_image(model, image_path, label_to_word, true_label=None):
    # Get prediction
    results = predict_single_image(model, image_path, label_to_word)
    
    # Load and display image
    image = tf.io.read_file(image_path)
    image = tf.image.decode_jpeg(image, channels=3)
    image = tf.image.resize(image, [224, 224])
    image = tf.cast(image, tf.float32) / 255.0
    
    plt.figure(figsize=(8, 6))
    plt.imshow(image)
    
    # Create title
    title = f"Predicted: {results['predicted_class']} (Conf: {results['confidence']:.3f})"
    if true_label:
        color = 'green' if results['predicted_class'] == true_label else 'red'
        title = f"True: {true_label}\n" + title
        plt.title(title, color=color, fontsize=12)
    else:
        plt.title(title, fontsize=12)
    
    plt.axis('off')
    
    # Print top 3 predictions
    print("Top 3 Predictions:")
    for i, (word, prob) in enumerate(results['top_3_predictions'], 1):
        print(f"{i}. {word}: {prob:.4f}")
    
    plt.show()


def get_model_info(model):
    model.summary()
    
    print(f"\nTotal parameters: {model.count_params():,}")
    trainable_params = sum([tf.size(w).numpy() for w in model.trainable_weights])
    print(f"Trainable parameters: {trainable_params:,}")


def build_complete_resnet_model(num_classes, input_shape=(224, 224, 3), learning_rate=1e-3):
    model = create_resnet50_model(num_classes, input_shape)
    compile_resnet_model(model, learning_rate)
    get_model_info(model)
    
    return model