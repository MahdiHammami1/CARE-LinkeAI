import os
import glob
import pandas as pd
import tensorflow as tf
from sklearn.model_selection import train_test_split


def load_dataset_from_directory(base_path):
    """
    Load dataset from directory structure and create a DataFrame with image paths and labels.
    
    Args:
        base_path (str): Path to the dataset directory
        
    Returns:
        tuple: (DataFrame with image info, word_to_label dict, label_to_word dict)
    """
    data_list = []
    
    for domain in os.listdir(base_path):
        domain_path = os.path.join(base_path, domain)
        if os.path.isdir(domain_path):
            
            for word in os.listdir(domain_path):
                word_path = os.path.join(domain_path, word)
                if os.path.isdir(word_path):
                    
                    images = glob.glob(os.path.join(word_path, '*.jpg'))
                    for img_path in images:
                        data_list.append({
                            'image_path': img_path,
                            'word': word,
                            'domain': domain,
                            'label_encoded': None
                        })

    df = pd.DataFrame(data_list)
    
    # Create label encoding
    unique_words = df['word'].unique()
    word_to_label = {word: idx for idx, word in enumerate(unique_words)}
    label_to_word = {idx: word for word, idx in word_to_label.items()}
    df['label_encoded'] = df['word'].map(word_to_label)
    
    return df, word_to_label, label_to_word


def preprocess_image(image_path, label, img_height=224, img_width=224):
    """
    Preprocess a single image for training.
    
    Args:
        image_path (str): Path to the image file
        label (int): Encoded label for the image
        img_height (int): Target height for resizing
        img_width (int): Target width for resizing
        
    Returns:
        tuple: (preprocessed image tensor, label)
    """
    image = tf.io.read_file(image_path)
    image = tf.image.decode_jpeg(image, channels=3)
    image = tf.image.resize(image, [img_height, img_width])
    image = tf.cast(image, tf.float32) / 255.0
    return image, label


def create_train_val_split(df, test_size=0.15, random_state=42):
    """
    Split the dataset into training and validation sets.
    
    Args:
        df (DataFrame): Dataset DataFrame
        test_size (float): Proportion of the dataset to include in the validation split
        random_state (int): Random state for reproducibility
        
    Returns:
        tuple: (train_df, val_df)
    """
    train_df, val_df = train_test_split(df, test_size=test_size, stratify=df['word'], random_state=random_state)
    return train_df, val_df


def create_tensorflow_datasets(train_df, val_df, batch_size=32, img_height=224, img_width=224):
    """
    Create TensorFlow datasets from DataFrames.
    
    Args:
        train_df (DataFrame): Training DataFrame
        val_df (DataFrame): Validation DataFrame
        batch_size (int): Batch size for the datasets
        img_height (int): Target height for image preprocessing
        img_width (int): Target width for image preprocessing
        
    Returns:
        tuple: (train_ds, val_ds)
    """
    # Create datasets
    train_ds = tf.data.Dataset.from_tensor_slices((
        train_df['image_path'].values,
        train_df['label_encoded'].values
    ))

    val_ds = tf.data.Dataset.from_tensor_slices((
        val_df['image_path'].values,
        val_df['label_encoded'].values
    ))

    # Preprocess and batch
    preprocess_fn = lambda path, label: preprocess_image(path, label, img_height, img_width)
    train_ds = train_ds.map(preprocess_fn).batch(batch_size).prefetch(tf.data.AUTOTUNE)
    val_ds = val_ds.map(preprocess_fn).batch(batch_size).prefetch(tf.data.AUTOTUNE)
    
    return train_ds, val_ds


def create_augmentation_layer():
    """
    Create a data augmentation pipeline using Keras Sequential layers.
    
    This function defines a series of random image transformations that will be applied
    during training to increase dataset diversity and improve model generalization.
    The augmentations include contrast adjustment, brightness variation, rotation, and hue changes.
    
    Returns:
        tf.keras.Sequential: A sequential model containing augmentation layers
    """
    augmentation = tf.keras.Sequential([
        tf.keras.layers.RandomContrast(0.9),
        tf.keras.layers.RandomBrightness(0.3, value_range=[0.0, 1.0]),
        tf.keras.layers.RandomRotation(0.05, fill_mode='constant'),
        tf.keras.layers.RandomHue(0.5, value_range=[0.0, 1.0])
    ], name="data_augmentation")
    
    return augmentation

