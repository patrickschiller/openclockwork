import { PrismaClient } from '@prisma/client';
import { attachments } from './attachment-migration';
const db = new PrismaClient({ log: [] });
attachments(db, process.env, process.argv.slice(2))
  .then((report) => {
    console.log(JSON.stringify(report, null, 2));
    if (report.invalid || report.missing || report.unknown || report.unreadable)
      process.exitCode = 2;
  })
  .catch(() => {
    console.error(
      'Attachment operation stopped. Check inspect, restore, profile, writer lock, free space and object integrity.',
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
