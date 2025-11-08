#!/usr/bin/env node

/**
 * Mock ML Service for Sign Language Recognition
 * This provides placeholder responses until Python ML service is set up
 */

const http = require('http');
const url = require('url');

const PORT = 5000;

// Mock vocabulary
const vocabulary = [
    "hello", "thank_you", "yes", "no", "please", "sorry",
    "help", "water", "eat", "sleep"
];

// Mock templates for sentence generation
const templates = {
    'how': 'How are you?',
    'what': 'What is your name?',
    'where': 'Where are you from?',
    'thank': 'Thank you!',
    'welcome': 'You are welcome!'
};

// Create simple HTTP server
const server = http.createServer((req, res) => {
    const parsedUrl = url.parse(req.url, true);
    const path = parsedUrl.pathname;
    
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Content-Type', 'application/json');
    
    // Handle OPTIONS (CORS preflight)
    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }
    
    // Health check
    if (path === '/' || path === '/health') {
        res.writeHead(200);
        res.end(JSON.stringify({
            status: 'healthy',
            message: 'Mock ML Service',
            model_loaded: false,
            vocabulary_size: vocabulary.length,
            mode: 'mock'
        }));
        return;
    }
    
    // API docs
    if (path === '/docs') {
        res.writeHead(200);
        res.end(JSON.stringify({
            endpoints: {
                '/health': 'GET - Health check',
                '/recognize': 'POST - Recognize signs',
                '/predict_sign_sentence': 'POST - Predict sentence'
            },
            status: 'Mock mode - Use for testing'
        }));
        return;
    }
    
    // Recognize endpoint
    if (path === '/recognize' || path === '/predict_sign_sentence') {
        if (req.method !== 'POST') {
            res.writeHead(405);
            res.end(JSON.stringify({ error: 'Method not allowed' }));
            return;
        }
        
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const frames = data.frames || [];
                
                console.log(`[Mock ML] Received ${frames.length} frames`);
                
                // Mock prediction with some randomness
                const mockSigns = vocabulary.slice(0, 3); // Random 3 signs
                const mockSentence = `[Mock] ${mockSigns.join(' ').replace(/_/g, ' ')}`;
                const mockConfidence = 0.75 + Math.random() * 0.2;
                
                const result = {
                    recognized_signs: mockSigns,
                    text: mockSentence,
                    sentence: mockSentence,
                    confidence: mockConfidence,
                    timestamp: new Date().toISOString()
                };
                
                res.writeHead(200);
                res.end(JSON.stringify(result));
            } catch (error) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: 'Invalid request', details: error.message }));
            }
        });
        return;
    }
    
    // 404
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('🎯 Mock ML Service (Node.js)');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  Environment: mock');
    console.log(`  Port: ${PORT}`);
    console.log(`  URL: http://localhost:${PORT}`);
    console.log(`  Health: http://localhost:${PORT}/health`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('⚠️  MOCK MODE - Returns placeholder predictions');
    console.log('   Set up Python ML service for real inference');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
});

// Graceful shutdown
process.on('SIGTERM', () => {
    console.log('\nSIGTERM received. Shutting down...');
    server.close(() => {
        console.log('✓ Mock ML service stopped');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('\nSIGINT received. Shutting down...');
    server.close(() => {
        console.log('✓ Mock ML service stopped');
        process.exit(0);
    });
});

