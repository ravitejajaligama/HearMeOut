#!/bin/bash

# Sign Language Recognition (SLR) Setup Script

echo "🎯 Setting up Sign Language Recognition System..."
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "❌ Node.js not found. Please install Node.js first."
    exit 1
fi

echo "✅ Node.js found: $(node --version)"

# Check Python
if ! command -v python3 &> /dev/null; then
    echo "❌ Python3 not found. Please install Python3 first."
    exit 1
fi

echo "✅ Python3 found: $(python3 --version)"
echo ""

# Install frontend dependencies
echo "📦 Installing frontend dependencies..."
cd client
npm install @mediapipe/tasks-vision axios
cd ..

# Install backend dependencies
echo "📦 Installing backend dependencies..."
cd server
npm install axios
cd ..

# Setup Python ML service
echo "🐍 Setting up Python ML service..."
cd ml_service

# Create virtual environment
if [ ! -d "venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv venv
fi

# Activate virtual environment
source venv/bin/activate

# Install Python dependencies
echo "Installing Python dependencies..."
pip install -r requirements.txt

cd ..

echo ""
echo "✅ Setup complete!"
echo ""
echo "📋 To run the system:"
echo ""
echo "1. Start Node.js server:"
echo "   cd server && npm run dev"
echo ""
echo "2. Start Python ML service (in a new terminal):"
echo "   cd ml_service && source venv/bin/activate && python app.py"
echo ""
echo "3. Start frontend (in another terminal):"
echo "   cd client && npm run dev"
echo ""
echo "4. Open browser and create/join a meeting"
echo ""
echo "🎉 Sign Language Recognition is ready!"

