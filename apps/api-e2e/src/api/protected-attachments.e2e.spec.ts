import { randomBytes } from 'node:crypto';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

describe('Protected attachment lifecycle', () => {
  let ctx: TestContext, dir: string;
  const previous = { ...process.env };
  const bytes = randomBytes(10485760);
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ocw-files-'));
    const setup = await createTestApp();
    await setup.reset();
    await setup.prisma.securityPolicy.update({
      where: { id: 1 },
      data: { encryptFiles: true },
    });
    await setup.close();
    Object.assign(process.env, {
      ATTACHMENTS_DIR: dir,
      ATTACHMENT_KEK: randomBytes(32).toString('base64url'),
      OCW_ENCRYPT_ATTACHMENTS: 'true',
    });
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.prisma.securityPolicy.update({
      where: { id: 1 },
      data: { encryptFiles: false },
    });
    await ctx.close();
    await rm(dir, { recursive: true, force: true });
    for (const k of [
      'ATTACHMENTS_DIR',
      'ATTACHMENT_KEK',
      'OCW_ENCRYPT_ATTACHMENTS',
    ])
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
  });
  beforeEach(() => ctx.reset());
  async function fixture() {
    const people = await Promise.all(
      ['owner', 'other', 'hr', 'manager'].map(async (name) => {
        const email = name + '@example.test';
        const row = await seedEmployee(ctx.prisma, {
          email,
          personalNo: name,
          firstName: 'Test',
          lastName: name,
          role:
            name === 'hr'
              ? 'HRAdmin'
              : name === 'manager'
                ? 'Manager'
                : 'Employee',
        });
        const token = await login(ctx.http, email);
        return { id: row.id, bearer: 'Bearer ' + token };
      }),
    );
    const [owner, other, hr, manager] = people;
    const request = await ctx.prisma.request.create({
      data: {
        employeeId: owner.id,
        currentApproverId: manager.id,
        type: 'SpecialLeave',
        status: 'Submitted',
        workflowState: 'PendingManager',
        from: new Date(),
        to: new Date(),
        calculatedDays: 1,
        reason: 'Test',
      },
    });
    const upload = (data: Buffer) =>
      ctx.http
        .post('/api/requests/' + request.id + '/attachments')
        .set('Authorization', owner.bearer)
        .attach('file', data, {
          filename: 'Synthetic.pdf',
          contentType: 'application/pdf',
        });
    return { owner, other, hr, manager, request, upload };
  }
  it('authenticates the exact inclusive 10 MiB limit, preserves metadata and reevaluates grants', async () => {
    const { upload, request, owner, other, manager, hr } = await fixture();
    await upload(Buffer.alloc(bytes.length + 1)).expect(413);
    const uploaded = (await upload(bytes).expect(201)).body;
    expect(uploaded).toMatchObject({
      sizeBytes: bytes.length,
      mimeType: 'application/pdf',
      fileName: 'Synthetic.pdf',
    });
    expect(uploaded.wrappedKey).toBeUndefined();
    const meta = await ctx.prisma.requestAttachment.findUniqueOrThrow({
      where: { id: uploaded.id },
    });
    const file = await readFile(join(dir, meta.storageKey));
    expect(file.length).toBe(bytes.length + 28);
    expect(file.includes(bytes.subarray(0, 128))).toBe(false);
    const url = '/api/attachments/' + uploaded.id;
    const get = (bearer: string) =>
      ctx.http.get(url).set('Authorization', bearer);
    for (const person of [owner, manager, hr]) {
      const result = await get(person.bearer).buffer(true).expect(200);
      expect(result.headers['content-disposition']).toContain('Synthetic.pdf');
      expect(Number(result.headers['content-length'])).toBe(bytes.length);
      expect(Buffer.isBuffer(result.body) && result.body.equals(bytes)).toBe(
        true,
      );
    }
    await get(other.bearer).expect(403);
    await ctx.prisma.request.update({
      where: { id: request.id },
      data: { currentApproverId: other.id },
    });
    await get(manager.bearer).expect(403);
    await get(other.bearer).expect(200);
    await ctx.prisma.request.update({
      where: { id: request.id },
      data: { workflowState: 'Approved' },
    });
    await ctx.http.delete(url).set('Authorization', owner.bearer).expect(403);
    await ctx.http.delete(url).set('Authorization', hr.bearer).expect(204);
    await get(owner.bearer).expect(404);
  });
  it('rejects swapped, truncated, corrupted and missing files without sending any prefix', async () => {
    const { upload, owner, other } = await fixture();
    const input = Buffer.from('%PDF-1.6 protected-original-prefix');
    const create = async () =>
      ctx.prisma.requestAttachment.findUniqueOrThrow({
        where: { id: (await upload(input).expect(201)).body.id },
      });
    const [one, two] = await Promise.all([create(), create()]);
    const path = join(dir, one.storageKey);
    const data = await readFile(path);
    const last = Buffer.from(data);
    last[last.length - 1] ^= 1;
    const get = (bearer: string) =>
      ctx.http.get('/api/attachments/' + one.id).set('Authorization', bearer);
    for (const corrupt of [
      last,
      data.subarray(1),
      input,
      await readFile(join(dir, two.storageKey)),
    ]) {
      await writeFile(path, corrupt);
      const response = await get(owner.bearer).expect(503);
      expect(response.text).not.toContain('protected-original-prefix');
      expect(response.headers['content-disposition']).toBeUndefined();
      await get(other.bearer).expect(403);
    }
    await rm(path);
    await get(owner.bearer).expect(503);
  });
});
