process.env.NODE_ENV = 'test';
process.env.MONGODB_URI ??= 'mongodb://unused';
process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-000';
process.env.APP_URL = 'http://localhost:5173';
process.env.GOOGLE_CLIENT_ID = 'test-client';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
process.env.BCRYPT_ROUNDS = '4';
