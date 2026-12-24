import { PrismaClient } from '@prisma/client';
import { writeFile, unlink } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';

const db = new PrismaClient({ log: [] });
async function recover() {
  const [employeeId, email, output, confirm, ...rest] = process.argv.slice(2);
  if (
    !employeeId ||
    !email ||
    !output ||
    !isAbsolute(output) ||
    confirm !== '--confirm-factor-loss' ||
    rest.length ||
    process.env.OCW_SHARED_DEMO === 'true' ||
    process.env.DEMO_MODE === 'true'
  )
    throw new Error();
  const code = randomBytes(24).toString('base64url');
  const hash = createHash('sha256')
    .update('ocw/recovery/v1:' + employeeId + ':' + code)
    .digest('hex');
  let written = false;
  try {
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
        const [role] = await tx.$queryRaw<
          { allowed: boolean }[]
        >`SELECT has_table_privilege(current_user,'"SecurityPolicy"','UPDATE') AS allowed`;
        if (!role?.allowed) throw new Error();
        const policy = await tx.securityPolicy.findUniqueOrThrow({
          where: { id: 1 },
        });
        const installation = await tx.installationSettings.findUnique({
          where: { id: 1 },
        });
        const user = await tx.employee.findUniqueOrThrow({
          where: { id: employeeId },
        });
        if (
          !policy.browserOrigin ||
          !user.isActive ||
          user.email !== email ||
          user.role !== 'HRAdmin' ||
          !user.passwordHash ||
          (!user.mfaConfirmedAt && !user.recoveryRequired) ||
          (installation?.mode === 'Solo'
            ? installation.ownerEmployeeId !== employeeId
            : (await tx.employee.count({
                where: { isActive: true, role: 'HRAdmin' },
              })) !== 1)
        )
          throw new Error();
        await tx.employee.update({
          where: { id: employeeId, authVersion: user.authVersion },
          data: {
            authVersion: { increment: 1 },
            recoveryRequired: true,
            recoveryVerifiedAt: null,
          },
        });
        await tx.authSession.updateMany({
          where: { employeeId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.factorTransaction.deleteMany({ where: { employeeId } });
        await tx.webRecoveryCode.deleteMany({ where: { employeeId } });
        await tx.webRecoveryCode.create({
          data: {
            employeeId,
            hash,
            emergency: true,
            expiresAt: new Date(Date.now() + 600000),
          },
        });
        await tx.accountSecurityEvent.create({
          data: { employeeId, kind: 'EmergencyReenrollment' },
        });
        await writeFile(output, code + '\n', { flag: 'wx', mode: 0o600 });
        written = true;
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (e) {
    if (written) await unlink(output).catch(() => undefined);
    throw e;
  }
  console.log(
    'Re-enrolment permitted for ten minutes. No login session issued.',
  );
}
recover()
  .catch(() => {
    console.error(
      'Re-enrolment refused. Confirm owner, identity, operator role, protected profile and unused private destination.',
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
