import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { rpOrigins } from './config';
import authRouter from './routes/auth';
import appleRouter from './routes/apple';

const app = express();

// -------------------------------------------------------------------------
// Trust proxy headers (needed when behind nginx/Caddy in production)
// -------------------------------------------------------------------------
app.set('trust proxy', 1);

// -------------------------------------------------------------------------
// CORS
// iOS apps communicate via URLSession/Alamofire — the origin is the RP_ORIGIN.
// -------------------------------------------------------------------------
app.use(
  cors({
    origin: rpOrigins,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

// -------------------------------------------------------------------------
// Body parsing
// -------------------------------------------------------------------------
app.use(express.json({ limit: '1mb' }));

// -------------------------------------------------------------------------
// Rate limiting
// -------------------------------------------------------------------------
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

// Stricter limit on auth endpoints to slow down brute force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts, please try again later.' },
});

app.use(globalLimiter);
app.use('/auth', authLimiter);

// -------------------------------------------------------------------------
// Health check
// -------------------------------------------------------------------------
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// -------------------------------------------------------------------------
// Routes
// -------------------------------------------------------------------------
app.use('/auth', authRouter);
app.use('/', appleRouter);

// -------------------------------------------------------------------------
// 404 handler
// -------------------------------------------------------------------------
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// -------------------------------------------------------------------------
// Global error handler
// -------------------------------------------------------------------------
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
