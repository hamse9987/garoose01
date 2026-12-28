import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activationKeys,
  adminSettings,
  auditLogs,
  smsParsers,
  smsWebhookKeys,
  staffMembers,
  transactions,
  users,
} from './schema.ts';
import type {
  AccountRole,
  ActivationKeyRecord,
  AdminSettings,
  AppUser,
  AuditLogEntry,
  BootstrapPayload,
  ExchangeTransaction,
  PaymentStatus,
  ProcessingStatus,
  ProviderName,
  SmsParserRule,
  SmsWebhookKeyRecord,
  StaffMember,
  StaffRole,
} from '../shared/types.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`[db] ${context}:`, error);
  return new Error(`Unable to complete ${context}.`, { cause: error });
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === '23505' || err.cause?.code === '23505';
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapSettingsRow(row: typeof adminSettings.$inferSelect): AdminSettings {
  return {
    exchangeRate: row.exchangeRate,
    autoSmsReading: row.autoSmsReading,
    autoCalculation: row.autoCalculation,
    autoDialerPrep: row.autoDialerPrep,
    requireConfirmationBeforeDialer: row.requireConfirmation,
    edahabUssdPrefix: row.edahabUssdPrefix || '770',
    zaadUssdPrefix: row.zaadUssdPrefix || '220',
    updatedBy: row.updatedBy,
    updatedAt: toIso(row.updatedAt),
  };
}

function mapParserRow(row: typeof smsParsers.$inferSelect): SmsParserRule {
  return {
    id: row.id,
    provider: row.provider as ProviderName,
    name: row.name,
    senderWhitelist: row.senderWhitelist,
    enabled: row.enabled,
    amountRegex: row.amountRegex,
    phoneRegex: row.phoneRegex,
    referenceRegex: row.referenceRegex,
    datetimeRegex: row.datetimeRegex,
    sampleSms: row.sampleSms,
    updatedAt: toIso(row.updatedAt),
  };
}

function mapStaffRow(row: typeof staffMembers.$inferSelect): StaffMember {
  return {
    id: row.id,
    name: row.name,
    role: row.role as StaffRole,
    active: row.active,
    canEditRate: row.canEditRate,
    canOpenDialer: row.canOpenDialer,
    canConfirmPayment: row.canConfirmPayment,
    canEditParsers: row.canEditParsers,
    createdAt: toIso(row.createdAt),
  };
}

