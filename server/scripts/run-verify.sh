#!/bin/bash

# Meeting Management Verification Script
# Runs comprehensive tests and generates verification report

set -e  # Exit on error

REPORT_FILE="verification-report.txt"
TEST_PATTERN=".*verify.test.ts"

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "HearMeOut Meeting Management Verification"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Starting verification tests..."
echo ""

# Run Jest tests
npm test -- --testPathPattern="$TEST_PATTERN" --verbose > "$REPORT_FILE" 2>&1
TEST_EXIT_CODE=$?

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Verification Complete"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Parse results
TOTAL_TESTS=$(grep -oP 'Tests:\s+\K\d+' "$REPORT_FILE" | tail -1 || echo "0")
PASSED_TESTS=$(grep -oP 'Tests:\s+\K\d+.*passed' "$REPORT_FILE" | grep -oP '\d+(?=\s+passed)' || echo "0")
FAILED_TESTS=$(grep -oP 'Tests:\s+.*\K\d+(?=\s+failed)' "$REPORT_FILE" || echo "0")

echo "Test Summary:"
echo "  Total Tests: $TOTAL_TESTS"
echo "  Passed: $PASSED_TESTS"
echo "  Failed: $FAILED_TESTS"
echo ""
echo "Full report saved to: $REPORT_FILE"
echo ""

# Extract failed tests
if [ "$FAILED_TESTS" -gt 0 ]; then
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "Failed Tests:"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  grep -A 10 "FAIL\|×" "$REPORT_FILE" || echo "  (See full report for details)"
  echo ""
fi

# Exit with test result code
if [ $TEST_EXIT_CODE -eq 0 ]; then
  echo "✅ All verification tests passed!"
  exit 0
else
  echo "❌ Some verification tests failed. See $REPORT_FILE for details."
  exit 1
fi

