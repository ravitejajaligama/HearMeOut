import '@testing-library/jest-dom';
import '@axe-core/react';

// Mock environment variables
process.env.VITE_API_URL = 'http://localhost:5000';

// Suppress console errors in tests
global.console = {
  ...console,
  error: jest.fn(),
  warn: jest.fn(),
};

