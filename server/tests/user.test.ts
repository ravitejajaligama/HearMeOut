import request from 'supertest';
import app from '../src/app';
import User from '../src/models/User';
import { setupTestDB, clearTestDB, teardownTestDB } from './setup';

// Setup and teardown
beforeAll(async () => {
  await setupTestDB();
});

afterEach(async () => {
  await clearTestDB();
});

afterAll(async () => {
  await teardownTestDB();
});

describe('User Endpoints', () => {
  let authToken: string;
  let userId: string;

  beforeEach(async () => {
    // Register a user and get auth token
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'user@example.com',
        password: 'Password123',
        name: 'Test User',
      });

    authToken = response.body.token;
    userId = response.body.user.id;
  });

  describe('GET /user/me', () => {
    it('should get current user profile with valid token', async () => {
      const response = await request(app)
        .get('/user/me')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('email', 'user@example.com');
      expect(response.body).toHaveProperty('name', 'Test User');
      expect(response.body).toHaveProperty('preferences');
      expect(response.body).not.toHaveProperty('password');
    });

    it('should return 401 without authorization header', async () => {
      const response = await request(app)
        .get('/user/me')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return 401 with invalid token', async () => {
      const response = await request(app)
        .get('/user/me')
        .set('Authorization', 'Bearer invalid-token')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return 401 with malformed authorization header', async () => {
      const response = await request(app)
        .get('/user/me')
        .set('Authorization', 'InvalidFormat token')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return user with default preferences', async () => {
      const response = await request(app)
        .get('/user/me')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.preferences).toEqual({
        fontSize: 'medium',
        contrast: 'normal',
        signLanguage: 'none',
      });
    });
  });

  describe('PUT /user/preferences', () => {
    it('should update fontSize preference', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ fontSize: 'large' })
        .expect(200);

      expect(response.body).toHaveProperty('preferences');
      expect(response.body.preferences.fontSize).toBe('large');
      expect(response.body.preferences.contrast).toBe('normal'); // Unchanged
      expect(response.body.preferences.signLanguage).toBe('none'); // Unchanged

      // Verify in database
      const user = await User.findById(userId);
      expect(user?.preferences.fontSize).toBe('large');
    });

    it('should update contrast preference', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ contrast: 'high' })
        .expect(200);

      expect(response.body.preferences.contrast).toBe('high');
    });

    it('should update signLanguage preference', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ signLanguage: 'isl' })
        .expect(200);

      expect(response.body.preferences.signLanguage).toBe('isl');
    });

    it('should update multiple preferences at once', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          fontSize: 'small',
          contrast: 'high',
          signLanguage: 'isl',
        })
        .expect(200);

      expect(response.body.preferences).toEqual({
        fontSize: 'small',
        contrast: 'high',
        signLanguage: 'isl',
      });
    });

    it('should return 400 for invalid fontSize value', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ fontSize: 'extra-large' })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should return 400 for invalid contrast value', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ contrast: 'medium' })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should return 400 for invalid signLanguage value', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ signLanguage: 'asl' }) // 'asl' is no longer valid, only 'none' and 'isl' are allowed
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should return 401 without authorization', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .send({ fontSize: 'large' })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle partial updates correctly', async () => {
      // First update
      await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ fontSize: 'large' })
        .expect(200);

      // Second update (different field)
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ contrast: 'high' })
        .expect(200);

      // Both updates should be preserved
      expect(response.body.preferences.fontSize).toBe('large');
      expect(response.body.preferences.contrast).toBe('high');
    });

    it('should accept empty body and return current preferences', async () => {
      const response = await request(app)
        .put('/user/preferences')
        .set('Authorization', `Bearer ${authToken}`)
        .send({})
        .expect(200);

      expect(response.body.preferences).toEqual({
        fontSize: 'medium',
        contrast: 'normal',
        signLanguage: 'none',
      });
    });
  });

  describe('PUT /user/profile', () => {
    it('should update user name', async () => {
      const response = await request(app)
        .put('/user/profile')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'Updated Name' })
        .expect(200);

      expect(response.body.name).toBe('Updated Name');
      expect(response.body.email).toBe('user@example.com'); // Unchanged

      // Verify in database
      const user = await User.findById(userId);
      expect(user?.name).toBe('Updated Name');
    });

    it('should return 401 without authorization', async () => {
      const response = await request(app)
        .put('/user/profile')
        .send({ name: 'Updated Name' })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });
  });
});

