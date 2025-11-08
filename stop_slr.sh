#!/bin/bash

# Stop Sign Language Recognition System

echo "🛑 Stopping Sign Language Recognition System..."
echo ""

# Stop services by PID if files exist
if [ -f .server.pid ]; then
    SERVER_PID=$(cat .server.pid)
    if ps -p $SERVER_PID > /dev/null 2>&1; then
        kill $SERVER_PID
        echo "✅ Stopped Node.js server (PID: $SERVER_PID)"
    fi
    rm .server.pid
fi

if [ -f .ml_service.pid ]; then
    ML_PID=$(cat .ml_service.pid)
    if ps -p $ML_PID > /dev/null 2>&1; then
        kill $ML_PID
        echo "✅ Stopped Python ML service (PID: $ML_PID)"
    fi
    rm .ml_service.pid
fi

if [ -f .client.pid ]; then
    CLIENT_PID=$(cat .client.pid)
    if ps -p $CLIENT_PID > /dev/null 2>&1; then
        kill $CLIENT_PID
        echo "✅ Stopped frontend (PID: $CLIENT_PID)"
    fi
    rm .client.pid
fi

# Kill any remaining processes
pkill -f "ts-node-dev.*src/index.ts" 2>/dev/null
pkill -f "python.*app.py" 2>/dev/null
pkill -f "vite" 2>/dev/null

echo ""
echo "✅ All services stopped!"
echo ""

