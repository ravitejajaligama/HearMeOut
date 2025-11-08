#!/usr/bin/env python3
"""
Training script for ISL sentence recognition model
"""

import os
import sys
import argparse
import numpy as np
import logging
from pathlib import Path

# Add project root to path
sys.path.insert(0, str(Path(__file__).parent))

from isl_dataset import ISLDatasetProcessor
from isl_model import CNNBiLSTMAttentionModel, ISLSentenceGenerator

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


def train_model(args):
    """Main training function"""
    
    logger.info("="*60)
    logger.info("ISL Sentence Recognition Model Training")
    logger.info("="*60)
    
    # Create output directories
    os.makedirs('models', exist_ok=True)
    os.makedirs('logs', exist_ok=True)
    
    # Step 1: Process dataset (if needed)
    if args.process_dataset:
        logger.info("\n[Step 1/3] Processing dataset...")
        processor = ISLDatasetProcessor(model_asset_path=args.model_path)
        dataset_info = processor.process_dataset(
            args.dataset_dir,
            args.processed_dir
        )
        logger.info(f"✓ Dataset processed: {dataset_info['statistics']}")
    else:
        logger.info("\n[Step 1/3] Skipping dataset processing...")
    
    # Step 2: Load processed data
    logger.info("\n[Step 2/3] Loading processed data...")
    processor = ISLDatasetProcessor(model_asset_path=args.model_path)
    X, y, vocabulary = processor.prepare_training_data(args.processed_dir)
    
    vocab_size = len(vocabulary)
    logger.info(f"✓ Data loaded: X={X.shape}, y={y.shape}, vocab_size={vocab_size}")
    logger.info(f"  Vocabulary: {vocabulary[:10]}..." if vocab_size > 10 else f"  Vocabulary: {vocabulary}")
    
    # Split data
    split_idx = int(len(X) * args.train_split)
    X_train, X_val = X[:split_idx], X[split_idx:]
    y_train, y_val = y[:split_idx], y[split_idx:]
    
    logger.info(f"  Train set: {X_train.shape[0]} samples")
    logger.info(f"  Val set: {X_val.shape[0]} samples")
    
    # Step 3: Build and train model
    logger.info("\n[Step 3/3] Building and training model...")
    
    model_builder = CNNBiLSTMAttentionModel(
        vocab_size=vocab_size,
        sequence_length=args.sequence_length,
        num_features=X.shape[2],
        use_attention=args.use_attention,
        use_sentence_mode=args.sentence_mode
    )
    
    model = model_builder.compile_model(learning_rate=args.learning_rate)
    model.summary()
    
    # Training callbacks
    callbacks = []
    
    # Early stopping
    early_stopping = tf.keras.callbacks.EarlyStopping(
        monitor='val_loss',
        patience=args.patience,
        restore_best_weights=True,
        verbose=1
    )
    callbacks.append(early_stopping)
    
    # Model checkpointing
    checkpoint = tf.keras.callbacks.ModelCheckpoint(
        'models/isl_model_best.h5',
        monitor='val_loss',
        save_best_only=True,
        verbose=1
    )
    callbacks.append(checkpoint)
    
    # Learning rate reduction
    lr_reducer = tf.keras.callbacks.ReduceLROnPlateau(
        monitor='val_loss',
        factor=0.5,
        patience=5,
        min_lr=1e-6,
        verbose=1
    )
    callbacks.append(lr_reducer)
    
    # TensorBoard logging
    tensorboard = tf.keras.callbacks.TensorBoard(
        log_dir='logs/tensorboard',
        histogram_freq=1
    )
    callbacks.append(tensorboard)
    
    # Train
    logger.info(f"\nTraining for {args.epochs} epochs...")
    history = model_builder.train(
        X_train, y_train,
        X_val, y_val,
        epochs=args.epochs,
        batch_size=args.batch_size,
        callbacks=callbacks,
        verbose=1
    )
    
    # Save final model
    final_model_path = 'models/isl_model_final.h5'
    model_builder.save_model(final_model_path)
    logger.info(f"✓ Final model saved: {final_model_path}")
    
    # Save vocabulary
    vocab_path = 'models/vocabulary.txt'
    with open(vocab_path, 'w') as f:
        for word in vocabulary:
            f.write(word + '\n')
    logger.info(f"✓ Vocabulary saved: {vocab_path}")
    
    # Evaluation
    logger.info("\nEvaluating model...")
    val_predictions = model_builder.predict_with_confidence(X_val[:100])
    val_accuracy = np.mean(val_predictions[1])
    logger.info(f"  Validation accuracy: {val_accuracy:.3f}")
    
    # Test sentence generation
    if args.sentence_mode:
        logger.info("\nTesting sentence generation...")
        sentence_generator = ISLSentenceGenerator(model_builder.model, vocabulary)
        test_sample = X_val[0:1]
        result = sentence_generator.recognize_sentence(test_sample[0])
        logger.info(f"  Test input prediction:")
        logger.info(f"    Signs: {result['recognized_signs']}")
        logger.info(f"    Sentence: {result['sentence']}")
        logger.info(f"    Confidence: {result['confidence']:.3f}")
    
    logger.info("\n" + "="*60)
    logger.info("Training completed successfully!")
    logger.info(f"  Best model: models/isl_model_best.h5")
    logger.info(f"  Final model: models/isl_model_final.h5")
    logger.info(f"  Vocabulary: models/vocabulary.txt")
    logger.info("="*60)
    
    return model_builder, vocabulary


def main():
    parser = argparse.ArgumentParser(
        description='Train ISL Sentence Recognition Model',
        formatter_class=argparse.ArgumentDefaultsHelpFormatter
    )
    
    # Data arguments
    parser.add_argument('--dataset_dir', type=str, default='data/isl_videos',
                        help='Directory containing labeled ISL videos')
    parser.add_argument('--processed_dir', type=str, default='data/isl_processed',
                        help='Directory for processed keypoint sequences')
    parser.add_argument('--model_path', type=str, default=None,
                        help='Path to MediaPipe hand landmarker model')
    parser.add_argument('--process_dataset', action='store_true',
                        help='Process raw dataset before training')
    
    # Model arguments
    parser.add_argument('--sequence_length', type=int, default=30,
                        help='Number of frames per sequence')
    parser.add_argument('--use_attention', action='store_true', default=True,
                        help='Use attention mechanism')
    parser.add_argument('--sentence_mode', action='store_true',
                        help='Enable sentence-level prediction mode')
    
    # Training arguments
    parser.add_argument('--epochs', type=int, default=50,
                        help='Number of training epochs')
    parser.add_argument('--batch_size', type=int, default=32,
                        help='Training batch size')
    parser.add_argument('--learning_rate', type=float, default=1e-4,
                        help='Learning rate')
    parser.add_argument('--train_split', type=float, default=0.8,
                        help='Train/val split ratio')
    parser.add_argument('--patience', type=int, default=10,
                        help='Early stopping patience')
    
    # Add tensorflow import here
    import tensorflow as tf
    
    args = parser.parse_args()
    
    # Limit GPU memory growth
    gpus = tf.config.experimental.list_physical_devices('GPU')
    if gpus:
        try:
            for gpu in gpus:
                tf.config.experimental.set_memory_growth(gpu, True)
        except RuntimeError as e:
            print(e)
    
    # Train
    model_builder, vocabulary = train_model(args)
    
    return 0


if __name__ == '__main__':
    sys.exit(main())

