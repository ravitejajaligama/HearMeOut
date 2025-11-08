#!/usr/bin/env python3
"""
Script to download and prepare WLASL pre-trained model
"""

import os
import sys
import requests
import zipfile
from pathlib import Path

# Create models directory
models_dir = Path('models')
models_dir.mkdir(exist_ok=True)

def download_file(url: str, destination: str):
    """Download file with progress bar"""
    print(f"Downloading {url}...")
    response = requests.get(url, stream=True)
    total_size = int(response.headers.get('content-length', 0))
    
    with open(destination, 'wb') as f:
        downloaded = 0
        for chunk in response.iter_content(chunk_size=8192):
            if chunk:
                f.write(chunk)
                downloaded += len(chunk)
                if total_size > 0:
                    percent = (downloaded / total_size) * 100
                    print(f"\rProgress: {percent:.1f}%", end='', flush=True)
    print("\n✓ Download complete!")

def download_wlasl_model():
    """Download WLASL pre-trained model"""
    print("=" * 60)
    print("WLASL Pre-trained Model Downloader")
    print("=" * 60)
    
    # Check if model already exists
    model_path = models_dir / 'isl_model_final.h5'
    if model_path.exists():
        print(f"✓ Model already exists at {model_path}")
        response = input("Download again? (y/N): ")
        if response.lower() != 'y':
            return
    
    print("\n⚠️  Note: Official WLASL model download requires:")
    print("  1. GitHub account access")
    print("  2. Following their license terms")
    print("  3. Model conversion to TensorFlow format\n")
    
    print("Alternative Options:")
    print("1. Download from HuggingFace (if available)")
    print("2. Use MediaPipe Gesture Recognizer (built-in)")
    print("3. Train custom model with your vocabulary\n")
    
    choice = input("Choose option (1/2/3) or press Enter to skip: ")
    
    if choice == '1':
        print("\n📦 To download from HuggingFace:")
        print("  1. Visit: https://huggingface.co/models?search=sign+language")
        print("  2. Search for 'ASL' or 'sign language' models")
        print("  3. Download model weights")
        print("  4. Convert to TensorFlow format if needed")
        
    elif choice == '2':
        print("\n✅ Using MediaPipe Gesture Recognizer")
        print("   This is already integrated in the frontend!")
        print("   No backend model needed - works client-side.")
        
    elif choice == '3':
        print("\n📚 To train custom model:")
        print("  1. Collect sign language data (video + labels)")
        print("  2. Extract keypoints using MediaPipe")
        print("  3. Train using train_isl_model.py")
        print("  4. See TRAINING_GUIDE.md for details")
    
    else:
        print("\n✓ Using placeholder model for now.")
        print("   Update model path in app.py when ready!")

if __name__ == '__main__':
    download_wlasl_model()

