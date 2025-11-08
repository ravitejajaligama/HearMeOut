import mongoose, { Document, Schema } from 'mongoose';
import bcrypt from 'bcryptjs';
import config from '../config';

// User preferences interface
export interface IUserPreferences {
  fontSize: 'small' | 'medium' | 'large';
  contrast: 'normal' | 'high';
  signLanguage: 'none' | 'isl'; // ISL (Indian Sign Language) as the standard
}

// User document interface
export interface IUser extends Document {
  email: string;
  password: string;
  name?: string;
  preferences: IUserPreferences;
  createdAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
  toProfileJSON(): {
    id: string;
    email: string;
    name?: string;
    preferences: IUserPreferences;
  };
}

// Default preferences
const defaultPreferences: IUserPreferences = {
  fontSize: 'medium',
  contrast: 'normal',
  signLanguage: 'none',
};

// User schema definition
const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters long'],
      select: true, // We'll manually exclude it in queries when needed
    },
    name: {
      type: String,
      trim: true,
    },
    preferences: {
      fontSize: {
        type: String,
        enum: ['small', 'medium', 'large'],
        default: 'medium',
      },
      contrast: {
        type: String,
        enum: ['normal', 'high'],
        default: 'normal',
      },
      signLanguage: {
        type: String,
        enum: ['none', 'isl'], // ISL (Indian Sign Language) as the standard
        default: 'none',
      },
    },
  },
  {
    timestamps: true, // Automatically adds createdAt and updatedAt
  }
);

// Hash password before saving
userSchema.pre('save', async function (next) {
  // Only hash the password if it has been modified (or is new)
  if (!this.isModified('password')) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(config.bcrypt.saltRounds);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

// Method to compare passwords
userSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  try {
    return await bcrypt.compare(candidatePassword, this.password);
  } catch (error) {
    return false;
  }
};

// Method to return user profile without password
userSchema.methods.toProfileJSON = function () {
  return {
    id: this._id.toString(),
    email: this.email,
    name: this.name,
    preferences: this.preferences,
  };
};

// Create and export the User model
const User = mongoose.model<IUser>('User', userSchema);

export default User;

