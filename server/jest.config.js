module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests', '<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/index.ts',
  ],
  coverageDirectory: 'coverage',
  verbose: true,
  forceExit: true,
  clearMocks: true,
  resetMocks: true,
  restoreMocks: true,
  // Transform nanoid for Jest compatibility
  transformIgnorePatterns: [
    'node_modules/(?!(nanoid)/)',
  ],
  moduleNameMapper: {
    // Mock nanoid to use crypto directly in tests
    '^nanoid$': '<rootDir>/tests/mocks/nanoid.js',
  },
};

