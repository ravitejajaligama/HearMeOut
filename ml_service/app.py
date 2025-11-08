#!/usr/bin/env python3
"""
Sign Language Recognition (SLR) Server
Real-time sign language recognition using CNN-LSTM model
"""

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import numpy as np
import tensorflow as tf
from typing import List, Dict, Any
import asyncio
from datetime import datetime
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Sign Language Recognition API")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify allowed origins
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global model (will be loaded on startup)
model = None

# Configuration
CONFIDENCE_THRESHOLD = 0.85
SEQUENCE_LENGTH = 30  # 30 frames
NUM_HAND_LANDMARKS = 21
NUM_POSE_LANDMARKS = 33
NUM_FEATURES = (NUM_HAND_LANDMARKS * 3 * 2) + (NUM_POSE_LANDMARKS * 4)  # x,y,z for each hand landmark + x,y,z,visibility for pose

# Placeholder for sign vocabulary
SIGN_VOCABULARY = [
    "hello",
    "thank_you",
    "yes",
    "no",
    "please",
    "sorry",
    "help",
    "water",
    "eat",
    "sleep",
]

def create_model():
    """
    Create a CNN-LSTM model for sign language recognition
    This is a placeholder architecture - replace with your trained model
    """
    logger.info("Creating CNN-LSTM model architecture...")
    
    # Input shape: (sequence_length, features)
    input_shape = (SEQUENCE_LENGTH, NUM_FEATURES)
    
    model = tf.keras.Sequential([
        # Reshape for CNN (treat each frame as an image-like structure)
        tf.keras.layers.Reshape((SEQUENCE_LENGTH, NUM_FEATURES, 1), input_shape=input_shape),
        
        # CNN layers for spatial feature extraction
        tf.keras.layers.Conv2D(64, (3, 3), activation='relu', padding='same'),
        tf.keras.layers.BatchNormalization(),
        tf.keras.layers.MaxPooling2D((2, 2)),
        
        tf.keras.layers.Conv2D(128, (3, 3), activation='relu', padding='same'),
        tf.keras.layers.BatchNormalization(),
        tf.keras.layers.MaxPooling2D((2, 2)),
        
        tf.keras.layers.Conv2D(256, (3, 3), activation='relu', padding='same'),
        tf.keras.layers.BatchNormalization(),
        tf.keras.layers.MaxPooling2D((2, 2)),
        
        # Flatten for LSTM
        tf.keras.layers.Flatten(),
        tf.keras.layers.Reshape((SEQUENCE_LENGTH, -1)),
        
        # LSTM layers for temporal sequence modeling
        tf.keras.layers.LSTM(128, return_sequences=True),
        tf.keras.layers.Dropout(0.3),
        tf.keras.layers.LSTM(64, return_sequences=False),
        tf.keras.layers.Dropout(0.3),
        
        # Dense layers for classification
        tf.keras.layers.Dense(128, activation='relu'),
        tf.keras.layers.Dropout(0.3),
        tf.keras.layers.Dense(64, activation='relu'),
        tf.keras.layers.Dense(len(SIGN_VOCABULARY), activation='softmax')
    ])
    
    model.compile(
        optimizer='adam',
        loss='categorical_crossentropy',
        metrics=['accuracy']
    )
    
    logger.info(f"Model created with {model.count_params()} parameters")
    return model

def load_or_create_model():
    """
    Load a trained model if available, otherwise create a new one
    In production, this would load from a saved model file
    """
    global model
    
    try:
        # Try to load a saved model
        model = tf.keras.models.load_model('models/sign_language_model.h5')
        logger.info("Loaded trained model from disk")
    except (FileNotFoundError, OSError):
        # Create a new model (untrained - will give random predictions)
        logger.warning("No trained model found, creating placeholder model")
        model = create_model()
        # Compile with a small dummy training step to initialize weights
        dummy_input = np.random.rand(1, SEQUENCE_LENGTH, NUM_FEATURES)
        dummy_output = np.zeros((1, len(SIGN_VOCABULARY)))
        model.train_on_batch(dummy_input, dummy_output)
    
    return model

def process_keypoints(frames: List[Dict[str, Any]]) -> np.ndarray:
    """
    Process keypoint frames into feature array
    Extract hand and pose landmarks from frames
    """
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
        
        # Process left hand (pad to NUM_HAND_LANDMARKS if necessary)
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

def recognize_sign(frames: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Recognize sign language from keypoint frames
    Returns predicted text and confidence score
    """
    try:
        # Process keypoints
        feature_array = process_keypoints(frames)
        
        if feature_array is None:
            return {
                "text": "[Camera Unclear]",
                "confidence": 0.0,
                "timestamp": datetime.now().isoformat()
            }
        
        # Reshape for model input
        feature_array = np.reshape(feature_array, (1, SEQUENCE_LENGTH, NUM_FEATURES))
        
        # Run inference
        predictions = model.predict(feature_array, verbose=0)
        
        # Get prediction with highest confidence
        max_idx = np.argmax(predictions[0])
        confidence = float(predictions[0][max_idx])
        
        if confidence >= CONFIDENCE_THRESHOLD:
            text = SIGN_VOCABULARY[max_idx].replace('_', ' ').title()
        else:
            text = "[Camera Unclear]"
        
        logger.info(f"Recognition result: {text}, confidence: {confidence:.2f}")
        
        return {
            "text": text,
            "confidence": confidence,
            "timestamp": datetime.now().isoformat()
        }
        
    except Exception as e:
        logger.error(f"Error during recognition: {e}")
        return {
            "text": "[Camera Unclear]",
            "confidence": 0.0,
            "timestamp": datetime.now().isoformat()
        }

@app.on_event("startup")
async def startup_event():
    """Initialize model on startup"""
    logger.info("Starting Sign Language Recognition server...")
    load_or_create_model()
    logger.info("Server ready!")

@app.get("/")
async def root():
    """Root endpoint"""
    return {"message": "Sign Language Recognition API", "status": "running"}

@app.get("/health")
async def health():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "model_loaded": model is not None,
        "vocabulary_size": len(SIGN_VOCABULARY)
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
            
            # Recognize sign
            result = recognize_sign(frames)
            
            # Send result back
            await websocket.send_json(result)
            
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        await websocket.close()

@app.post("/recognize")
async def recognize_post(data: Dict[str, Any]):
    """
    REST endpoint for sign language recognition
    Useful for testing and batch processing
    """
    frames = data.get('frames', [])
    result = recognize_sign(frames)
    return result

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5000)