function mapTransactionRow(
  row: typeof transactions.$inferSelect
): ExchangeTransaction {
  return {
    id: row.id,
    provider: row.provider as ProviderName,
    senderPhone: row.senderPhone,
    usdAmount: row.usdAmount,
    exchangeRate: row.exchangeRate,
    sosAmount: row.sosAmount,
    ussdCode: row.ussdCode,
    smsReference: row.smsReference,
    smsTimestamp: row.smsTimestamp,
    rawSms: row.rawSms,
    senderHeader: row.senderHeader,
    processingStatus: row.processingStatus as ProcessingStatus,
    paymentStatus: row.paymentStatus as PaymentStatus,
    operatorName: row.operatorName,
    notes: row.notes ?? null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function mapAuditRow(row: typeof auditLogs.$inferSelect): AuditLogEntry {
  return {
    id: row.id,
    timestamp: toIso(row.timestamp),
    actor: row.actor,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    details: row.details,
  };
}

function mapUserRow(row: typeof users.$inferSelect): AppUser {
  return {
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: row.isActive,
    activatedAt: row.activatedAt ? toIso(row.activatedAt) : null,
    createdAt: toIso(row.createdAt),
  };
}

function mapActivationKeyRow(
  row: typeof activationKeys.$inferSelect
): ActivationKeyRecord {
  return {
    id: row.id,
    keyHint: row.keyHint,
    role: row.role === 'admin' ? 'admin' : 'user',
    label: row.label,
    status:
      row.status === 'used'
        ? 'used'
        : row.status === 'revoked'
          ? 'revoked'
          : 'active',
    expiresAt: row.expiresAt ? toIso(row.expiresAt) : null,
    usedByEmail: row.usedByEmail ?? null,
    usedAt: row.usedAt ? toIso(row.usedAt) : null,
    createdAt: toIso(row.createdAt),
  };
}

export function normalizeActivationKey(rawKey: string): string {
  return rawKey.trim().toUpperCase();
}

export function hashActivationKey(rawKey: string): string {
  return crypto
    .createHash('sha256')
    .update(normalizeActivationKey(rawKey))
    .digest('hex');
}

function generatePlaintextActivationKey(): {
  plainKey: string;
  keyHash: string;
  keyHint: string;
} {
  const bytes = crypto.randomBytes(6).toString('hex').toUpperCase();
  const part1 = bytes.slice(0, 4);
  const part2 = bytes.slice(4, 8);
  const part3 = bytes.slice(8, 12);
  const plainKey = `GRX-${part1}-${part2}-${part3}`;
  return {
    plainKey,
    keyHash: hashActivationKey(plainKey),
    keyHint: `GRX-••••-${part3}`,
  };
}

export function isInitialAdminEmail(email: string, emailVerified: boolean): boolean {
  if (!emailVerified || !email) return false;
  const configured = (process.env['INITIAL_ADMIN_EMAIL'] || '').trim().toLowerCase();
  const target = configured || 'xamseabdi737@gmail.com';
  return email.trim().toLowerCase() === target;
}

export async function upsertUser(
  uid: string,
  email: string,
  displayName: string,
  emailVerified = false
): Promise<AppUser> {
  try {
    const safeEmail = email || `${uid}@unknown.local`;
    const safeName = displayName || 'Operator';
    const shouldBeInitialAdmin = isInitialAdminEmail(safeEmail, emailVerified);
    const now = new Date();

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    if (!existing) {
      const [inserted] = await db
        .insert(users)
        .values({
          uid,
          email: safeEmail,
          displayName: safeName,
          role: shouldBeInitialAdmin ? 'admin' : 'user',
          isActive: shouldBeInitialAdmin,
          activatedAt: shouldBeInitialAdmin ? now : null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: safeEmail,
            displayName: safeName,
            updatedAt: now,
          },
        })
        .returning();
      return mapUserRow(inserted);
    }

    const updateSet: Partial<typeof users.$inferInsert> = {
      email: safeEmail,
      displayName: safeName,
      updatedAt: now,
    };

    if (shouldBeInitialAdmin && (existing.role !== 'admin' || !existing.isActive)) {
      updateSet.role = 'admin';
      updateSet.isActive = true;
      updateSet.activatedAt = existing.activatedAt ?? now;
    }

    const [updated] = await db
      .update(users)
      .set(updateSet)
      .where(eq(users.uid, uid))
      .returning();
    return mapUserRow(updated);
  } catch (error) {
    throw wrapDbError('user profile sync', error);
  }
}

export async function getUserByUid(uid: string): Promise<AppUser | null> {
  try {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);
    return row ? mapUserRow(row) : null;
  } catch (error) {
    throw wrapDbError('user lookup', error);
  }
}

export async function listUsers(): Promise<AppUser[]> {
  try {
    const rows = await db
      .select()
      .from(users)
      .orderBy(desc(users.createdAt));
    return rows.map(mapUserRow);
  } catch (error) {
    throw wrapDbError('users list', error);
  }
}

export async function updateUserAccess(
  uid: string,
  patch: { role?: AccountRole; isActive?: boolean }
): Promise<AppUser | null> {
  try {
    const updateSet: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.role !== undefined) {
      updateSet.role = patch.role;
    }
    if (patch.isActive !== undefined) {
      updateSet.isActive = patch.isActive;
      if (patch.isActive) {
        updateSet.activatedAt = new Date();
      }
    }
    const [updated] = await db
      .update(users)
      .set(updateSet)
      .where(eq(users.uid, uid))
      .returning();
    return updated ? mapUserRow(updated) : null;
  } catch (error) {
    throw wrapDbError('user access update', error);
  }
}

export async function listActivationKeys(): Promise<ActivationKeyRecord[]> {
  try {
    const rows = await db
      .select()
      .from(activationKeys)
      .orderBy(desc(activationKeys.createdAt));
    return rows.map(mapActivationKeyRow);
  } catch (error) {
    throw wrapDbError('activation keys list', error);
  }
}

