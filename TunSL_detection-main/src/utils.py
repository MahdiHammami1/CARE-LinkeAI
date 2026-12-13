import os

def create_label_mappings(base_path):
    """
    Create label mappings from directory structure.
    
    Args:
        base_path (str): Path to the dataset directory
        
    Returns:
        tuple: (word_to_label dict, label_to_word dict)
    """
    unique_words = set()
    
    for domain in os.listdir(base_path):
        domain_path = os.path.join(base_path, domain)
        if os.path.isdir(domain_path):
            
            for word in os.listdir(domain_path):
                word_path = os.path.join(domain_path, word)
                if os.path.isdir(word_path):
                    unique_words.add(word)
    
    # Convert to sorted list for consistent ordering
    unique_words = sorted(list(unique_words))
    
    # Create label encoding
    word_to_label = {word: idx for idx, word in enumerate(unique_words)}
    label_to_word = {idx: word for word, idx in word_to_label.items()}
    
    return word_to_label, label_to_word