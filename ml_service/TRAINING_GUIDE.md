# ISL Sentence Recognition Training Guide

## Overview

This guide explains how to train the CNN-BiLSTM-Attention model for ISL sentence recognition.

## Architecture

**Model**: CNN-BiLSTM-Attention
- **CNN Layers**: Extract spatial features from keypoint frames
- **BiLSTM Layers**: Learn temporal dependencies
- **Attention Layer**: Focus on important gesture frames
- **Output**: Sentence-level predictions

## Dataset Preparation

### Option 1: Use Existing Dataset

If you have an ISL video dataset:

```bash
# Process dataset
python isl_dataset.py \
    --dataset_dir data/isl_videos \
    --output_dir data/isl_processed \
    --model_path path/to/mediapipe/model.task
```

Expected structure:
```
data/isl_videos/
    hello/
        video1.mp4
        video2.mp4
        ...
    thank_you/
        video1.mp4
        ...
    what_is_your_name/
        video1.mp4
        ...
```

### Option 2: Create Synthetic Dataset

For testing without real data, we can generate synthetic keypoint sequences:

```python
import numpy as np

# Generate synthetic data
n_samples = 1000
n_classes = 50
sequence_length = 30
num_features = 246

X = np.random.randn(n_samples, sequence_length, num_features)
y = np.random.randint(0, n_classes, n_samples)

np.save('data/synthetic_X.npy', X)
np.save('data/synthetic_y.npy', y)
```

## Training

### Basic Training

```bash
python train_isl_model.py \
    --processed_dir data/isl_processed \
    --epochs 50 \
    --batch_size 32 \
    --learning_rate 1e-4 \
    --use_attention
```

### Full Training with Dataset Processing

```bash
python train_isl_model.py \
    --dataset_dir data/isl_videos \
    --processed_dir data/isl_processed \
    --process_dataset \
    --epochs 100 \
    --batch_size 32 \
    --learning_rate 1e-4 \
    --use_attention \
    --sentence_mode
```

### Parameters

- `--epochs`: Training epochs (default: 50)
- `--batch_size`: Batch size (default: 32)
- `--learning_rate`: Learning rate (default: 1e-4)
- `--use_attention`: Enable attention mechanism
- `--sentence_mode`: Enable sentence-level prediction
- `--train_split`: Train/val split (default: 0.8)
- `--patience`: Early stopping patience (default: 10)

## Training Monitoring

### TensorBoard

View training progress:

```bash
tensorboard --logdir logs/tensorboard
```

### Checkpoints

Models are saved automatically:
- `models/isl_model_best.h5` - Best validation performance
- `models/isl_model_final.h5` - Final epoch model
- `models/vocabulary.txt` - Sign vocabulary

## Evaluation

After training:

```python
from isl_model import CNNBiLSTMAttentionModel, ISLSentenceGenerator
import numpy as np

# Load model
model = CNNBiLSTMAttentionModel(vocab_size=50)
model.load_model('models/isl_model_best.h5')

# Load vocabulary
with open('models/vocabulary.txt') as f:
    vocabulary = [line.strip() for line in f]

# Create generator
generator = ISLSentenceGenerator(model.model, vocabulary)

# Test
test_sample = np.random.randn(1, 30, 246)
result = generator.recognize_sentence(test_sample[0])

print(f"Signs: {result['recognized_signs']}")
print(f"Sentence: {result['sentence']}")
print(f"Confidence: {result['confidence']:.3f}")
```

## Running Inference Service

Once trained:

```bash
python isl_inference.py
```

The service will automatically load `models/isl_model_final.h5`.

## Integration

Update the main app to use ISL inference:

```bash
# In ml_service directory
cp isl_inference.py app.py
```

Or run separately:

```bash
python isl_inference.py
```

Then update server to point to port 5000.

## Troubleshooting

### Out of Memory

Reduce batch size:
```bash
python train_isl_model.py --batch_size 16
```

### Poor Accuracy

- Increase training data
- Adjust learning rate
- Use data augmentation
- Extend training epochs

### Slow Training

- Use GPU if available
- Reduce sequence length
- Reduce model complexity

## Next Steps

1. Collect more ISL video data
2. Expand vocabulary
3. Fine-tune hyperparameters
4. Add language model for fluency
5. Implement sequence-to-sequence for complex sentences

## Performance Targets

- **Accuracy**: ≥ 90% on validation set
- **Latency**: ≤ 300ms per prediction
- **Vocabulary**: ≥ 200 signs
- **BLEU Score**: ≥ 0.7 for sentence construction

## Resources

- TensorFlow Documentation: https://www.tensorflow.org
- MediaPipe: https://developers.google.com/mediapipe
- ISL Datasets: [Search for Indian Sign Language datasets]