export async function createActivationKey(input: {
  role: AccountRole;
  label: string;
  expiresInDays: number | null;
  createdByUid: string;
}): Promise<{ record: ActivationKeyRecord; plainKey: string }> {
  try {
    const { plainKey, keyHash, keyHint } = generatePlaintextActivationKey();
    const id = `KEY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const expiresAt =
      input.expiresInDays && input.expiresInDays > 0
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
        : null;

    const [created] = await db
      .insert(activationKeys)
      .values({
        id,
        keyHash,
        keyHint,
        role: input.role,
        label: input.label.trim().slice(0, 80),
        status: 'active',
        expiresAt,
        createdByUid: input.createdByUid,
        createdAt: new Date(),
      })
      .returning();

    return { record: mapActivationKeyRow(created), plainKey };
  } catch (error) {
    throw wrapDbError('activation key creation', error);
  }
}

export async function revokeActivationKey(
  id: string
): Promise<ActivationKeyRecord | null> {
  try {
    const [updated] = await db
      .update(activationKeys)
      .set({ status: 'revoked' })
      .where(and(eq(activationKeys.id, id), eq(activationKeys.status, 'active')))
      .returning();
    return updated ? mapActivationKeyRow(updated) : null;
  } catch (error) {
    throw wrapDbError('activation key revoke', error);
  }
}

function mapSmsWebhookKeyRow(
  row: typeof smsWebhookKeys.$inferSelect
): SmsWebhookKeyRecord {
  return {
    id: row.id,
    keyHint: row.keyHint,
    label: row.label,
    status: row.status === 'revoked' ? 'revoked' : 'active',
    lastUsedAt: row.lastUsedAt ? toIso(row.lastUsedAt) : null,
    createdAt: toIso(row.createdAt),
  };
}

function hashWebhookKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export async function listSmsWebhookKeys(): Promise<SmsWebhookKeyRecord[]> {
  try {
    const rows = await db
      .select()
      .from(smsWebhookKeys)
      .orderBy(desc(smsWebhookKeys.createdAt));
    return rows.map(mapSmsWebhookKeyRow);
  } catch (error) {
    throw wrapDbError('SMS webhook keys list', error);
  }
}

export async function createSmsWebhookKey(input: {
  label: string;
  createdByUid: string;
}): Promise<{ record: SmsWebhookKeyRecord; plainKey: string }> {
  try {
    const secretHex = crypto.randomBytes(24).toString('hex');
    const plainKey = `grx_wh_${secretHex}`;
    const keyHash = hashWebhookKey(plainKey);
    const keyHint = `grx_wh_••••${secretHex.slice(-6)}`;
    const id = `WHK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const [created] = await db
      .insert(smsWebhookKeys)
      .values({
        id,
        keyHash,
        keyHint,
        label: input.label.trim().slice(0, 80) || 'Android SMS Receiver',
        status: 'active',
        createdByUid: input.createdByUid,
        createdAt: new Date(),
      })
      .returning();

    return { record: mapSmsWebhookKeyRow(created), plainKey };
  } catch (error) {
    throw wrapDbError('SMS webhook key creation', error);
  }
}

export async function revokeSmsWebhookKey(
  id: string
): Promise<SmsWebhookKeyRecord | null> {
  try {
    const [updated] = await db
      .update(smsWebhookKeys)
      .set({ status: 'revoked' })
      .where(and(eq(smsWebhookKeys.id, id), eq(smsWebhookKeys.status, 'active')))
      .returning();
    return updated ? mapSmsWebhookKeyRow(updated) : null;
  } catch (error) {
    throw wrapDbError('SMS webhook key revoke', error);
  }
}

export async function verifySmsWebhookKey(
  rawKey: string
): Promise<{ id: string; keyHint: string; label: string; createdByUid: string | null } | null> {
  const cleaned = rawKey.trim();
  if (!/^grx_wh_[a-f0-9]{48}$/i.test(cleaned)) {
    return null;
  }
  const incomingHashHex = hashWebhookKey(cleaned);
  try {
    const [row] = await db
      .select()
      .from(smsWebhookKeys)
      .where(and(eq(smsWebhookKeys.keyHash, incomingHashHex), eq(smsWebhookKeys.status, 'active')))
      .limit(1);
    if (!row) return null;

    const a = Buffer.from(row.keyHash, 'hex');
    const b = Buffer.from(incomingHashHex, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    await db
      .update(smsWebhookKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(smsWebhookKeys.id, row.id));

    return {
      id: row.id,
      keyHint: row.keyHint,
      label: row.label,
      createdByUid: row.createdByUid ?? null,
    };
  } catch (error) {
    throw wrapDbError('SMS webhook key verification', error);
  }
}

export class InvalidActivationKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidActivationKeyError';
  }
}

