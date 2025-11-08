/**
 * Accessibility utilities
 */

/**
 * Apply accessibility preferences to document body
 */
export function applyAccessibilityPreferences(preferences: {
  fontSize: 'small' | 'medium' | 'large';
  contrast: 'normal' | 'high';
}) {
  const body = document.body;
  
  // Apply font size
  body.setAttribute('data-font-size', preferences.fontSize);
  
  // Apply contrast
  body.setAttribute('data-contrast', preferences.contrast);
}

/**
 * Remove accessibility preferences from document body
 */
export function removeAccessibilityPreferences() {
  const body = document.body;
  body.removeAttribute('data-font-size');
  body.removeAttribute('data-contrast');
}

/**
 * Announce message to screen readers using aria-live region
 */
export function announceToScreenReader(message: string, priority: 'polite' | 'assertive' = 'polite') {
  // Create or update aria-live region
  let liveRegion = document.getElementById('aria-live-region');
  
  if (!liveRegion) {
    liveRegion = document.createElement('div');
    liveRegion.id = 'aria-live-region';
    liveRegion.setAttribute('aria-live', priority);
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.className = 'sr-only';
    document.body.appendChild(liveRegion);
  }
  
  // Update announcement
  liveRegion.setAttribute('aria-live', priority);
  liveRegion.textContent = message;
  
  // Clear after announcement
  setTimeout(() => {
    if (liveRegion) {
      liveRegion.textContent = '';
    }
  }, 1000);
}

/**
 * Get keyboard navigation instructions
 */
export function getKeyboardInstructions(): string {
  return 'Use Tab to navigate, Enter or Space to activate, and Escape to close dialogs.';
}

