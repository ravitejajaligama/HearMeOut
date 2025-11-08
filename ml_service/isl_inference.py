#!/usr/bin/env python3
"""
ISL Inference Service
Real-time ISL sentence recognition using trained CNN-BiLSTM-Attention model
"""

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import numpy as np
import tensorflow as tf
from typing import List, Dict, Any, Optional
import asyncio
from datetime import datetime
import logging
from pathlib import Path
import sys

# Add current directory to path
sys.path.insert(0, str(Path(__file__).parent))

from isl_model import ISLSentenceGenerator

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="ISL Sentence Recognition API")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global model and generator
model = None
sentence_generator = None
vocabulary = None

# Configuration
CONFIDENCE_THRESHOLD = 0.7
SEQUENCE_LENGTH = 30
NUM_HAND_LANDMARKS = 21
NUM_POSE_LANDMARKS = 33
NUM_FEATURES = (NUM_HAND_LANDMARKS * 3 * 2) + (NUM_POSE_LANDMARKS * 4)


def load_model_and_vocabulary(model_path: str = 'models/isl_model_final.h5'):
    """Load trained model and vocabulary"""
    global model, sentence_generator, vocabulary
    
    try:
        # Load model
        model = tf.keras.models.load_model(model_path)
        logger.info(f"✓ Loaded trained model from {model_path}")
        
        # Load vocabulary
        vocab_path = Path(model_path).parent / 'vocabulary.txt'
        if vocab_path.exists():
            with open(vocab_path) as f:
                vocabulary = [line.strip() for line in f if line.strip()]
            logger.info(f"✓ Loaded vocabulary: {len(vocabulary)} signs")
        else:
            logger.warning("Vocabulary file not found, using placeholder")
            vocabulary = load_default_vocabulary()
        
        # Create sentence generator
        sentence_generator = ISLSentenceGenerator(model, vocabulary)
        logger.info("✓ Sentence generator initialized")
        
        return True
        
    except Exception as e:
        logger.error(f"Failed to load model: {e}")
        logger.warning("Using placeholder model")
        vocabulary = load_default_vocabulary()
        return False


def load_default_vocabulary():
    """Load default placeholder vocabulary"""
    return [
        "hello", "thank_you", "yes", "no", "please", "sorry",
        "help", "water", "eat", "sleep"
    ]


def process_keypoints(frames: List[Dict[str, Any]]) -> Optional[np.ndarray]:
    """Process keypoint frames into feature array"""
    if not frames or len(frames) == 0:
        logger.error("No frames provided")
        return None
    
    # Pad or truncate to SEQUENCE_LENGTH
    frames = frames[-SEQUENCE_LENGTH:] if len(frames) >= SEQUENCE_LENGTH else frames
    
    features = []
    
    for frame in frames:
        frame_features = []
        
        # Extract hand landmarks
        hands = frame.get('hands', {})
        left_hand = hands.get('left', [])
        right_hand = hands.get('right', [])
        
        # Process left hand
        for i in range(NUM_HAND_LANDMARKS):
            if i < len(left_hand):
                frame_features.extend([left_hand[i]['x'], left_hand[i]['y'], left_hand[i]['z']])
            else:
                frame_features.extend([0.0, 0.0, 0.0])
        
        # Process right hand
        for i in range(NUM_HAND_LANDMARKS):
            if i < len(right_hand):
                frame_features.extend([right_hand[i]['x'], right_hand[i]['y'], right_hand[i]['z']])
            else:
                frame_features.extend([0.0, 0.0, 0.0])
        
        # Extract pose landmarks
        pose = frame.get('pose', [])
        for i in range(NUM_POSE_LANDMARKS):
            if i < len(pose):
                frame_features.extend([pose[i]['x'], pose[i]['y'], pose[i]['z'], pose[i].get('visibility', 1.0)])
            else:
                frame_features.extend([0.0, 0.0, 0.0, 0.0])
        
        features.append(frame_features)
    
    # Pad sequence if necessary
    while len(features) < SEQUENCE_LENGTH:
        features.insert(0, [0.0] * NUM_FEATURES)
    
    return np.array(features)


