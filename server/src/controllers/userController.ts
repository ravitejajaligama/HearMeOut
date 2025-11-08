import { Request, Response } from 'express';
import { validationResult } from 'express-validator';
import User from '../models/User';

/**
 * Get current user profile
 * GET /user/me
 * Requires authentication
 */
export const getMe = async (req: Request, res: Response): Promise<void> => {
  try {
    // User ID is attached by authMiddleware
    if (!req.user || !req.user.id) {
      res.status(401).json({
        error: 'Authentication required',
      });
      return;
    }

    // Find user by ID
    const user = await User.findById(req.user.id).select('-password');

    if (!user) {
      res.status(404).json({
        error: 'User not found',
      });
      return;
    }

    // Return user profile wrapped in { user } object to match frontend expectations
    res.status(200).json({
      user: user.toProfileJSON(),
    });
  } catch (error: any) {
    console.error('Get user profile error:', error);
    res.status(500).json({
      error: 'Failed to fetch user profile',
      message: error.message,
    });
  }
};

/**
 * Update user preferences
 * PUT /user/preferences
 * Requires authentication
 * Body: partial preferences object (e.g., { fontSize: "large" })
 */
export const updatePreferences = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    // Validate request
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        error: 'Validation failed',
        details: errors.array(),
      });
      return;
    }

    // User ID is attached by authMiddleware
    if (!req.user || !req.user.id) {
      res.status(401).json({
        error: 'Authentication required',
      });
      return;
    }

    const { fontSize, contrast, signLanguage } = req.body;

    // Find user
    const user = await User.findById(req.user.id);

    if (!user) {
      res.status(404).json({
        error: 'User not found',
      });
      return;
    }

    // Update only the provided preference fields
    if (fontSize !== undefined) {
      user.preferences.fontSize = fontSize;
    }
    if (contrast !== undefined) {
      user.preferences.contrast = contrast;
    }
    if (signLanguage !== undefined) {
      user.preferences.signLanguage = signLanguage;
    }

    // Save updated user
    await user.save();

    // Return updated preferences
    res.status(200).json({
      preferences: user.preferences,
    });
  } catch (error: any) {
    console.error('Update preferences error:', error);
    
    // Handle validation errors from Mongoose
    if (error.name === 'ValidationError') {
      res.status(400).json({
        error: 'Invalid preference values',
        message: error.message,
      });
      return;
    }

    res.status(500).json({
      error: 'Failed to update preferences',
      message: error.message,
    });
  }
};

/**
 * Update user profile (name, etc.)
 * PUT /user/profile
 * Requires authentication
 * Body: { name? }
 */
export const updateProfile = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    // Validate request
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        error: 'Validation failed',
        details: errors.array(),
      });
      return;
    }

    // User ID is attached by authMiddleware
    if (!req.user || !req.user.id) {
      res.status(401).json({
        error: 'Authentication required',
      });
      return;
    }

    const { name } = req.body;

    // Find and update user
    const user = await User.findById(req.user.id);

    if (!user) {
      res.status(404).json({
        error: 'User not found',
      });
      return;
    }

    // Update profile fields
    if (name !== undefined) {
      user.name = name;
    }

    await user.save();

    // Return updated profile
    res.status(200).json(user.toProfileJSON());
  } catch (error: any) {
    console.error('Update profile error:', error);
    res.status(500).json({
      error: 'Failed to update profile',
      message: error.message,
    });
  }
};

