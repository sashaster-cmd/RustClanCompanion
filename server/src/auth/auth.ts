import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import type { Role, UserDto } from '@shared/types';

export interface AuthPayload {
  sub: string;
  username: string;
  role: Role;
}

export interface AuthedRequest extends Request {
  user?: UserDto;
}

export function signToken(user: UserDto): string {
  const payload: AuthPayload = { sub: user.id, username: user.username, role: user.role };
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '30d' });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === 'string' || !decoded.sub) return null;
    return {
      sub: String(decoded.sub),
      username: String((decoded as { username?: string }).username || ''),
      role: (decoded as { role?: Role }).role === 'admin' ? 'admin' : 'member',
    };
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.header('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    res.status(401).json({ ok: false, error: 'Нужно войти в аккаунт.' });
    return;
  }
  req.user = {
    id: payload.sub,
    username: payload.username,
    displayName: payload.username,
    role: payload.role,
  };
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ ok: false, error: 'Нужны права администратора клана.' });
    return;
  }
  next();
}
