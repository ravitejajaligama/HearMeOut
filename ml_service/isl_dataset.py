"""
ISL Dataset Processor
Processes Indian Sign Language videos into keypoint sequences for training
"""

import cv2
import numpy as np
import json
import os
from pathlib import Path
from typing import List, Dict, Tuple, Any
import logging
from mediapipe import solutions
from mediapipe.framework.formats import landmark_pb2

logger = logging.getLogger(__name__)

# MediaPipe initializers
BaseOptions = solutions.BaseOptions
HandLandmarker = solutions.hands.HandLandmarker
HandLandmarkerOptions = solutions.hands.HandLandmarkerOptions
HandLandmarkerResult = solutions.hands.HandLandmarkerResult
PoseLandmarker = solutions.pose.PoseLandmarker
PoseLandmarkerOptions = solutions.pose.PoseLandmarkerOptions

# Constants
NUM_HAND_LANDMARKS = 21
NUM_POSE_LANDMARKS = 33
SEQUENCE_LENGTH = 30
NUM_FEATURES = (NUM_HAND_LANDMARKS * 3 * 2) + (NUM_POSE_LANDMARKS * 4)  # Hands + Pose


class ISLDatasetProcessor:
    """Process ISL videos into keypoint sequences for training"""
    
    def __init__(self, model_asset_path: str = None):
        """Initialize MediaPipe models for keypoint extraction"""
        self.hand_landmarker = None
        self.pose_landmarker = None
        self.model_asset_path = model_asset_path
        
        self._initialize_models()
    
    def _initialize_models(self):
        """Initialize MediaPipe Hand and Pose models"""
        try:
            # Initialize Hand Landmarker
            options = HandLandmarkerOptions(
                base_options=BaseOptions(
                    model_asset_path=self.model_asset_path or 
                    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
                    delegate='CPU'
                ),
                num_hands=2,
                min_hand_detection_confidence=0.5,
                min_hand_presence_confidence=0.5,
                min_tracking_confidence=0.5
            )
            self.hand_landmarker = HandLandmarker.create_from_options(options)
            logger.info("✓ Hand Landmarker initialized")
            
            # Initialize Pose Landmarker
            # Note: MediaPipe Pose might need separate initialization
            # For now, we'll use hands-only detection
            logger.info("✓ Models initialized")
            
        except Exception as e:
            logger.error(f"Failed to initialize MediaPipe models: {e}")
            raise
    
    def extract_keypoints_from_video(self, video_path: str) -> List[Dict]:
        """
        Extract keypoint sequences from a single video file
        
        Args:
            video_path: Path to video file
            
        Returns:
            List of frame dictionaries with keypoints
        """
        frames = []
        cap = cv2.VideoCapture(video_path)
        
        if not cap.isOpened():
            logger.error(f"Cannot open video: {video_path}")
            return frames
        
        frame_count = 0
        fps = cap.get(cv2.CAP_PROP_FPS)
        
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            
            # Convert BGR to RGB
            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            
            # Extract hand landmarks
            hand_result = self.hand_landmarker.detect(rgb_frame)
            
            # Process landmarks
            frame_keypoints = self._process_landmarks(hand_result)
            frames.append(frame_keypoints)
            
            frame_count += 1
        
        cap.release()
        
        logger.info(f"Extracted {len(frames)} frames from {video_path}")
        return frames
    
    def _process_landmarks(self, hand_result: HandLandmarkerResult) -> Dict:
        """Process MediaPipe landmarks into feature format"""
        keypoints = {
            'hands': {'left': [], 'right': []},
            'pose': []  # Placeholder - add pose detection if needed
        }
        
        if hand_result.hand_landmarks:
            for idx, hand_landmarks in enumerate(hand_result.hand_landmarks):
                handedness = hand_result.handednesses[idx]
                
                # Determine hand type
                hand_type = 'left' if handedness[0].category_name.lower() == 'left' else 'right'
                
                # Extract landmarks
                landmarks = []
                for landmark in hand_landmarks:
                    landmarks.append({
                        'x': landmark.x,
                        'y': landmark.y,
                        'z': landmark.z
                    })
                
                keypoints['hands'][hand_type] = landmarks
        
        return keypoints
    
    def process_dataset(self, dataset_dir: str, output_dir: str) -> Dict[str, Any]:
        """
        Process entire ISL dataset directory
        
        Args:
            dataset_dir: Directory containing labeled videos
            output_dir: Directory to save processed sequences
            
        Expected structure:
        dataset_dir/
            sign_1/
                video1.mp4
                video2.mp4
                ...
            sign_2/
                video1.mp4
                ...
        """
        output_path = Path(output_dir)
        output_path.mkdir(parents=True, exist_ok=True)
        
        dataset_info = {
            'signs': [],
            'samples': [],
            'statistics': {}
        }
        
        dataset_path = Path(dataset_dir)
        
        for sign_dir in dataset_path.iterdir():
            if not sign_dir.is_dir():
                continue
            
            sign_name = sign_dir.name
            logger.info(f"Processing sign: {sign_name}")
            
            sign_samples = []
            
            for video_file in sign_dir.glob('*.mp4'):
                logger.info(f"  Processing: {video_file.name}")
                
                # Extract keypoints
                keypoint_frames = self.extract_keypoints_from_video(str(video_file))
                
                if len(keypoint_frames) == 0:
                    logger.warning(f"  No frames extracted from {video_file.name}")
                    continue
                
                # Save keypoints
                output_file = output_path / f"{sign_name}_{video_file.stem}.npy"
                np.save(output_file, keypoint_frames)
                
                sign_samples.append({
                    'video': str(video_file),
                    'keypoints': str(output_file),
                    'sign': sign_name,
                    'frames': len(keypoint_frames)
                })
                
                dataset_info['samples'].append({
                    'keypoint_file': str(output_file),
                    'label': sign_name,
                    'frames': len(keypoint_frames)
                })
            
            dataset_info['signs'].append({
                'name': sign_name,
                'count': len(sign_samples)
            })
            
            logger.info(f"  Processed {len(sign_samples)} samples for {sign_name}")
        
        # Save dataset info
        info_file = output_path / 'dataset_info.json'
        with open(info_file, 'w') as f:
            json.dump(dataset_info, f, indent=2)
        
        # Calculate statistics
        dataset_info['statistics'] = {
            'total_signs': len(dataset_info['signs']),
            'total_samples': len(dataset_info['samples']),
            'avg_frames_per_sample': np.mean([s['frames'] for s in dataset_info['samples']])
        }
        
        logger.info(f"Dataset processing complete: {dataset_info['statistics']}")
        
        return dataset_info
    
    def augment_sequence(self, sequence: np.ndarray, augmentation_type: str = 'scale') -> np.ndarray:
        """
        Apply data augmentation to keypoint sequence
        
        Args:
            sequence: Keypoint sequence
            augmentation_type: Type of augmentation ('scale', 'rotation', 'noise', 'temporal')
            
        Returns:
            Augmented sequence
        """
        augmented = sequence.copy()
        
        if augmentation_type == 'noise':
            # Add Gaussian noise
            noise = np.random.normal(0, 0.02, augmented.shape)
            augmented = augmented + noise
            
        elif augmentation_type == 'scale':
            # Random scaling
            scale_factor = np.random.uniform(0.9, 1.1)
            augmented = augmented * scale_factor
            
        elif augmentation_type == 'rotation':
            # Random 2D rotation (simple version)
            angle = np.random.uniform(-10, 10)
            # This is simplified - implement proper 3D rotation if needed
            pass  # Placeholder
            
        return augmented
    
    def prepare_training_data(self, processed_dir: str) -> Tuple[np.ndarray, np.ndarray, List[str]]:
        """
        Prepare keypoint sequences for training
        
        Args:
            processed_dir: Directory with processed .npy files
            
        Returns:
            X: Features array [samples, sequence_length, features]
            y: Labels array [samples]
            vocabulary: List of sign labels
        """
        info_file = Path(processed_dir) / 'dataset_info.json'
        
        if not info_file.exists():
            raise FileNotFoundError(f"Dataset info not found: {info_file}")
        
        with open(info_file) as f:
            dataset_info = json.load(f)
        
        # Get vocabulary
        vocabulary = [sign['name'] for sign in dataset_info['signs']]
        vocab_size = len(vocabulary)
        label_to_idx = {label: idx for idx, label in enumerate(vocabulary)}
        
        # Load and prepare sequences
        X, y = [], []
        
        for sample in dataset_info['samples']:
            keypoints = np.load(sample['keypoint_file'], allow_pickle=True)
            
            # Convert to feature array
            features = self._convert_to_features(keypoints)
            
            # Pad or truncate to SEQUENCE_LENGTH
            if len(features) < SEQUENCE_LENGTH:
                # Pad with zeros
                padding = np.zeros((SEQUENCE_LENGTH - len(features), NUM_FEATURES))
                features = np.vstack([padding, features])
            elif len(features) > SEQUENCE_LENGTH:
                # Truncate to last SEQUENCE_LENGTH frames
                features = features[-SEQUENCE_LENGTH:]
            
            X.append(features)
            y.append(label_to_idx[sample['label']])
        
        X = np.array(X)
        y = np.array(y)
        
        # Convert to one-hot
        y_onehot = np.zeros((len(y), vocab_size))
        y_onehot[np.arange(len(y)), y] = 1
        
        logger.info(f"Prepared training data: {X.shape}, labels: {y_onehot.shape}")
        
        return X, y_onehot, vocabulary
    
    def _convert_to_features(self, keypoint_frames: List[Dict]) -> np.ndarray:
        """Convert keypoint frames to feature array"""
        features = []
        
        for frame in keypoint_frames:
            frame_features = []
            
            # Process hands
            for hand_type in ['left', 'right']:
                hand_keypoints = frame['hands'].get(hand_type, [])
                
                # Pad to NUM_HAND_LANDMARKS
                for i in range(NUM_HAND_LANDMARKS):
                    if i < len(hand_keypoints):
                        frame_features.extend([
                            hand_keypoints[i]['x'],
                            hand_keypoints[i]['y'],
                            hand_keypoints[i]['z']
                        ])
                    else:
                        frame_features.extend([0.0, 0.0, 0.0])
            
            # Process pose (placeholder)
            for i in range(NUM_POSE_LANDMARKS):
                frame_features.extend([0.0, 0.0, 0.0, 0.0])
            
            features.append(frame_features)
        
        return np.array(features)


def main():
    """Main function for dataset processing"""
    import argparse
    
    parser = argparse.ArgumentParser(description='Process ISL Dataset')
    parser.add_argument('--dataset_dir', type=str, required=True,
                        help='Directory containing labeled ISL videos')
    parser.add_argument('--output_dir', type=str, required=True,
                        help='Output directory for processed sequences')
    parser.add_argument('--model_path', type=str, default=None,
                        help='Path to MediaPipe hand landmarker model')
    
    args = parser.parse_args()
    
    logging.basicConfig(level=logging.INFO)
    
    processor = ISLDatasetProcessor(model_asset_path=args.model_path)
    dataset_info = processor.process_dataset(args.dataset_dir, args.output_dir)
    
    print(f"\n✓ Dataset processed successfully!")
    print(f"  Total signs: {dataset_info['statistics']['total_signs']}")
    print(f"  Total samples: {dataset_info['statistics']['total_samples']}")
    print(f"  Average frames: {dataset_info['statistics']['avg_frames_per_sample']:.1f}")


if __name__ == '__main__':
    main()

