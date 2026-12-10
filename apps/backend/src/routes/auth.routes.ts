import { UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { USER_ROLES } from '@batterypro/shared';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { HttpError, asyncHandler } from '../utils/codes';

const authRouter = Router();

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!email || !password) {
      throw new HttpError(400, 'Email and password are required');
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { dealer: true },
    });

    if (!user || !user.isActive) {
      throw new HttpError(401, 'Invalid email or password');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new HttpError(401, 'Invalid email or password');
    }

    const token = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        dealerId: user.dealerId,
      },
      env.jwtSecret,
      { expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] },
    );

    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          dealerId: user.dealerId,
          dealer: user.dealer,
        },
      },
    });
  }),
);

authRouter.get(
  '/me',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        dealerId: true,
        dealer: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new HttpError(404, 'User not found');
    }

    res.json({ success: true, data: user });
  }),
);

authRouter.get(
  '/users',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        dealerId: true,
        dealer: { select: { id: true, name: true, code: true } },
        createdAt: true,
      },
    });
    res.json({ success: true, data: users });
  }),
);

authRouter.post(
  '/users',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const fullName = String(req.body?.fullName ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phone = req.body?.phone ? String(req.body.phone).trim() : null;
    const password = String(req.body?.password ?? '');
    const role = String(req.body?.role ?? 'STAFF') as UserRole;
    const dealerId = req.body?.dealerId ? String(req.body.dealerId) : null;

    if (!fullName || !email || password.length < 6) {
      throw new HttpError(400, 'Full name, valid email, and password (min 6 chars) are required');
    }

    if (!['ADMIN', 'STAFF', 'DEALER'].includes(role)) {
      throw new HttpError(400, 'Role must be ADMIN, STAFF, or DEALER');
    }

    if (role === 'DEALER' && !dealerId) {
      throw new HttpError(400, 'dealerId is required when creating a DEALER login');
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new HttpError(409, 'A user with this email already exists');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: {
        fullName,
        email,
        phone,
        passwordHash,
        role,
        dealerId: role === 'DEALER' ? dealerId : null,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        dealerId: true,
        createdAt: true,
      },
    });

    res.status(201).json({ success: true, data: created });
  }),
);

authRouter.patch(
  '/users/:id',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
    const updated = await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { isActive },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        isActive: true,
        dealerId: true,
      },
    });
    res.json({ success: true, data: updated });
  }),
);

export { authRouter };
