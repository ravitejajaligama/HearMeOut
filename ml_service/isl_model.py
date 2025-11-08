"""
ISL Sentence Recognition Model
CNN-BiLSTM-Attention architecture for Indian Sign Language recognition
"""

import tensorflow as tf
from tensorflow import keras
from tensorflow.keras import layers
import numpy as np
import logging

logger = logging.getLogger(__name__)


class CNNBiLSTMAttentionModel:
    """CNN-BiLSTM-Attention model for ISL sentence recognition"""
    
    def __init__(self, 
                 vocab_size: int,
                 sequence_length: int = 30,
                 num_features: int = 246,
                 use_attention: bool = True,
                 use_sentence_mode: bool = False):
        """
        Initialize model
        
        Args:
            vocab_size: Number of signs in vocabulary
            sequence_length: Number of frames per sequence
            num_features: Number of features per frame
            use_attention: Whether to use attention mechanism
            use_sentence_mode: Sentence-level vs word-level prediction
        """
        self.vocab_size = vocab_size
        self.sequence_length = sequence_length
        self.num_features = num_features
        self.use_attention = use_attention
        self.use_sentence_mode = use_sentence_mode
        self.model = None
        
    def build_model(self) -> keras.Model:
        """Build CNN-BiLSTM-Attention model architecture"""
        logger.info("Building CNN-BiLSTM-Attention model...")
        
        # Input layer
        inputs = layers.Input(shape=(self.sequence_length, self.num_features), name='input')
        
        # Reshape for CNN (treat time series as image-like data)
        x = layers.Reshape((self.sequence_length, self.num_features, 1), name='reshape')(inputs)
        
        # CNN layers for spatial feature extraction
        x = layers.Conv2D(64, (3, 3), activation='relu', padding='same', name='conv1')(x)
        x = layers.BatchNormalization(name='bn1')(x)
        x = layers.MaxPooling2D((2, 2), name='pool1')(x)
        x = layers.Dropout(0.3, name='drop1')(x)
        
        x = layers.Conv2D(128, (3, 3), activation='relu', padding='same', name='conv2')(x)
        x = layers.BatchNormalization(name='bn2')(x)
        x = layers.MaxPooling2D((2, 2), name='pool2')(x)
        x = layers.Dropout(0.3, name='drop2')(x)
        
        x = layers.Conv2D(256, (3, 3), activation='relu', padding='same', name='conv3')(x)
        x = layers.BatchNormalization(name='bn3')(x)
        x = layers.MaxPooling2D((2, 2), name='pool3')(x)
        x = layers.Dropout(0.3, name='drop3')(x)
        
        # Flatten for LSTM
        x = layers.Flatten(name='flatten')(x)
        
        # Reshape back to sequence for LSTM
        # Calculate new sequence length after pooling
        new_seq_len = self.sequence_length // (2 ** 3)  # 3 pooling layers
        feature_dim = 256 * (self.num_features // (2 ** 3))
        x = layers.Reshape((new_seq_len, feature_dim), name='reshape_lstm')(x)
        
        # Bidirectional LSTM layers
        x = layers.Bidirectional(
            layers.LSTM(128, return_sequences=True, dropout=0.3, recurrent_dropout=0.3),
            name='bilstm1'
        )(x)
        
        x = layers.Bidirectional(
            layers.LSTM(64, return_sequences=True, dropout=0.3, recurrent_dropout=0.3),
            name='bilstm2'
        )(x)
        
        # Attention mechanism
        if self.use_attention:
            x = self._add_attention_layer(x, 'attention')
        
        # Global pooling
        x = layers.GlobalAveragePooling1D(name='global_pool')(x)
        
        # Dense layers for classification
        x = layers.Dense(256, activation='relu', name='dense1')(x)
        x = layers.Dropout(0.3, name='drop_dense1')(x)
        x = layers.BatchNormalization(name='bn_dense')(x)
        
        x = layers.Dense(128, activation='relu', name='dense2')(x)
        x = layers.Dropout(0.3, name='drop_dense2')(x)
        
        # Output layer
        if self.use_sentence_mode:
            # For sentence generation, we might want multiple outputs
            # For now, keep single output
            outputs = layers.Dense(self.vocab_size, activation='softmax', name='output')(x)
        else:
            outputs = layers.Dense(self.vocab_size, activation='softmax', name='output')(x)
        
        model = keras.Model(inputs=inputs, outputs=outputs, name='isl_recognition_model')
        
        self.model = model
        return model
    
    def _add_attention_layer(self, inputs, name_prefix: str):
        """Add attention mechanism to model"""
        # Self-attention mechanism
        attention_weights = layers.Dense(1, activation='tanh', name=f'{name_prefix}_dense')(inputs)
        attention_weights = layers.Softmax(axis=1, name=f'{name_prefix}_softmax')(attention_weights)
        attention_output = layers.Multiply(name=f'{name_prefix}_multiply')([inputs, attention_weights])
        
        return attention_output
    
    def compile_model(self, learning_rate: float = 1e-4):
        """Compile model with optimizer and loss"""
        if self.model is None:
            self.build_model()
        
        optimizer = keras.optimizers.Adam(learning_rate=learning_rate)
        
        loss_fn = 'categorical_crossentropy'
        metrics = ['accuracy', 'top_k_categorical_accuracy']
        
        self.model.compile(
            optimizer=optimizer,
            loss=loss_fn,
            metrics=metrics
        )
        
        logger.info("Model compiled successfully")
        return self.model
    
    def train(self, 
              X_train: np.ndarray,
              y_train: np.ndarray,
              X_val: np.ndarray = None,
              y_val: np.ndarray = None,
              epochs: int = 50,
              batch_size: int = 32,
              callbacks: list = None,
              verbose: int = 1) -> keras.callbacks.History:
        """
        Train the model
        
        Args:
            X_train: Training features
            y_train: Training labels
            X_val: Validation features
            y_val: Validation labels
            epochs: Number of epochs
            batch_size: Batch size
            callbacks: Training callbacks
            verbose: Verbosity level
            
        Returns:
            Training history
        """
        if self.model is None:
            self.compile_model()
        
        # Default callbacks
        if callbacks is None:
            callbacks = []
            
            # Early stopping
            early_stopping = keras.callbacks.EarlyStopping(
                monitor='val_loss' if X_val is not None else 'loss',
                patience=10,
                restore_best_weights=True,
                verbose=1
            )
            callbacks.append(early_stopping)
            
            # Model checkpointing
            checkpoint = keras.callbacks.ModelCheckpoint(
                'models/isl_model_checkpoint.h5',
                monitor='val_loss' if X_val is not None else 'loss',
                save_best_only=True,
                verbose=1
            )
            callbacks.append(checkpoint)
            
            # Learning rate reduction
            lr_reducer = keras.callbacks.ReduceLROnPlateau(
                monitor='val_loss' if X_val is not None else 'loss',
                factor=0.5,
                patience=5,
                min_lr=1e-6,
                verbose=1
            )
            callbacks.append(lr_reducer)
        
        # Prepare data
        train_data = (X_train, y_train)
        val_data = (X_val, y_val) if X_val is not None else None
        
        # Train
        history = self.model.fit(
            *train_data,
            validation_data=val_data,
            epochs=epochs,
            batch_size=batch_size,
            callbacks=callbacks,
            verbose=verbose
        )
        
        logger.info("Training completed")
        return history
    
    def predict(self, X: np.ndarray, top_k: int = 1) -> np.ndarray:
        """Make predictions"""
        if self.model is None:
            raise ValueError("Model not built. Call build_model() first.")
        
        predictions = self.model.predict(X, verbose=0)
        
        if top_k == 1:
            return np.argmax(predictions, axis=-1)
        else:
            return np.argsort(predictions, axis=-1)[:, -top_k:]
    
    def predict_with_confidence(self, X: np.ndarray) -> tuple:
        """Predict with confidence scores"""
        if self.model is None:
            raise ValueError("Model not built. Call build_model() first.")
        
        predictions = self.model.predict(X, verbose=0)
        predicted_indices = np.argmax(predictions, axis=-1)
        confidences = np.max(predictions, axis=-1)
        
        return predicted_indices, confidences
    
    def save_model(self, filepath: str):
        """Save model to file"""
        if self.model is None:
            raise ValueError("Model not built. Cannot save.")
        
        self.model.save(filepath)
        logger.info(f"Model saved to {filepath}")
    
    def load_model(self, filepath: str):
        """Load model from file"""
        self.model = keras.models.load_model(filepath)
        logger.info(f"Model loaded from {filepath}")
        return self.model
    
    def summary(self):
        """Print model summary"""
        if self.model is None:
            self.compile_model()
        self.model.summary()


class ISLSentenceGenerator:
    """Generate complete sentences from continuous gesture sequences"""
    
    def __init__(self, model, vocabulary, sentence_templates: dict = None):
        """
        Initialize sentence generator
        
        Args:
            model: Trained recognition model
            vocabulary: List of sign labels
            sentence_templates: Templates for sentence construction
        """
        self.model = model
        self.vocabulary = vocabulary
        self.sentence_templates = sentence_templates or self._default_templates()
        
    def _default_templates(self) -> dict:
        """Default sentence templates for common ISL phrases"""
        return {
            'how': {'keywords': ['how', 'are', 'you'], 'template': 'How are you?'},
            'what': {'keywords': ['what', 'is', 'your', 'name'], 'template': 'What is your name?'},
            'where': {'keywords': ['where', 'are', 'you', 'from'], 'template': 'Where are you from?'},
            'when': {'keywords': ['when', 'did', 'you', 'arrive'], 'template': 'When did you arrive?'},
            'thank': {'keywords': ['thank', 'you'], 'template': 'Thank you!'},
            'welcome': {'keywords': ['you', 'are', 'welcome'], 'template': 'You are welcome!'},
        }
    
    def recognize_sentence(self, 
                          keypoint_sequence: np.ndarray,
                          confidence_threshold: float = 0.7) -> dict:
        """
        Recognize signs and generate sentence from keypoint sequence
        
        Args:
            keypoint_sequence: Sequence of keypoint frames
            confidence_threshold: Minimum confidence for sign recognition
            
        Returns:
            Dictionary with recognized signs, sentence, and confidence
        """
        # Ensure correct shape
        if len(keypoint_sequence.shape) == 2:
            keypoint_sequence = keypoint_sequence.reshape(1, -1, keypoint_sequence.shape[1])
        
        # Predict signs
        predicted_indices, confidences = self.model.predict_with_confidence(keypoint_sequence)
        
        # Filter by confidence
        valid_predictions = []
        for idx, conf in zip(predicted_indices[0], confidences[0]):
            if conf >= confidence_threshold:
                valid_predictions.append({
                    'sign': self.vocabulary[idx],
                    'confidence': float(conf)
                })
        
        # Generate sentence
        recognized_signs = [p['sign'] for p in valid_predictions]
        sentence = self._construct_sentence(recognized_signs)
        
        # Calculate overall confidence
        overall_confidence = float(np.mean(confidences[0])) if len(valid_predictions) > 0 else 0.0
        
        return {
            'recognized_signs': recognized_signs,
            'sentence': sentence,
            'confidence': overall_confidence,
            'individual_confidences': [p['confidence'] for p in valid_predictions]
        }
    
    def _construct_sentence(self, signs: list) -> str:
        """Construct sentence from recognized signs"""
        if not signs:
            return ''
        
        # Check if signs match any known templates
        signs_lower = [s.lower() for s in signs]
        
        for template_name, template_info in self.sentence_templates.items():
            keywords = template_info['keywords']
            if all(kw in signs_lower for kw in keywords):
                return template_info['template']
        
        # Fallback: construct sentence from signs
        if len(signs) == 1:
            return signs[0].capitalize() + '.'
        elif len(signs) <= 3:
            return ' '.join(signs).capitalize() + '.'
        else:
            # Complex sentence construction
            return self._build_complex_sentence(signs)
    
    def _build_complex_sentence(self, signs: list) -> str:
        """Build sentence from multiple signs"""
        # Simple heuristic-based sentence construction
        # In production, use a language model (GPT, T5, etc.)
        
        # Capitalize first word
        sentence = [signs[0].capitalize()]
        
        # Add remaining words
        for sign in signs[1:]:
            sentence.append(sign.lower())
        
        # Add punctuation
        sentence_str = ' '.join(sentence)
        if '?' in sentence_str or any(q in signs[0].lower() for q in ['what', 'where', 'when', 'how', 'why', 'who']):
            sentence_str += '?'
        else:
            sentence_str += '.'
        
        return sentence_str


def main():
    """Test model creation and training"""
    import numpy as np
    
    logging.basicConfig(level=logging.INFO)
    
    # Create dummy data
    vocab_size = 50
    sequence_length = 30
    num_features = 246
    
    X_train = np.random.randn(100, sequence_length, num_features)
    y_train = np.random.randint(0, vocab_size, (100,))
    y_train_onehot = np.zeros((100, vocab_size))
    y_train_onehot[np.arange(100), y_train] = 1
    
    # Build model
    model_builder = CNNBiLSTMAttentionModel(
        vocab_size=vocab_size,
        sequence_length=sequence_length,
        num_features=num_features
    )
    
    model = model_builder.compile_model()
    model.summary()
    
    # Quick test training
    print("\nTesting training...")
    history = model_builder.train(
        X_train, y_train_onehot,
        epochs=2,
        batch_size=16,
        verbose=1
    )
    
    print("\n✓ Model test completed!")


if __name__ == '__main__':
    main()

