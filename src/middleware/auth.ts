import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { upsertUser } from '../db/repository.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import type { AppUser } from '../shared/types.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  appUser?: AppUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing sign-in token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty sign-in token.' });
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid sign-in token.' });
    return;
  }

  try {
    const email = req.user.email ?? '';
    const displayName =
      typeof req.user.name === 'string' && req.user.name.trim()
        ? req.user.name.trim()
        : email.split('@')[0] || 'Operator';
    req.appUser = await upsertUser(
      req.user.uid,
      email,
      displayName,
      req.user.email_verified === true
    );
    next();
  } catch (error) {
    console.error('Error syncing authenticated user:', error);
    res.status(500).json({ error: 'Unable to load account permissions.' });
  }
};

export const requireActiveUser = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }
  if (!req.appUser.isActive) {
    res.status(403).json({
      code: 'ACTIVATION_REQUIRED',
      error: 'Your account requires an Admin activation key before accessing the console.',
    });
    return;
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }
  if (!req.appUser.isActive || req.appUser.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges are required for this action.' });
    return;
  }
  next();
};
