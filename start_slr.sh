#!/bin/bash

# Start Sign Language Recognition System

echo "🎯 Starting Sign Language Recognition System..."
echo ""

# Check if services are already running
if pgrep -f "ts-node-dev.*src/index.ts" > /dev/null; then
    echo "⚠️  Node.js server already running"
else
    echo "📱 Starting Node.js server..."
    cd server
    npm run dev > ../logs/server.log 2>&1 &
    SERVER_PID=$!
    echo "   Node.js server started (PID: $SERVER_PID)"
    echo $SERVER_PID > ../.server.pid
    cd ..
    sleep 3
fi

# Check if ML service is already running
if pgrep -f "python.*app.py" > /dev/null; then
    echo "⚠️  Python ML service already running"
else
    echo "🤖 Starting Python ML service..."
    cd ml_service
    
    # Check if venv exists
    if [ ! -d "venv" ]; then
        echo "   Creating virtual environment..."
        python3 -m venv venv
        source venv/bin/activate
        pip install -r requirements.txt
    else
        source venv/bin/activate
    fi
    
    # Create logs directory
    mkdir -p ../logs
    
    python app.py > ../logs/ml_service.log 2>&1 &
    ML_PID=$!
    echo "   Python ML service started (PID: $ML_PID)"
    echo $ML_PID > ../.ml_service.pid
    cd ..
    sleep 3
fi

# Check if frontend is already running
if pgrep -f "vite" > /dev/null; then
    echo "⚠️  Frontend already running"
else
    echo "🌐 Starting frontend..."
    cd client
    npm run dev > ../logs/client.log 2>&1 &
    CLIENT_PID=$!
    echo "   Frontend started (PID: $CLIENT_PID)"
    echo $CLIENT_PID > ../.client.pid
    cd ..
    sleep 2
fi

echo ""
echo "✅ All services started!"
echo ""
echo "📍 Services running:"
echo "   - Node.js Server: http://localhost:4000"
echo "   - Python ML Service: http://localhost:5000"
echo "   - Frontend: http://localhost:5173"
echo ""
echo "📋 Logs:"
echo "   - Server: logs/server.log"
echo "   - ML Service: logs/ml_service.log"
echo "   - Client: logs/client.log"
echo ""
echo "🛑 To stop all services:"
echo "   ./stop_slr.sh"
echo ""
echo "🎉 System ready! Open http://localhost:5173 in your browser"

