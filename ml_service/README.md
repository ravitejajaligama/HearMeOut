# Sign Language Recognition (SLR) Service

Real-time sign language recognition using CNN-LSTM deep learning model.

## Architecture

- **CNN layers**: Extract spatial features from each frame's keypoints
- **LSTM layers**: Model temporal sequences of gestures
- **Input**: Hand and pose landmarks from MediaPipe
- **Output**: Predicted sign text with confidence score

## Setup

1. Install Python 3.9+

2. Create virtual environment:
```bash
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
```

3. Install dependencies:
```bash
pip install -r requirements.txt
```

4. Run the server:
```bash
python app.py
```

The server will start on `http://localhost:5000`

## API Endpoints

### WebSocket (Real-time)
- `ws://localhost:5000/ws` - Real-time recognition

### REST
- `GET /` - API info
- `GET /health` - Health check
- `POST /recognize` - Batch recognition

## Model Training

To train your own model:

1. Collect labeled keypoint data for your sign vocabulary
2. Prepare training sequences (SEQUENCE_LENGTH frames)
3. Train using TensorFlow/Keras
4. Save model as `models/sign_language_model.h5`

## Configuration

Edit `app.py` to configure:
- `CONFIDENCE_THRESHOLD`: Minimum confidence to display result (default: 0.85)
- `SEQUENCE_LENGTH`: Number of frames per sequence (default: 30)
- `SIGN_VOCABULARY`: List of recognized signs

## Notes

- The provided model is a placeholder architecture
- Replace with your trained model for production use
- Add proper validation and error handling for deployment

