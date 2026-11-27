import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

const TABLES = new Set([
  'profiles',
  'weddings',
  'guests',
  'memories',
  'sign_board_wishes',
]);
const FILTERS = new Set([
  'id',
  'user_id',
  'wedding_id',
  'guest_id',
  'guest_user_id',
  'invitation_token',
  'qr_code_data',
  'is_arrived',
]);

@Injectable()
export class LegacyService {
  constructor(private readonly prisma: PrismaService) {}

  async query(
    table: string,
    userId: string,
    filters: Record<string, string>,
    order?: string,
    ascending = true,
    limit?: number,
    single = false,
  ): Promise<unknown> {
    this.assertTable(table);
    const safeFilters = Object.entries(filters).filter(([field]) =>
      FILTERS.has(field),
    );
    const values: string[] = [];
    const clauses = safeFilters.map(([field, value]) => {
      values.push(value);
      return `t."${field}" = $${values.length}`;
    });
    values.push(userId);
    clauses.push(this.ownerClause(table, values.length));
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const safeOrder =
      order && /^[A-Za-z_]+$/.test(order) ? order : 'created_at';
    const rowLimit = limit && limit > 0 && limit <= 100 ? `LIMIT ${limit}` : '';

    let selectClause = 'SELECT t.*';
    let fromClause = `FROM public."${table}" t`;
    if (table === 'memories' || table === 'sign_board_wishes') {
      selectClause = `SELECT t.*, CASE WHEN g."id" IS NULL THEN NULL ELSE jsonb_build_object('id', g."id", 'guest_name', g."guest_name", 'guest_photo_url', g."guest_photo_url", 'user_id', g."user_id") END AS "guests"`;
      fromClause = `FROM public."${table}" t LEFT JOIN public."guests" g ON g."id" = t."guest_id"`;
    } else if (table === 'profiles') {
      selectClause = `SELECT t.*, t."profile_image" AS "avatar_url"`;
    }

    const rows = await this.prisma.$queryRawUnsafe(
      `${selectClause} ${fromClause} ${where} ORDER BY t."${safeOrder}" ${
        ascending ? 'ASC' : 'DESC'
      } ${rowLimit}`,
      ...values,
    );
    if (single) {
      const row = (rows as unknown[])[0];
      if (!row) {
        if (limit === 1) return null;
        throw new NotFoundException('Record not found');
      }
      return this.transformUrls(row);
    }
    return this.transformUrls(rows);
  }

  async mutate(
    table: string,
    userId: string,
    actorUserId: string,
    method: string,
    body: Record<string, unknown> | undefined,
    filters: Record<string, string>,
  ): Promise<unknown> {
    this.assertTable(table);
    const data = { ...(body ?? {}) };
    if (method === 'POST') {
      if (table === 'profiles') data.id = userId;
      if (table === 'weddings' || table === 'guests') {
        data.user_id = userId;
      }
      if (
        (table === 'memories' || table === 'sign_board_wishes') &&
        typeof data.guest_id !== 'string'
      ) {
        throw new BadRequestException('guest_id is required');
      }
      if (table === 'memories' || table === 'sign_board_wishes') {
        const owner = await this.prisma.$queryRawUnsafe(
          'SELECT 1 FROM public."guests" WHERE id = $1 AND user_id = $2',
          data.guest_id,
          userId,
        );
        if (!(owner as unknown[]).length) {
          throw new ForbiddenException('Guest access denied');
        }
      }
    }
    const entries = Object.entries(data).filter(
      ([field]) =>
        /^[A-Za-z_]+$/.test(field) &&
        (method === 'POST' || (field !== 'id' && field !== 'user_id')),
    );
    if (!entries.length && method !== 'DELETE') {
      throw new BadRequestException('Request data is required');
    }
    if (method === 'POST') {
      const values = entries.map(([, value]) => value);
      const columns = entries.map(([field]) => `"${field}"`).join(', ');
      const placeholders = entries
        .map((_, index) => `$${index + 1}`)
        .join(', ');
      return this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRawUnsafe(
          `INSERT INTO public."${table}" (${columns}) VALUES (${placeholders}) RETURNING *`,
          ...values,
        );
        const record = (rows as Array<Record<string, unknown>>)[0];
        await this.auditMutation(tx, actorUserId, table, 'created', record?.id);
        return record;
      });
    }
    const values: unknown[] = [];
    const whereEntries = Object.entries(filters).filter(([field]) =>
      FILTERS.has(field),
    );
    const where = whereEntries.map(([field, value]) => {
      values.push(value);
      return `t."${field}" = $${values.length}`;
    });
    values.push(userId);
    where.push(this.ownerClause(table, values.length));
    const whereSql = where.join(' AND ');
    if (method === 'DELETE') {
      await this.prisma.$transaction(async (tx) => {
        const count = await tx.$executeRawUnsafe(
          `DELETE FROM public."${table}" t WHERE ${whereSql}`,
          ...values,
        );
        if (!count) throw new NotFoundException('Record not found');
        await this.auditMutation(tx, actorUserId, table, 'deleted', filters.id);
      });
      return { deleted: true };
    }
    if (method === 'PATCH') {
      const setValues: unknown[] = [];
      const set = entries.map(([field, value]) => {
        setValues.push(value);
        return `"${field}" = $${values.length + setValues.length}`;
      });
      await this.prisma.$transaction(async (tx) => {
        const count = await tx.$executeRawUnsafe(
          `UPDATE public."${table}" SET ${set.join(', ')} WHERE ${whereSql}`,
          ...values,
          ...setValues,
        );
        if (!count) throw new NotFoundException('Record not found');
        await this.auditMutation(tx, actorUserId, table, 'updated', filters.id);
      });
      return { updated: true };
    }
    throw new BadRequestException('Unsupported data operation');
  }

  private ownerClause(table: string, parameter: number): string {
    switch (table) {
      case 'profiles':
        return `t."id" = $${parameter}`;
      case 'weddings':
      case 'guests':
        return `t."user_id" = $${parameter}`;
      case 'memories':
      case 'sign_board_wishes':
        return `EXISTS (SELECT 1 FROM public."guests" owner_guest WHERE owner_guest."id" = t."guest_id" AND owner_guest."user_id" = $${parameter})`;
      default:
        throw new ForbiddenException('Table is not exposed');
    }
  }

  private async auditMutation(
    tx: Prisma.TransactionClient,
    actorUserId: string,
    table: string,
    operation: string,
    recordId: unknown,
  ): Promise<void> {
    if (table !== 'profiles' && table !== 'guests') return;
    const resource = table === 'profiles' ? 'profile' : 'guest';
    await tx.auditLog.create({
      data: {
        userId: actorUserId,
        action: `${resource}.${operation}`,
        resource,
        metadata: typeof recordId === 'string' ? { recordId } : undefined,
      },
    });
  }

  private transformUrls(data: unknown): unknown {
    if (!data) return data;
    if (typeof data === 'string') {
      const match = data.match(
        /https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/(.+)$/,
      );
      if (match) {
        return `/storage/presigned-download/${match[1]}`;
      }
      return data;
    }
    if (Array.isArray(data)) {
      return data.map((item) => this.transformUrls(item));
    }
    if (typeof data === 'object') {
      const record = data as Record<string, unknown>;
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(record)) {
        result[key] = this.transformUrls(record[key]);
      }
      return result;
    }
    return data;
  }

  private assertTable(table: string): void {
    if (!TABLES.has(table))
      throw new ForbiddenException('Table is not exposed');
  }
}
