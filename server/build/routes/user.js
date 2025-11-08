"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const express_validator_1 = require("express-validator");
const userController_1 = require("../controllers/userController");
const authMiddleware_1 = require("../middleware/authMiddleware");
const router = (0, express_1.Router)();
// All user routes require authentication
router.use(authMiddleware_1.authMiddleware);
/**
 * @route   GET /user/me
 * @desc    Get current user profile
 * @access  Private (requires JWT)
 */
router.get('/me', userController_1.getMe);
/**
 * @route   PUT /user/preferences
 * @desc    Update user preferences
 * @access  Private (requires JWT)
 */
router.put('/preferences', [
    (0, express_validator_1.body)('fontSize')
        .optional()
        .isIn(['small', 'medium', 'large'])
        .withMessage('fontSize must be one of: small, medium, large'),
    (0, express_validator_1.body)('contrast')
        .optional()
        .isIn(['normal', 'high'])
        .withMessage('contrast must be one of: normal, high'),
    (0, express_validator_1.body)('signLanguage')
        .optional()
        .isIn(['none', 'isl'])
        .withMessage('signLanguage must be either "none" or "isl" (Indian Sign Language)'),
], userController_1.updatePreferences);
/**
 * @route   PUT /user/profile
 * @desc    Update user profile (name, etc.)
 * @access  Private (requires JWT)
 */
router.put('/profile', [
    (0, express_validator_1.body)('name')
        .optional()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage('Name must be between 1 and 100 characters'),
], userController_1.updateProfile);
exports.default = router;
