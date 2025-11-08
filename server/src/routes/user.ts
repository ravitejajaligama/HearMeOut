import { Router } from 'express';
import { body } from 'express-validator';
import { getMe, updatePreferences, updateProfile } from '../controllers/userController';
import { authMiddleware } from '../middleware/authMiddleware';

const router = Router();

// All user routes require authentication
router.use(authMiddleware);

/**
 * @route   GET /user/me
 * @desc    Get current user profile
 * @access  Private (requires JWT)
 */
router.get('/me', getMe);

/**
 * @route   PUT /user/preferences
 * @desc    Update user preferences
 * @access  Private (requires JWT)
 */
router.put(
  '/preferences',
  [
    body('fontSize')
      .optional()
      .isIn(['small', 'medium', 'large'])
      .withMessage('fontSize must be one of: small, medium, large'),
    body('contrast')
      .optional()
      .isIn(['normal', 'high'])
      .withMessage('contrast must be one of: normal, high'),
    body('signLanguage')
      .optional()
      .isIn(['none', 'isl'])
      .withMessage('signLanguage must be either "none" or "isl" (Indian Sign Language)'),
  ],
  updatePreferences
);

/**
 * @route   PUT /user/profile
 * @desc    Update user profile (name, etc.)
 * @access  Private (requires JWT)
 */
router.put(
  '/profile',
  [
    body('name')
      .optional()
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage('Name must be between 1 and 100 characters'),
  ],
  updateProfile
);

export default router;

