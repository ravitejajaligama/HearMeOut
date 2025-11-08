"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.login = exports.register = void 0;
const express_validator_1 = require("express-validator");
const User_1 = __importDefault(require("../models/User"));
const jwt_1 = require("../utils/jwt");
/**
 * Register a new user
 * POST /auth/register
 * Body: { email, password, name? }
 */
const register = async (req, res) => {
    try {
        // Validate request
        const errors = (0, express_validator_1.validationResult)(req);
        if (!errors.isEmpty()) {
            res.status(400).json({
                error: 'Validation failed',
                details: errors.array(),
            });
            return;
        }
        const { email, password, name } = req.body;
        // Check if user already exists
        const existingUser = await User_1.default.findOne({ email: email.toLowerCase() });
        if (existingUser) {
            res.status(409).json({
                error: 'Email already registered',
            });
            return;
        }
        // Create new user (password will be hashed by pre-save hook)
        const user = new User_1.default({
            email: email.toLowerCase(),
            password,
            name,
        });
        await user.save();
        // Generate JWT token
        const token = (0, jwt_1.signToken)(user._id.toString(), user.email);
        // Return token and user profile
        res.status(201).json({
            token,
            user: user.toProfileJSON(),
        });
    }
    catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({
            error: 'Registration failed',
            message: error.message,
        });
    }
};
exports.register = register;
/**
 * Login an existing user
 * POST /auth/login
 * Body: { email, password }
 */
const login = async (req, res) => {
    try {
        // Validate request
        const errors = (0, express_validator_1.validationResult)(req);
        if (!errors.isEmpty()) {
            res.status(400).json({
                error: 'Validation failed',
                details: errors.array(),
            });
            return;
        }
        const { email, password } = req.body;
        // Find user by email
        const user = await User_1.default.findOne({ email: email.toLowerCase() }).select('+password');
        if (!user) {
            res.status(401).json({
                error: 'Invalid credentials',
            });
            return;
        }
        // Verify password
        const isPasswordValid = await user.comparePassword(password);
        if (!isPasswordValid) {
            res.status(401).json({
                error: 'Invalid credentials',
            });
            return;
        }
        // Generate JWT token
        const token = (0, jwt_1.signToken)(user._id.toString(), user.email);
        // Return token and user profile
        res.status(200).json({
            token,
            user: user.toProfileJSON(),
        });
    }
    catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            error: 'Login failed',
            message: error.message,
        });
    }
};
exports.login = login;
