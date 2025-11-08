# Meeting Management Verification Script (PowerShell)
# Runs comprehensive tests and generates verification report

$ErrorActionPreference = "Stop"

$REPORT_FILE = "verification-report.txt"
$TEST_PATTERN = ".*verify.test.ts"

Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host "HearMeOut Meeting Management Verification" -ForegroundColor Cyan
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host ""
Write-Host "Starting verification tests..." -ForegroundColor Yellow
Write-Host ""

# Run Jest tests
npm test -- --testPathPattern="$TEST_PATTERN" --verbose | Tee-Object -FilePath $REPORT_FILE
$TEST_EXIT_CODE = $LASTEXITCODE

Write-Host ""
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host "Verification Complete" -ForegroundColor Cyan
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host ""

# Parse results from report
$reportContent = Get-Content $REPORT_FILE -Raw
$totalMatch = [regex]::Match($reportContent, 'Tests:\s+(\d+)')
$passedMatch = [regex]::Match($reportContent, '(\d+)\s+passed')
$failedMatch = [regex]::Match($reportContent, '(\d+)\s+failed')

$TOTAL_TESTS = if ($totalMatch.Success) { $totalMatch.Groups[1].Value } else { "0" }
$PASSED_TESTS = if ($passedMatch.Success) { $passedMatch.Groups[1].Value } else { "0" }
$FAILED_TESTS = if ($failedMatch.Success) { $failedMatch.Groups[1].Value } else { "0" }

Write-Host "Test Summary:" -ForegroundColor White
Write-Host "  Total Tests: $TOTAL_TESTS" -ForegroundColor White
Write-Host "  Passed: $PASSED_TESTS" -ForegroundColor Green
Write-Host "  Failed: $FAILED_TESTS" -ForegroundColor $(if ([int]$FAILED_TESTS -gt 0) { "Red" } else { "Green" })
Write-Host ""
Write-Host "Full report saved to: $REPORT_FILE" -ForegroundColor White
Write-Host ""

# Extract failed tests
if ([int]$FAILED_TESTS -gt 0) {
    Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Yellow
    Write-Host "Failed Tests:" -ForegroundColor Yellow
    Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Yellow
    $failedLines = Get-Content $REPORT_FILE | Select-String -Pattern "FAIL|×" -Context 0, 5
    if ($failedLines) {
        $failedLines | ForEach-Object { Write-Host $_ }
    }
    else {
        Write-Host "  (See full report for details)" -ForegroundColor Gray
    }
    Write-Host ""
}

# Exit with test result code
if ($TEST_EXIT_CODE -eq 0) {
    Write-Host "✅ All verification tests passed!" -ForegroundColor Green
    exit 0
}
else {
    Write-Host "❌ Some verification tests failed. See $REPORT_FILE for details." -ForegroundColor Red
    exit 1
}

