import { randomBytes } from 'node:crypto';
import type { PrismaClient, Employee } from '@prisma/client';
import * as argon2 from 'argon2';
import { createTestApp, type TestContext } from '../support/test-app';

const input = {
  mode: 'Solo',
  personalNo: 'SEC',
  firstName: 'Synthetic',
  lastName: 'Owner',
  email: 'synthetic@example.test',
  timeModel: 'Vollzeit',
  weeklyHours: 40,
  annualLeaveDays: 28,
  startDate: '2025-01-01',
};
type Create = (
  db: PrismaClient,
  profile: typeof input,
  password: string,
) => Promise<Employee>;
type Recover = (
  db: PrismaClient,
  email: string,
) => Promise<{ password: string; ownerId: string; authVersion: number }>;

describe('Argon2id and session revocation for local operator account operations', () => {
  let ctx: TestContext;
  let create: Create;
  let recover: Recover;
  beforeAll(async () => {
    const initial = '../../../../prisma/create-admin-lib';
    const recovery = '../../../../prisma/reset-owner-password-lib';
    create = (await import(initial)).createInitialAdmin;
    recover = (await import(recovery)).resetOwnerPassword;
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(() => ctx.reset());
  async function check(password: string) {
    const owner = await ctx.prisma.employee.findUniqueOrThrow({
      where: { email: input.email },
    });
    const hash = owner.passwordHash;
    if (!hash) throw new Error('Missing local credential');
    expect(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/.test(hash)).toBe(true);
    expect(await argon2.verify(hash, password)).toBe(true);
    expect(await argon2.verify(hash, password + 'x')).toBe(false);
    return hash;
  }
  it('distinguishes compatibility and activated limits in Unicode code points and always salts independently', async () => {
    const p = '😃'.repeat(16);
    await expect(create(ctx.prisma, input, 'ö'.repeat(15))).rejects.toThrow();
    await create(ctx.prisma, input, p);
    const first = await check(p);
    await ctx.reset();
    await ctx.prisma.securityPolicy.update({
      where: { id: 1 },
      data: { strongPasswords: true },
    });
    try {
      await expect(create(ctx.prisma, input, 'ö'.repeat(14))).rejects.toThrow();
      await expect(
        create(ctx.prisma, input, '😃'.repeat(129)),
      ).rejects.toThrow();
      for (const value of [p, 'ä'.repeat(15), '😃'.repeat(128)]) {
        await create(ctx.prisma, input, value);
        const next = await check(value);
        expect(next === first).toBe(false);
        await ctx.reset();
      }
    } finally {
      await ctx.prisma.securityPolicy.update({
        where: { id: 1 },
        data: { strongPasswords: false },
      });
    }
  });
  it('changes the password without removing factors, pending credentials or live sessions cannot survive', async () => {
    const password = randomBytes(32).toString('base64url');
    const owner = await create(ctx.prisma, input, password);
    const before = await check(password);
    const session = await ctx.http
      .post('/api/auth/login')
      .send({ email: input.email, password })
      .expect(200);
    const credentialId = randomBytes(20).toString('base64url');
    await ctx.prisma.employee.update({
      where: { id: owner.id },
      data: {
        mfaConfirmedAt: new Date(),
        passkeys: {
          create: {
            id: credentialId,
            rpId: 'clock.example.test',
            publicKey: Uint8Array.from(randomBytes(32)),
            counter: 0,
          },
        },
      },
    });
    await ctx.prisma.factorTransaction.create({
      data: {
        employeeId: owner.id,
        authVersion: owner.authVersion,
        purpose: 'authenticate',
        binding: 'a'.repeat(64),
        challenge: randomBytes(32).toString('hex'),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const result = await recover(ctx.prisma, input.email);
    expect(result.ownerId).toBe(owner.id);
    expect(result.authVersion).toBe(owner.authVersion + 1);
    expect((await check(result.password)) === before).toBe(false);
    expect(
      await ctx.prisma.webPasskey.count({ where: { id: credentialId } }),
    ).toBe(1);
    expect(await ctx.prisma.factorTransaction.count()).toBe(0);
    expect(
      await ctx.prisma.authSession.count({ where: { revokedAt: null } }),
    ).toBe(0);
    await ctx.http
      .post('/api/auth/refresh')
      .send({ refreshToken: session.body.refreshToken })
      .expect(401);
    await ctx.http
      .post('/api/auth/login')
      .send({ email: input.email, password: result.password })
      .expect(401);
  });
});
