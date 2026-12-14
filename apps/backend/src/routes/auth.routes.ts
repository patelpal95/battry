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

function issueUserToken(
  user: { id: string; email: string; role: UserRole; dealerId: string | null },
  expiresIn: string,
) {
  return jwt.sign(
    {
      userId: user.id,
      email: user.email,
      role: user.role,
      dealerId: user.dealerId,
    },
    env.jwtSecret,
    { expiresIn: expiresIn as jwt.SignOptions['expiresIn'] },
  );
}

// Standard Login for STAFF & DEALER (ADMIN accounts are blocked here and must use /admin/login)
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

    if (user.role === UserRole.ADMIN) {
      throw new HttpError(
        403,
        'Admin accounts must sign in using the Owner / Admin (PIN) tab.',
      );
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new HttpError(401, 'Invalid email or password');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const token = issueUserToken(user, env.jwtExpiresIn);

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

// Dedicated Admin Login (Requires Email + Password + Secret Admin Security PIN)
authRouter.post(
  '/admin/login',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const adminPin = String(req.body?.adminPin ?? '').trim();

    if (!email || !password || !adminPin) {
      throw new HttpError(400, 'Admin email, password, and security PIN are all required');
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { dealer: true },
    });

    if (!user || !user.isActive || user.role !== UserRole.ADMIN) {
      throw new HttpError(401, 'Invalid Admin email, password, or security PIN');
    }

    const validPass = await bcrypt.compare(password, user.passwordHash);
    const validPin = user.adminPinHash
      ? await bcrypt.compare(adminPin, user.adminPinHash)
      : false;

    if (!validPass || !validPin) {
      throw new HttpError(401, 'Invalid Admin email, password, or security PIN');
    }

    const now = new Date();
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now },
    });

    const token = issueUserToken(user, '12h');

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
          lastLoginAt: now.toISOString(),
        },
      },
    });
  }),
);

// Update Admin Password and/or Security PIN (Authenticated ADMIN only)
authRouter.patch(
  '/admin-security',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const currentPin = String(req.body?.currentPin ?? '').trim();
    const newPassword = req.body?.newPassword ? String(req.body.newPassword) : '';
    const newPin = req.body?.newPin ? String(req.body.newPin).trim() : '';

    if (!currentPassword || !currentPin) {
      throw new HttpError(400, 'Current password and current Admin PIN are required');
    }

    if (!newPassword && !newPin) {
      throw new HttpError(400, 'Provide a new password or a new Admin PIN to update');
    }

    if (newPassword && newPassword.length < 8) {
      throw new HttpError(400, 'New Admin password must be at least 8 characters');
    }

    if (newPin && !/^\d{4,8}$/.test(newPin)) {
      throw new HttpError(400, 'New Admin security PIN must be 4 to 8 digits');
    }

    const admin = await prisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!admin) {
      throw new HttpError(404, 'Admin user not found');
    }

    const validPass = await bcrypt.compare(currentPassword, admin.passwordHash);
    const validPin = admin.adminPinHash
      ? await bcrypt.compare(currentPin, admin.adminPinHash)
      : false;

    if (!validPass || !validPin) {
      throw new HttpError(401, 'Current password or current Admin PIN is incorrect');
    }

    const updateData: { passwordHash?: string; adminPinHash?: string } = {};
    if (newPassword) updateData.passwordHash = await bcrypt.hash(newPassword, 10);
    if (newPin) updateData.adminPinHash = await bcrypt.hash(newPin, 10);

    await prisma.user.update({
      where: { id: admin.id },
      data: updateData,
    });

    res.json({
      success: true,
      message: 'Admin security credentials updated successfully',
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
        lastLoginAt: true,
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
        lastLoginAt: true,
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
    const adminPin = req.body?.adminPin ? String(req.body.adminPin).trim() : '';

    if (!fullName || !email || password.length < 6) {
      throw new HttpError(400, 'Full name, valid email, and password (min 6 chars) are required');
    }

    if (!['ADMIN', 'STAFF', 'DEALER'].includes(role)) {
      throw new HttpError(400, 'Role must be ADMIN, STAFF, or DEALER');
    }

    if (role === 'ADMIN' && !/^\d{4,8}$/.test(adminPin)) {
      throw new HttpError(400, 'A 4 to 8 digit Admin Security PIN is required for ADMIN accounts');
    }

    if (role === 'DEALER' && !dealerId) {
      throw new HttpError(400, 'dealerId is required when creating a DEALER login');
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new HttpError(409, 'A user with this email already exists');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const adminPinHash = role === 'ADMIN' ? await bcrypt.hash(adminPin, 10) : null;

    const created = await prisma.user.create({
      data: {
        fullName,
        email,
        phone,
        passwordHash,
        adminPinHash,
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
      data: {
        ...(isActive !== undefined ? { isActive } : {}),
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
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