export async function redeemActivationKey(input: {
  uid: string;
  email: string;
  rawKey: string;
}): Promise<AppUser> {
  const normalized = normalizeActivationKey(input.rawKey);
  if (!/^GRX-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
    throw new InvalidActivationKeyError(
      'Invalid key format. Expected GRX-XXXX-XXXX-XXXX.'
    );
  }
  const keyHash = hashActivationKey(normalized);

  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const [claimedKey] = await tx
        .update(activationKeys)
        .set({
          status: 'used',
          usedByUid: input.uid,
          usedByEmail: input.email,
          usedAt: now,
        })
        .where(
          and(
            eq(activationKeys.keyHash, keyHash),
            eq(activationKeys.status, 'active'),
            or(isNull(activationKeys.expiresAt), gt(activationKeys.expiresAt, now))
          )
        )
        .returning();

      if (!claimedKey) {
        throw new InvalidActivationKeyError(
          'Activation key is invalid, already used, revoked, or expired.'
        );
      }

      const [existingUser] = await tx
        .select()
        .from(users)
        .where(eq(users.uid, input.uid))
        .limit(1);

      const nextRole: AccountRole =
        claimedKey.role === 'admin' || existingUser?.role === 'admin'
          ? 'admin'
          : 'user';

      const [updatedUser] = await tx
        .update(users)
        .set({
          role: nextRole,
          isActive: true,
          activatedAt: now,
          activatedByKeyId: claimedKey.id,
          updatedAt: now,
        })
        .where(eq(users.uid, input.uid))
        .returning();

      if (!updatedUser) {
        throw new Error('User account record not found.');
      }

      await tx.insert(auditLogs).values({
        id: `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        timestamp: now,
        actor: input.email || input.uid,
        action: 'KEY_ACTIVATED',
        entityType: 'ActivationKey',
        entityId: claimedKey.id,
        details: `Activated ${nextRole} access using key ${claimedKey.keyHint}`,
      });

      return mapUserRow(updatedUser);
    });
  } catch (error) {
    if (error instanceof InvalidActivationKeyError) throw error;
    throw wrapDbError('activation key redemption', error);
  }
}

let seedCompleted = false;
let seedInFlight: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (seedCompleted) return;
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    const now = new Date();

    await db
      .insert(adminSettings)
      .values({
        id: 1,
        exchangeRate: '10000',
        autoSmsReading: true,
        autoCalculation: true,
        autoDialerPrep: true,
        requireConfirmation: true,
        edahabUssdPrefix: '770',
        zaadUssdPrefix: '220',
        updatedBy: 'Hamse Abdi (Admin)',
        updatedAt: now,
      })
      .onConflictDoNothing({ target: adminSettings.id });

    const existingParsers = await db.select({ id: smsParsers.id }).from(smsParsers).limit(1);
    if (existingParsers.length === 0) {
      await db
        .insert(smsParsers)
        .values([
          {
            id: 'edahab_usd_default',
            provider: 'eDahab Dollar',
            name: 'eDahab Dollar Incoming Receipt',
            senderWhitelist: 'eDahab,EDAHAB,Somtel',
            enabled: true,
            amountRegex: '(?:\\$|USD\\s*)(\\d+(?:[.,]\\d{1,2})?)',
            phoneRegex: '(?:from|ka|number|tel)[:\\s]+(?:\\+?252)?0?(\\d{7,12})',
            referenceRegex: '(?:Ref|TID|ID|Tix)[:#\\s]+([A-Z0-9-]+)',
            datetimeRegex:
              '(\\d{2,4}[-/]\\d{2}[-/]\\d{2,4}(?:\\s+\\d{2}:\\d{2}(?::\\d{2})?)?)',
            sampleSms:
              'eDahab: Waxaad ka heshay $20.00 number 634433912. Ref: EDH908412 Date: 2026-12-16 14:22',
            updatedAt: now,
          },
          {
            id: 'zaad_usd_default',
            provider: 'ZAAD Dollar',
            name: 'ZAAD Dollar Incoming Receipt',
            senderWhitelist: 'ZAAD,Telesom,ZAADService',
            enabled: true,
            amountRegex: '(?:\\$|USD\\s*)(\\d+(?:[.,]\\d{1,2})?)',
            phoneRegex: '(?:from|ka|account|tel|number)[:\\s]+(?:\\+?252)?0?(\\d{7,12})',
            referenceRegex: '(?:Ref|TID|Tix|ID)[:#\\s]+([A-Z0-9-]+)',
            datetimeRegex:
              '(\\d{2,4}[-/]\\d{2}[-/]\\d{2,4}(?:\\s+\\d{2}:\\d{2}(?::\\d{2})?)?)',
            sampleSms:
              'ZAAD Service: Waxaad $45.50 ka heshay number: 0634128890, Tix: ZAD441209, 2026-12-16 14:35',
            updatedAt: now,
          },
        ])
        .onConflictDoNothing({ target: smsParsers.id });
    }

    const existingStaff = await db.select({ id: staffMembers.id }).from(staffMembers).limit(1);
    if (existingStaff.length === 0) {
      await db
        .insert(staffMembers)
        .values([
          {
            id: 'staff_admin_1',
            name: 'Hamse Abdi',
            role: 'Admin',
            active: true,
            canEditRate: true,
            canOpenDialer: true,
            canConfirmPayment: true,
            canEditParsers: true,
            createdAt: now,
          },
          {
            id: 'staff_cashier_1',
            name: 'Amina Yusuf',
            role: 'Cashier',
            active: true,
            canEditRate: false,
            canOpenDialer: true,
            canConfirmPayment: true,
            canEditParsers: false,
            createdAt: now,
          },
          {
            id: 'staff_auditor_1',
            name: 'Mohamed Warsame',
            role: 'Auditor',
            active: true,
            canEditRate: false,
            canOpenDialer: false,
            canConfirmPayment: false,
            canEditParsers: false,
            createdAt: now,
          },
        ])
        .onConflictDoNothing({ target: staffMembers.id });
    }

    const existingTx = await db.select({ id: transactions.id }).from(transactions).limit(1);
    if (existingTx.length === 0) {
      const t1 = new Date(Date.now() - 45 * 60_000);
      const t2 = new Date(Date.now() - 25 * 60_000);
      const t3 = new Date(Date.now() - 12 * 60_000);
      const t4 = new Date(Date.now() - 4 * 60_000);

      await db
        .insert(transactions)
        .values([
          {
            id: 'GRX-1041',
            provider: 'eDahab Dollar',
            senderPhone: '634433912',
            usdAmount: '20.00',
            exchangeRate: '10000',
            sosAmount: '200000',
            ussdCode: '*770*634433912*200000#',
            smsReference: 'EDH908412',
            smsTimestamp: '2026-12-16 14:22',
            rawSms:
              'eDahab: Waxaad ka heshay $20.00 number 634433912. Ref: EDH908412 Date: 2026-12-16 14:22',
            senderHeader: 'eDahab',
            processingStatus: 'Payment Confirmed',
            paymentStatus: 'Successful',
            operatorName: 'Hamse Abdi',
            createdByUid: null,
            notes: 'Confirmed via Somtel MMI response',
            createdAt: t1,
            updatedAt: t1,
          },
          {
            id: 'GRX-1042',
            provider: 'ZAAD Dollar',
            senderPhone: '634128890',
            usdAmount: '45.50',
            exchangeRate: '10000',
            sosAmount: '455000',
            ussdCode: '*220*634128890*455000#',
            smsReference: 'ZAD441209',
            smsTimestamp: '2026-12-16 14:35',
            rawSms:
              'ZAAD Service: Waxaad $45.50 ka heshay number: 0634128890, Tix: ZAD441209, 2026-12-16 14:35',
            senderHeader: 'ZAAD',
            processingStatus: 'Dialer Opened',
            paymentStatus: 'Pending',
            operatorName: 'Amina Yusuf',
            createdByUid: null,
            notes: 'Prefilled in dialer; awaiting USSD session confirmation',
            createdAt: t2,
            updatedAt: t2,
          },
          {
            id: 'GRX-1043',
            provider: 'eDahab Dollar',
            senderPhone: '659104421',
            usdAmount: '15.00',
            exchangeRate: '10000',
            sosAmount: '150000',
            ussdCode: '*770*659104421*150000#',
            smsReference: 'EDH908455',
            smsTimestamp: '2026-12-16 14:48',
            rawSms:
              'eDahab: Waxaad ka heshay $15.00 number: +252659104421. Ref: EDH908455 Date: 2026-12-16 14:48',
            senderHeader: 'eDahab',
            processingStatus: 'Awaiting Confirmation',
            paymentStatus: 'Pending',
            operatorName: 'Amina Yusuf',
            createdByUid: null,
            notes: null,
            createdAt: t3,
            updatedAt: t3,
          },
          {
            id: 'GRX-1044',
            provider: 'ZAAD Dollar',
            senderPhone: '634887710',
            usdAmount: '10.00',
            exchangeRate: '9800',
            sosAmount: '98000',
            ussdCode: '*220*634887710*98000#',
            smsReference: 'ZAD440998',
            smsTimestamp: '2026-12-16 11:05',
            rawSms:
              'ZAAD Service: Waxaad $10.00 ka heshay number: 634887710, Tix: ZAD440998, 2026-12-16 11:05',
            senderHeader: 'ZAAD',
            processingStatus: 'Payment Failed',
            paymentStatus: 'Failed',
            operatorName: 'Hamse Abdi',
            createdByUid: null,
            notes: 'Customer wallet daily limit reached on Telesom USSD',
            createdAt: t4,
            updatedAt: t4,
          },
        ])
        .onConflictDoNothing();

      await db.insert(auditLogs).values({
        id: `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        timestamp: now,
        actor: 'System Bootstrap',
        action: 'LEDGER_INITIALIZED',
        entityType: 'System',
        entityId: 'bootstrap',
        details:
          'Initialized Garoose Exchange ledger with default rate 10,000 SOS/USD and eDahab (*770*) / ZAAD (*220*) parsers',
      });
    }

    seedCompleted = true;
  })()
    .catch((error) => {
      throw wrapDbError('initial seed setup', error);
    })
    .finally(() => {
      seedInFlight = null;
    });

  return seedInFlight;
}