def recognize_sentence(frames: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Recognize sign language and generate sentence from keypoint frames
    Returns predicted sentence and confidence score
    """
    try:
        # Process keypoints
        feature_array = process_keypoints(frames)
        
        if feature_array is None:
            return {
                "recognized_signs": [],
                "sentence": "[Camera Unclear]",
                "confidence": 0.0,
                "timestamp": datetime.now().isoformat()
            }
        
        # Reshape for model input
        feature_array = np.reshape(feature_array, (1, SEQUENCE_LENGTH, NUM_FEATURES))
        
        # Use sentence generator if available
        if sentence_generator is not None:
            result = sentence_generator.recognize_sentence(
                feature_array,
                confidence_threshold=CONFIDENCE_THRESHOLD
            )
            result['timestamp'] = datetime.now().isoformat()
            return result
        
        # Fallback: Direct model prediction
        predictions = model.predict(feature_array, verbose=0)
        max_idx = np.argmax(predictions[0])
        confidence = float(predictions[0][max_idx])
        
        if confidence >= CONFIDENCE_THRESHOLD and vocabulary:
            text = vocabulary[max_idx].replace('_', ' ').title()
        else:
            text = "[Camera Unclear]"
        
        logger.info(f"Recognition result: {text}, confidence: {confidence:.2f}")
        
        return {
            "recognized_signs": [vocabulary[max_idx]] if vocabulary else [],
            "sentence": text,
            "confidence": confidence,
            "timestamp": datetime.now().isoformat()
        }
        
    except Exception as e:
        logger.error(f"Error during recognition: {e}")
        return {
            "recognized_signs": [],
            "sentence": "[Camera Unclear]",
            "confidence": 0.0,
            "timestamp": datetime.now().isoformat()
        }


@app.on_event("startup")
async def startup_event():
    """Initialize model on startup"""
    logger.info("Starting ISL Sentence Recognition server...")
    
    # Try to load trained model
    model_loaded = load_model_and_vocabulary()
    
    if not model_loaded:
        logger.warning("Could not load trained model. Using placeholder.")
        # Create a dummy model for testing
        from isl_model import CNNBiLSTMAttentionModel
        
        vocab = load_default_vocabulary()
        model_builder = CNNBiLSTMAttentionModel(
            vocab_size=len(vocab),
            sequence_length=SEQUENCE_LENGTH,
            num_features=NUM_FEATURES
        )
        model_builder.compile_model()
        model_builder.model.train_on_batch(
            np.random.rand(1, SEQUENCE_LENGTH, NUM_FEATURES),
            np.zeros((1, len(vocab)))
        )
        model = model_builder.model
        sentence_generator = ISLSentenceGenerator(model, vocab)
    
    logger.info("Server ready!")


@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "message": "ISL Sentence Recognition API",
        "status": "running",
        "model_loaded": model is not None,
        "vocabulary_size": len(vocabulary) if vocabulary else 0
    }


@app.get("/health")
async def health():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "model_loaded": model is not None,
        "vocabulary_size": len(vocabulary) if vocabulary else 0,
        "sentence_mode": sentence_generator is not None
    }


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """
    WebSocket endpoint for real-time sign language recognition
    Receives keypoint frames and returns recognition results
    """
    await websocket.accept()
    logger.info("WebSocket client connected")
    
    try:
        while True:
            # Receive keypoint frames
            data = await websocket.receive_json()
            frames = data.get('frames', [])
            
            # Recognize sentence
            result = recognize_sentence(frames)
            
            # Send result back
            await websocket.send_json(result)
            
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        await websocket.close()


@app.post("/predict_sign_sentence")
async def predict_sign_sentence(data: Dict[str, Any]):
    """
    REST endpoint for sign language sentence recognition
    Returns structured output with recognized signs and sentence
    """
    frames = data.get('frames', [])
    result = recognize_sentence(frames)
    return result


@app.post("/recognize")
async def recognize_post(data: Dict[str, Any]):
    """
    REST endpoint for sign language recognition (backwards compatibility)
    """
    frames = data.get('frames', [])
    result = recognize_sentence(frames)
    return result


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5000)