def create_multiple_augmentations(dataset, num_augmentations=3):
    """
    Create multiple augmented versions of the dataset and concatenate them.
    
    This function takes an unbatched dataset and applies different random augmentations
    to create multiple variations of each image. The original dataset is preserved
    and concatenated with the augmented versions to increase the total dataset size.
    
    Args:
        dataset (tf.data.Dataset): Unbatched TensorFlow dataset
        num_augmentations (int): Number of augmented versions to create per image
        
    Returns:
        tf.data.Dataset: Dataset containing original + augmented images
    """
    augmented_datasets = []
    
    for i in range(num_augmentations):
        # Create NEW augmentation layer for each iteration to avoid conflicts
        augmentation_layer = create_augmentation_layer()
        
        # Apply augmentation to dataset (handle batch dimension properly)
        aug_ds = dataset.map(
            lambda image, label: (
                augmentation_layer(tf.expand_dims(image, 0), training=True)[0], 
                label
            ),
            num_parallel_calls=tf.data.AUTOTUNE
        )
        augmented_datasets.append(aug_ds)
    
    # Concatenate original + all augmented versions
    final_dataset = dataset  # Start with original
    for ds in augmented_datasets:
        final_dataset = final_dataset.concatenate(ds)
    
    return final_dataset

def create_or_load_augmented_dataset(train_ds, augmented_data_path, batch_size=32):
    """
    Create augmented dataset or load from cache if it already exists.
    
    This function implements caching for augmented datasets to avoid recomputing
    expensive augmentation operations on subsequent runs. If a cached version exists,
    it loads and returns it. Otherwise, it creates new augmented data, saves it for
    future use, and returns the augmented dataset.
    
    Args:
        train_ds (tf.data.Dataset): Original training dataset
        augmented_data_path (str): Path to save/load the augmented dataset
        batch_size (int): Batch size for the final dataset
        
    Returns:
        tf.data.Dataset: Batched augmented dataset ready for training
    """
    if os.path.exists(augmented_data_path):
        try:
            # Load the saved dataset
            train_ds_multi_aug = tf.data.Dataset.load(augmented_data_path)
            return train_ds_multi_aug
        except Exception as e:
            print(f"Error loading dataset: {e}")
    
    # Create augmented dataset
    train_ds_unbatched = train_ds.unbatch()
    train_ds_multi_aug = create_multiple_augmentations(train_ds_unbatched)
    train_ds_multi_aug = train_ds_multi_aug.batch(batch_size).prefetch(tf.data.AUTOTUNE)
    
    try:
        train_ds_multi_aug.save(augmented_data_path)
    except Exception as e:
        print(f"Warning: Could not save dataset: {e}")
    
    return train_ds_multi_aug


def get_complete_preprocessing_pipeline(base_path, batch_size=32, test_size=0.15, 
                                      img_height=224, img_width=224, num_augmentations=2):
    """
    Complete preprocessing pipeline from directory to ready-to-use datasets.
    
    Args:
        base_path (str): Path to the dataset directory
        batch_size (int): Batch size for datasets
        test_size (float): Proportion for validation split
        img_height (int): Target height for images
        img_width (int): Target width for images
        num_augmentations (int): Number of augmentations for training data
        
    Returns:
        tuple: (train_ds_augmented, val_ds, word_to_label, label_to_word)
    """
    # Load and prepare data
    df, word_to_label, label_to_word = load_dataset_from_directory(base_path)
    train_df, val_df = create_train_val_split(df, test_size)
    
    # Create TensorFlow datasets
    train_ds, val_ds = create_tensorflow_datasets(train_df, val_df, batch_size, img_height, img_width)
    
    # Apply augmentations to training data
    train_ds_augmented = create_or_load_augmented_dataset(train_ds, "./kaggle/output/augmented_dataset")
    
    return train_ds_augmented, train_ds, val_ds, train_df, val_df, word_to_label, label_to_word