export async function writeAudit(
  actor: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      id: `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      timestamp: new Date(),
      actor,
      action,
      entityType,
      entityId,
      details,
    });
  } catch (error) {
    throw wrapDbError('audit log write', error);
  }
}

export async function getSettings(): Promise<AdminSettings> {
  try {
    const [row] = await db
      .select()
      .from(adminSettings)
      .where(eq(adminSettings.id, 1))
      .limit(1);
    if (!row) {
      throw new Error('Admin settings record not found.');
    }
    return mapSettingsRow(row);
  } catch (error) {
    throw wrapDbError('settings fetch', error);
  }
}

export async function getParsers(): Promise<SmsParserRule[]> {
  try {
    const rows = await db
      .select()
      .from(smsParsers)
      .orderBy(asc(smsParsers.provider));
    return rows.map(mapParserRow);
  } catch (error) {
    throw wrapDbError('parsers fetch', error);
  }
}

export async function getStaff(): Promise<StaffMember[]> {
  try {
    const rows = await db
      .select()
      .from(staffMembers)
      .orderBy(asc(staffMembers.createdAt));
    return rows.map(mapStaffRow);
  } catch (error) {
    throw wrapDbError('staff fetch', error);
  }
}

export async function getTransactions(): Promise<ExchangeTransaction[]> {
  try {
    const rows = await db
      .select()
      .from(transactions)
      .orderBy(desc(transactions.createdAt));
    return rows.map(mapTransactionRow);
  } catch (error) {
    throw wrapDbError('transactions fetch', error);
  }
}

export async function getTransactionById(
  id: string
): Promise<ExchangeTransaction | null> {
  try {
    const [row] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, id))
      .limit(1);
    return row ? mapTransactionRow(row) : null;
  } catch (error) {
    throw wrapDbError('transaction fetch', error);
  }
}

export async function getAuditLogs(): Promise<AuditLogEntry[]> {
  try {
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.timestamp))
      .limit(120);
    return rows.map(mapAuditRow);
  } catch (error) {
    throw wrapDbError('audit logs fetch', error);
  }
}

export async function getBootstrapData(
  currentUser: AppUser
): Promise<BootstrapPayload> {
  const [settings, parsers, staff, txList, logs] = await Promise.all([
    getSettings(),
    getParsers(),
    getStaff(),
    getTransactions(),
    getAuditLogs(),
  ]);
  return {
    currentUser,
    settings,
    parsers,
    staff,
    transactions: txList,
    auditLogs: logs,
  };
}

export async function getStaffActor(actorId?: string): Promise<StaffMember | null> {
  if (!actorId) return null;
  const staff = await getStaff();
  return staff.find((s) => s.id === actorId && s.active) ?? null;
}

export async function findDuplicateTransaction(
  smsReference: string,
  provider: string,
  senderPhone: string,
  usdAmount: string,
  smsTimestamp: string
): Promise<{ type: 'reference' | 'composite'; id: string } | null> {
  try {
    const [byRef] = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.smsReference, smsReference))
      .limit(1);
    if (byRef) return { type: 'reference', id: byRef.id };

    const [byComposite] = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.provider, provider),
          eq(transactions.senderPhone, senderPhone),
          eq(transactions.usdAmount, usdAmount),
          eq(transactions.smsTimestamp, smsTimestamp)
        )
      )
      .limit(1);
    if (byComposite) return { type: 'composite', id: byComposite.id };

    return null;
  } catch (error) {
    throw wrapDbError('duplicate check', error);
  }
}

export class DuplicateReferenceError extends Error {
  constructor(reference: string) {
    super(`Duplicate SMS reference "${reference}" already processed.`);
    this.name = 'DuplicateReferenceError';
  }
}

export async function insertTransaction(input: {
  id: string;
  provider: ProviderName;
  senderPhone: string;
  usdAmount: string;
  exchangeRate: string;
  sosAmount: string;
  ussdCode: string;
  smsReference: string;
  smsTimestamp: string;
  rawSms: string;
  senderHeader: string;
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  operatorName: string;
  createdByUid: string | null;
}): Promise<ExchangeTransaction> {
  try {
    const now = new Date();
    const [created] = await db
      .insert(transactions)
      .values({
        id: input.id,
        provider: input.provider,
        senderPhone: input.senderPhone,
        usdAmount: input.usdAmount,
        exchangeRate: input.exchangeRate,
        sosAmount: input.sosAmount,
        ussdCode: input.ussdCode,
        smsReference: input.smsReference,
        smsTimestamp: input.smsTimestamp,
        rawSms: input.rawSms,
        senderHeader: input.senderHeader,
        processingStatus: input.processingStatus,
        paymentStatus: input.paymentStatus,
        operatorName: input.operatorName,
        createdByUid: input.createdByUid,
        notes: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return mapTransactionRow(created);
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new DuplicateReferenceError(input.smsReference);
    }
    throw wrapDbError('transaction insert', error);
  }
}

export async function updateTransactionCalculation(
  id: string,
  exchangeRate: string,
  sosAmount: string,
  ussdCode: string
): Promise<ExchangeTransaction | null> {
  try {
    const [updated] = await db
      .update(transactions)
      .set({
        exchangeRate,
        sosAmount,
        ussdCode,
        processingStatus: 'Awaiting Confirmation',
        updatedAt: new Date(),
      })
      .where(eq(transactions.id, id))
      .returning();
    return updated ? mapTransactionRow(updated) : null;
  } catch (error) {
    throw wrapDbError('transaction calculation update', error);
  }
}

export async function updateTransactionDialerOpened(
  id: string,
  ussdCode: string,
  operatorName: string
): Promise<ExchangeTransaction | null> {
  try {
    const [updated] = await db
      .update(transactions)
      .set({
        processingStatus: 'Dialer Opened',
        ussdCode,
        operatorName,
        updatedAt: new Date(),
      })
      .where(eq(transactions.id, id))
      .returning();
    return updated ? mapTransactionRow(updated) : null;
  } catch (error) {
    throw wrapDbError('transaction dialer update', error);
  }
}

export async function updateTransactionOutcome(
  id: string,
  processingStatus: ProcessingStatus,
  paymentStatus: PaymentStatus,
  notes: string | null,
  operatorName?: string
): Promise<ExchangeTransaction | null> {
  try {
    const patch: Partial<typeof transactions.$inferInsert> = {
      processingStatus,
      paymentStatus,
      notes,
      updatedAt: new Date(),
    };
    if (operatorName) {
      patch.operatorName = operatorName;
    }
    const [updated] = await db
      .update(transactions)
      .set(patch)
      .where(eq(transactions.id, id))
      .returning();
    return updated ? mapTransactionRow(updated) : null;
  } catch (error) {
    throw wrapDbError('transaction outcome update', error);
  }
}

export async function updateSettingsRecord(input: {
  exchangeRate: string;
  autoSmsReading: boolean;
  autoCalculation: boolean;
  autoDialerPrep: boolean;
  edahabUssdPrefix: string;
  zaadUssdPrefix: string;
  updatedBy: string;
}): Promise<AdminSettings> {
  try {
    const [updated] = await db
      .update(adminSettings)
      .set({
        exchangeRate: input.exchangeRate,
        autoSmsReading: input.autoSmsReading,
        autoCalculation: input.autoCalculation,
        autoDialerPrep: input.autoDialerPrep,
        requireConfirmation: true,
        edahabUssdPrefix: input.edahabUssdPrefix,
        zaadUssdPrefix: input.zaadUssdPrefix,
        updatedBy: input.updatedBy,
        updatedAt: new Date(),
      })
      .where(eq(adminSettings.id, 1))
      .returning();
    return mapSettingsRow(updated);
  } catch (error) {
    throw wrapDbError('settings update', error);
  }
}

export async function getParserById(id: string): Promise<SmsParserRule | null> {
  try {
    const [row] = await db
      .select()
      .from(smsParsers)
      .where(eq(smsParsers.id, id))
      .limit(1);
    return row ? mapParserRow(row) : null;
  } catch (error) {
    throw wrapDbError('parser fetch', error);
  }
}

export async function updateParserRecord(
  id: string,
  input: {
    name: string;
    senderWhitelist: string;
    enabled: boolean;
    amountRegex: string;
    phoneRegex: string;
    referenceRegex: string;
    datetimeRegex: string;
    sampleSms: string;
  }
): Promise<SmsParserRule | null> {
  try {
    const [updated] = await db
      .update(smsParsers)
      .set({
        ...input,
        updatedAt: new Date(),
      })
      .where(eq(smsParsers.id, id))
      .returning();
    return updated ? mapParserRow(updated) : null;
  } catch (error) {
    throw wrapDbError('parser update', error);
  }
}

export async function addStaffMemberRecord(input: {
  id: string;
  name: string;
  role: StaffRole;
  canEditRate: boolean;
  canOpenDialer: boolean;
  canConfirmPayment: boolean;
  canEditParsers: boolean;
}): Promise<StaffMember> {
  try {
    const [created] = await db
      .insert(staffMembers)
      .values({
        id: input.id,
        name: input.name,
        role: input.role,
        active: true,
        canEditRate: input.canEditRate,
        canOpenDialer: input.canOpenDialer,
        canConfirmPayment: input.canConfirmPayment,
        canEditParsers: input.canEditParsers,
        createdAt: new Date(),
      })
      .returning();
    return mapStaffRow(created);
  } catch (error) {
    throw wrapDbError('staff creation', error);
  }
}

export async function getStaffById(id: string): Promise<StaffMember | null> {
  try {
    const [row] = await db
      .select()
      .from(staffMembers)
      .where(eq(staffMembers.id, id))
      .limit(1);
    return row ? mapStaffRow(row) : null;
  } catch (error) {
    throw wrapDbError('staff lookup', error);
  }
}

export async function updateStaffPermissionsRecord(
  id: string,
  input: {
    active: boolean;
    canEditRate: boolean;
    canOpenDialer: boolean;
    canConfirmPayment: boolean;
    canEditParsers: boolean;
  }
): Promise<StaffMember | null> {
  try {
    const [updated] = await db
      .update(staffMembers)
      .set(input)
      .where(eq(staffMembers.id, id))
      .returning();
    return updated ? mapStaffRow(updated) : null;
  } catch (error) {
    throw wrapDbError('staff permission update', error);
  }
}
