import { Router, Request, Response } from 'express';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
  AuthenticatorTransportFuture,
} from '@simplewebauthn/server/script/deps';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { config, rpOrigins } from '../config';
import { setChallenge, consumeChallenge } from '../challengeStore';
import {
  getUserByUsername,
  getUserById,
  createUser,
  getCredentialsByUserId,
  getCredentialById,
  saveCredential,
  updateCredentialCounter,
} from '../db';
import { requireAuth, signToken } from '../middleware/auth';
import type { StoredCredential } from '../types';

const router = Router();

// -------------------------------------------------------------------------
// Validation schemas
// -------------------------------------------------------------------------
const registerBeginSchema = z.object({
  username: z.string().min(1).max(256),
  displayName: z.string().min(1).max(256),
});

const registerCompleteSchema = z.object({
  username: z.string().min(1).max(256),
  credential: z.record(z.unknown()),
});

const loginBeginSchema = z.object({
  username: z.string().min(1).max(256),
});

const loginCompleteSchema = z.object({
  username: z.string().min(1).max(256),
  credential: z.record(z.unknown()),
});

// -------------------------------------------------------------------------
// POST /auth/register/begin
// -------------------------------------------------------------------------
router.post('/register/begin', async (req: Request, res: Response) => {
  const parsed = registerBeginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }

  const { username, displayName } = parsed.data;

  let user = await getUserByUsername(username);
  if (!user) {
    user = await createUser({
      id: uuidv4(),
      username,
      displayName,
      createdAt: Date.now(),
    });
  }

  const existingCredentials = await getCredentialsByUserId(user.id);

  const options = await generateRegistrationOptions({
    rpName: config.RP_NAME,
    rpID: config.RP_ID,
    userName: username,
    userDisplayName: displayName,
    userID: new TextEncoder().encode(user.id),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
      authenticatorAttachment: 'platform',
    },
    supportedAlgorithmIDs: [-7, -257],
    excludeCredentials: existingCredentials.map((cred) => ({
      id: cred.id,
      transports: cred.transports,
    })),
    attestationType: 'none',
  });

  setChallenge(username, options.challenge);
  res.json(options);
});

// -------------------------------------------------------------------------
// POST /auth/register/complete
// -------------------------------------------------------------------------
router.post('/register/complete', async (req: Request, res: Response) => {
  const parsed = registerCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }

  const { username, credential } = parsed.data;

  const user = await getUserByUsername(username);
  if (!user) {
    res.status(404).json({ error: 'User not found. Call register/begin first.' });
    return;
  }

  const expectedChallenge = consumeChallenge(username);
  if (!expectedChallenge) {
    res.status(400).json({ error: 'Challenge expired or not found. Start registration again.' });
    return;
  }

  try {
    console.log({
      response: credential as unknown as RegistrationResponseJSON,
      expectedChallenge,
      expectedOrigin: rpOrigins,
      expectedRPID: config.RP_ID,
      requireUserVerification: true,
    })
    const verification = await verifyRegistrationResponse({
      response: credential as unknown as RegistrationResponseJSON,
      expectedChallenge,
      expectedOrigin: rpOrigins,
      expectedRPID: config.RP_ID,
      requireUserVerification: true,
    });
    console.log("success")

    if (!verification.verified || !verification.registrationInfo) {
      res.status(400).json({ error: 'Registration verification failed' });
      return;
    }

    const { credentialID, credentialPublicKey, counter, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

    const storedCredential: StoredCredential = {
      id: credentialID,
      userId: user.id,
      publicKey: isoBase64URL.fromBuffer(Buffer.from(credentialPublicKey)),
      counter,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports:
        ((credential.response as Record<string, unknown>)?.transports as AuthenticatorTransportFuture[]) ?? [],
      createdAt: Date.now(),
      lastUsedAt: null,
    };

    await saveCredential(storedCredential);

    const token = signToken(user.id, user.username);
    res.json({
      verified: true,
      token,
      user: { id: user.id, username: user.username, displayName: user.displayName },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Registration error:', message);
    res.status(400).json({ error: `Registration failed: ${message}` });
  }
});

// -------------------------------------------------------------------------
// POST /auth/login/begin
// -------------------------------------------------------------------------
router.post('/login/begin', async (req: Request, res: Response) => {
  const parsed = loginBeginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }

  const { username } = parsed.data;

  const user = await getUserByUsername(username);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const credentials = await getCredentialsByUserId(user.id);
  if (credentials.length === 0) {
    res.status(400).json({ error: 'No passkeys registered for this user' });
    return;
  }

  const options = await generateAuthenticationOptions({
    rpID: config.RP_ID,
    userVerification: 'required',
    allowCredentials: credentials.map((cred) => ({
      id: cred.id,
      transports: cred.transports,
    })),
  });

  setChallenge(username, options.challenge);
  res.json(options);
});

// -------------------------------------------------------------------------
// POST /auth/login/complete
// -------------------------------------------------------------------------
router.post('/login/complete', async (req: Request, res: Response) => {
  const parsed = loginCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }

  const { username, credential } = parsed.data;

  const user = await getUserByUsername(username);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const expectedChallenge = consumeChallenge(username);
  if (!expectedChallenge) {
    res.status(400).json({ error: 'Challenge expired or not found. Start login again.' });
    return;
  }

  const credentialId = credential.id as string;
  const storedCredential = await getCredentialById(credentialId);

  if (!storedCredential || storedCredential.userId !== user.id) {
    res.status(400).json({ error: 'Credential not found or does not belong to this user' });
    return;
  }

  try {
    const verification = await verifyAuthenticationResponse({
      response: credential as unknown as AuthenticationResponseJSON,
      expectedChallenge,
      expectedOrigin: rpOrigins,
      expectedRPID: config.RP_ID,
      requireUserVerification: true,
      authenticator: {
        credentialID: storedCredential.id,
        credentialPublicKey: Buffer.from(isoBase64URL.toBuffer(storedCredential.publicKey)),
        counter: storedCredential.counter,
        transports: storedCredential.transports,
      },
    });

    if (!verification.verified) {
      res.status(401).json({ error: 'Authentication verification failed' });
      return;
    }

    await updateCredentialCounter(storedCredential.id, verification.authenticationInfo.newCounter);

    const token = signToken(user.id, user.username);
    res.json({
      verified: true,
      token,
      user: { id: user.id, username: user.username, displayName: user.displayName },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Authentication error:', message);
    res.status(400).json({ error: `Authentication failed: ${message}` });
  }
});

// -------------------------------------------------------------------------
// GET /auth/me
// -------------------------------------------------------------------------
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  const user = req.userId ? await getUserById(req.userId) : null;
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const credentials = await getCredentialsByUserId(user.id);
  res.json({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    createdAt: user.createdAt,
    passkeys: credentials.map((c) => ({
      id: c.id,
      deviceType: c.deviceType,
      backedUp: c.backedUp,
      createdAt: c.createdAt,
      lastUsedAt: c.lastUsedAt,
    })),
  });
});

export default router;
