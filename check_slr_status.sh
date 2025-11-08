#!/bin/bash

# Quick Script to Check Sign Language Recognition Status
# Usage: ./check_slr_status.sh

echo "╔═══════════════════════════════════════════════════════════════╗"
echo "║     Sign Language Recognition (SLR) Status Check             ║"
echo "╚═══════════════════════════════════════════════════════════════╝"
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check Frontend
echo "📱 Checking Frontend (http://localhost:5174)..."
if curl -s -f http://localhost:5174 > /dev/null 2>&1; then
    echo -e "${GREEN}✓ Frontend is running${NC}"
else
    echo -e "${RED}✗ Frontend is NOT running${NC}"
    echo "   → Start with: cd client && npm run dev"
fi
echo ""

# Check Backend
echo "🔧 Checking Backend (http://localhost:4000)..."
BACKEND_STATUS=$(curl -s http://localhost:4000/health 2>/dev/null)
if [ $? -eq 0 ] && [ ! -z "$BACKEND_STATUS" ]; then
    echo -e "${GREEN}✓ Backend is running${NC}"
    echo "   Response: $BACKEND_STATUS"
else
    echo -e "${RED}✗ Backend is NOT running${NC}"
    echo "   → Start with: cd server && npm run dev"
fi
echo ""

# Check ML Service
echo "🤖 Checking ML Service (http://localhost:5000)..."
ML_STATUS=$(curl -s http://localhost:5000/health 2>/dev/null)
if [ $? -eq 0 ] && [ ! -z "$ML_STATUS" ]; then
    echo -e "${GREEN}✓ ML Service is running${NC}"
    echo "   Response: $ML_STATUS"
    
    # Check if it's mock mode or real
    if echo "$ML_STATUS" | grep -q "mock\|Mock\|MOCK" 2>/dev/null; then
        echo -e "   ${YELLOW}⚠ ML Service is in MOCK mode (predictions will be random)${NC}"
    fi
else
    echo -e "${RED}✗ ML Service is NOT running${NC}"
    echo "   → Start with: cd ml_service && python app.py"
fi
echo ""

# Check if processes are running
echo "🔍 Checking running processes..."
echo ""

# Check for Vite (Frontend)
if pgrep -f "vite" > /dev/null; then
    echo -e "${GREEN}✓ Vite (Frontend) process is running${NC}"
else
    echo -e "${RED}✗ Vite (Frontend) process NOT found${NC}"
fi

# Check for Node server (Backend)
if pgrep -f "ts-node-dev.*server\|node.*server" > /dev/null; then
    echo -e "${GREEN}✓ Node Server (Backend) process is running${NC}"
else
    echo -e "${RED}✗ Node Server (Backend) process NOT found${NC}"
fi

# Check for Python ML service
if pgrep -f "python.*app.py\|python3.*app.py" > /dev/null; then
    echo -e "${GREEN}✓ Python ML Service process is running${NC}"
else
    echo -e "${RED}✗ Python ML Service process NOT found${NC}"
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📋 Next Steps:"
echo ""
echo "1. If all services show ✓, open: http://localhost:5174"
echo "2. Open browser console (F12) and look for [SLR] messages"
echo "3. Join a meeting and enable your camera"
echo "4. Hold hands up to camera and watch for SLR messages"
echo ""
echo "📖 For detailed testing guide, see: HOW_TO_TEST_SLR.md"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

