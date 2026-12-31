import type { Prisma } from '@prisma/client';

/** Snapshot once per new approval cycle, never consult this at decision time. */
export async function directTimeApproval(tx: Prisma.TransactionClient) {
  const settings = await tx.installationSettings.findUnique({
    where: { id: 1 },
    select: { mode: true, hrDirect: true },
  });
  return settings?.mode === 'Team' && settings.hrDirect;
}
