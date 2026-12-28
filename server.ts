import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Response } from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import {
  DuplicateReferenceError,
  InvalidActivationKeyError,
  addStaffMemberRecord,
  createActivationKey,
  createSmsWebhookKey,
  ensureSeedData,
  findDuplicateTransaction,
  getBootstrapData,
  getParserById,
  getParsers,
  getSettings,
  getStaff,
  getStaffActor,
  getStaffById,
  getTransactionById,
  getUserByUid,
  insertTransaction,
  listActivationKeys,
  listSmsWebhookKeys,
  listUsers,
  redeemActivationKey,
  revokeActivationKey,
  revokeSmsWebhookKey,
  updateParserRecord,
  updateSettingsRecord,
  updateStaffPermissionsRecord,
  updateTransactionCalculation,
  updateTransactionDialerOpened,
  updateTransactionOutcome,
  updateUserAccess,
  verifySmsWebhookKey,
  writeAudit,
} from './src/db/repository.ts';
import {
  type AuthRequest,
  requireActiveUser,
  requireAdmin,
  requireAuth,
} from './src/middleware/auth.ts';
import {
  calculateSosAmount,
  generateUssdCode,
  getProviderUssdPrefix,
  isValidUssdCode,
  parseIncomingSms,
  tryParsePositiveDecimal,
} from './src/shared/exchangeEngine.ts';
import type {
  AccountRole,
  PaymentStatus,
  ProcessingStatus,
  ProviderName,
  StaffRole,
} from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

const activationAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_KEY_ATTEMPTS = 10;
const KEY_WINDOW_MS = 15 * 60 * 1000;

function checkKeyRateLimit(uid: string): boolean {
  const now = Date.now();
  const entry = activationAttempts.get(uid);
  if (!entry || entry.resetAt <= now) {
    return true;
  }
  return entry.count < MAX_KEY_ATTEMPTS;
}

function recordFailedKeyAttempt(uid: string): void {
  const now = Date.now();
  const entry = activationAttempts.get(uid);
  if (!entry || entry.resetAt <= now) {
    activationAttempts.set(uid, { count: 1, resetAt: now + KEY_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearKeyAttempts(uid: string): void {
  activationAttempts.delete(uid);
}

function handleServerError(res: Response, error: unknown) {
  console.error('[api] Request failed:', error);
  res.status(500).json({ error: 'Server error while processing your request.' });
}

const webhookFailAttempts = new Map<string, { count: number; resetAt: number }>();
const webhookTraffic = new Map<string, { count: number; resetAt: number }>();

function checkMapRateLimit(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  max: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < max;
}

function bumpMapCounter(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  windowMs: number
): void {
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

async function processSmsIngestion(input: {
  rawSms: string;
  senderHeader: string;
  receivedAt?: string;
  resolvedOperator: string;
  createdByUid: string | null;
}) {
  const settings = await getSettings();
  if (!settings.autoSmsReading) {
    return {
      status: 409 as const,
      body: { error: 'Automatic SMS reading is currently disabled by Admin settings.' },
    };
  }

  const parsed = parseIncomingSms(
    input.rawSms,
    input.senderHeader,
    await getParsers(),
    input.receivedAt || new Date().toISOString()
  );

  if (
    !parsed.matched ||
    !parsed.provider ||
    !parsed.usdAmount ||
    !parsed.senderPhone ||
    !parsed.smsReference
  ) {
    await writeAudit(
      input.resolvedOperator,
      'SMS_IGNORED',
      'SMS',
      'N/A',
      parsed.reason || 'Unrelated SMS ignored without creating transaction'
    );
    return {
      status: 422 as const,
      body: {
        ignored: true,
        error: parsed.reason || 'Unrelated or unsupported SMS message ignored.',
      },
    };
  }

  const duplicate = await findDuplicateTransaction(
    parsed.smsReference,
    parsed.provider,
    parsed.senderPhone,
    parsed.usdAmount,
    parsed.smsTimestamp ?? ''
  );
  if (duplicate) {
    if (duplicate.type === 'reference') {
      await writeAudit(
        input.resolvedOperator,
        'DUPLICATE_BLOCKED',
        'Transaction',
        duplicate.id,
        `Blocked duplicate SMS reference ${parsed.smsReference}`
      );
      return {
        status: 409 as const,
        body: {
          duplicate: true,
          error: `Duplicate SMS reference "${parsed.smsReference}" already processed.`,
        },
      };
    }
    return {
      status: 409 as const,
      body: {
        duplicate: true,
        error:
          'Duplicate transaction detected matching provider, phone, amount, and timestamp.',
      },
    };
  }

  const nowIso = new Date().toISOString();
  const id = `GRX-${Math.floor(1000 + Math.random() * 9000)}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  let sosAmount = '0';
  let ussdCode = '';
  let processingStatus: ProcessingStatus = 'SMS Received';

  if (settings.autoCalculation) {
    sosAmount = calculateSosAmount(parsed.usdAmount, settings.exchangeRate);
    const prefix = getProviderUssdPrefix(
      parsed.provider,
      settings.edahabUssdPrefix,
      settings.zaadUssdPrefix
    );
    ussdCode = generateUssdCode(parsed.senderPhone, sosAmount, prefix);
    processingStatus = settings.autoDialerPrep
      ? 'Awaiting Confirmation'
      : 'Calculated';
  }

  const created = await insertTransaction({
    id,
    provider: parsed.provider,
    senderPhone: parsed.senderPhone,
    usdAmount: parsed.usdAmount,
    exchangeRate: settings.exchangeRate,
    sosAmount,
    ussdCode,
    smsReference: parsed.smsReference,
    smsTimestamp: parsed.smsTimestamp || nowIso,
    rawSms: input.rawSms.trim(),
    senderHeader: input.senderHeader.trim(),
    processingStatus,
    paymentStatus: 'Pending',
    operatorName: input.resolvedOperator,
    createdByUid: input.createdByUid,
  });

  await writeAudit(
    input.resolvedOperator,
    'SMS_PROCESSED',
    'Transaction',
    id,
    `${parsed.provider} $${parsed.usdAmount} from ${parsed.senderPhone} (${parsed.smsReference}) -> ${processingStatus}`
  );

  return {
    status: 201 as const,
    body: { transaction: created },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Current account profile (available before activation so UI can show activation gate)
  app.get('/api/me', requireAuth, (req: AuthRequest, res: Response) => {
    res.json({ user: req.appUser });
  });

  // Activate signed-in account using an Admin-issued one-time key
  app.post('/api/auth/activate-key', requireAuth, async (req: AuthRequest, res: Response) => {
    const uid = req.appUser!.uid;
    if (!checkKeyRateLimit(uid)) {
      res.status(429).json({
        error: 'Too many invalid attempts. Please wait 15 minutes and try again.',
      });
      return;
    }

    const rawKey = typeof req.body?.key === 'string' ? req.body.key : '';
    if (!rawKey.trim()) {
      res.status(400).json({ error: 'Please enter an activation key.' });
      return;
    }

    try {
      await ensureSeedData();
      const activatedUser = await redeemActivationKey({
        uid,
        email: req.appUser!.email,
        rawKey,
      });
      clearKeyAttempts(uid);
      res.json({ user: activatedUser });
    } catch (error) {
      if (error instanceof InvalidActivationKeyError) {
        recordFailedKeyAttempt(uid);
        res.status(400).json({ error: error.message });
        return;
      }
      handleServerError(res, error);
    }
  });

  // Admin: list users and activation keys
  app.get(
    '/api/admin/access',
    requireAuth,
    requireAdmin,
    async (_req: AuthRequest, res: Response) => {
      try {
        const [allUsers, keys] = await Promise.all([
          listUsers(),
          listActivationKeys(),
        ]);
        res.json({ users: allUsers, activationKeys: keys });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Admin: generate a new single-use activation key (plaintext shown once)
  app.post(
    '/api/admin/activation-keys',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const rawRole = req.body?.role;
        const role: AccountRole = rawRole === 'admin' ? 'admin' : 'user';
        const label =
          typeof req.body?.label === 'string' ? req.body.label.trim() : '';
        const rawDays = req.body?.expiresInDays;
        const expiresInDays =
          typeof rawDays === 'number' && Number.isFinite(rawDays) && rawDays > 0
            ? Math.min(Math.floor(rawDays), 365)
            : null;

        const { record, plainKey } = await createActivationKey({
          role,
          label,
          expiresInDays,
          createdByUid: req.appUser!.uid,
        });

        await writeAudit(
          req.appUser!.displayName || req.appUser!.email,
          'ACTIVATION_KEY_CREATED',
          'ActivationKey',
          record.id,
          `Created ${role} activation key ${record.keyHint}${label ? ` (${label})` : ''}`
        );

        res.status(201).json({ key: record, plainKey });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Admin: revoke an unused activation key
  app.patch(
    '/api/admin/activation-keys/:id/revoke',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        const { id } = req.params;
        const updated = await revokeActivationKey(id);
        if (!updated) {
          res.status(404).json({ error: 'Active key not found or already used.' });
          return;
        }
        await writeAudit(
          req.appUser!.displayName || req.appUser!.email,
          'ACTIVATION_KEY_REVOKED',
          'ActivationKey',
          id,
          `Revoked activation key ${updated.keyHint}`
        );
        res.json({ key: updated });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Admin: update a registered user's role or active status
  app.patch(
    '/api/admin/users/:uid',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        const { uid } = req.params;
        const { role, isActive } = req.body ?? {};

        const target = await getUserByUid(uid);
        if (!target) {
          res.status(404).json({ error: 'User account not found.' });
          return;
        }

        if (uid === req.appUser!.uid && (role === 'user' || isActive === false)) {
          res.status(400).json({
            error: 'You cannot demote or suspend your own active Admin account.',
          });
          return;
        }

        const nextRole: AccountRole | undefined =
          role === 'admin' || role === 'user' ? role : undefined;
        const nextActive: boolean | undefined =
          typeof isActive === 'boolean' ? isActive : undefined;

        const updated = await updateUserAccess(uid, {
          role: nextRole,
          isActive: nextActive,
        });

        await writeAudit(
          req.appUser!.displayName || req.appUser!.email,
          'USER_ACCESS_UPDATED',
          'User',
          uid,
          `Updated ${target.email} -> role: ${updated?.role}, active: ${updated?.isActive}`
        );

        res.json({ user: updated });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Active User + Admin routes
  app.get(
    '/api/bootstrap',
    requireAuth,
    requireActiveUser,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const payload = await getBootstrapData(req.appUser!);
        res.json(payload);
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.post(
    '/api/sms/test-parse',
    requireAuth,
    requireActiveUser,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { rawSms = '', senderHeader = '' } = req.body ?? {};
        const parsers = await getParsers();
        const result = parseIncomingSms(
          String(rawSms),
          String(senderHeader),
          parsers,
          new Date().toISOString()
        );
        res.json(result);
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Admin: manage permanent SMS Webhook Keys for Android APK background SMS ingestion
  app.get(
    '/api/admin/webhook-keys',
    requireAuth,
    requireAdmin,
    async (_req: AuthRequest, res: Response) => {
      try {
        const keys = await listSmsWebhookKeys();
        res.json({ keys });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.post(
    '/api/admin/webhook-keys',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const label =
          typeof req.body?.label === 'string' ? req.body.label.trim() : '';
        const { record, plainKey } = await createSmsWebhookKey({
          label,
          createdByUid: req.appUser!.uid,
        });
        await writeAudit(
          req.appUser!.displayName || req.appUser!.email,
          'WEBHOOK_KEY_CREATED',
          'SmsWebhookKey',
          record.id,
          `Created SMS webhook key ${record.keyHint} (${record.label})`
        );
        res.status(201).json({ key: record, plainKey });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.patch(
    '/api/admin/webhook-keys/:id/revoke',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        const { id } = req.params;
        const updated = await revokeSmsWebhookKey(id);
        if (!updated) {
          res.status(404).json({ error: 'Active webhook key not found.' });
          return;
        }
        await writeAudit(
          req.appUser!.displayName || req.appUser!.email,
          'WEBHOOK_KEY_REVOKED',
          'SmsWebhookKey',
          id,
          `Revoked SMS webhook key ${updated.keyHint}`
        );
        res.json({ key: updated });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Admin: download ready-to-build Android APK wrapper project + GitHub Actions workflow as ZIP
  app.get(
    '/api/admin/export-android-apk',
    requireAuth,
    requireAdmin,
    async (_req: AuthRequest, res: Response) => {
      try {
        const rootDir = path.resolve(process.cwd());
        const wrapperDir = path.resolve(rootDir, 'android_apk_wrapper');
        const workflowFile = path.resolve(
          rootDir,
          '.github',
          'workflows',
          'build-android-apk.yml'
        );

        const zip = new JSZip();

        const walk = (dir: string) => {
          if (!fs.existsSync(dir)) return;
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const fullPath = path.resolve(dir, entry.name);
            if (!fullPath.startsWith(wrapperDir + path.sep)) continue;
            if (entry.isDirectory()) {
              walk(fullPath);
            } else {
              const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
              zip.file(rel, fs.readFileSync(fullPath));
            }
          }
        };

        walk(wrapperDir);

        if (fs.existsSync(workflowFile)) {
          zip.file(
            '.github/workflows/build-android-apk.yml',
            fs.readFileSync(workflowFile)
          );
        }

        const buffer = await zip.generateAsync({ type: 'nodebuffer' });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="garoose-exchange-android-apk-project.zip"'
        );
        res.send(buffer);
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Automatic SMS webhook for Android APK BroadcastReceiver / SMS Forwarder / Tasker
  app.post('/api/sms/webhook', async (req, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkMapRateLimit(webhookFailAttempts, clientIp, 10, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'Too many invalid webhook key attempts. Try again later.',
      });
      return;
    }

    const headerKey = req.headers['x-webhook-key'];
    const authHeader = req.headers.authorization;
    const rawKey =
      typeof headerKey === 'string' && headerKey.trim()
        ? headerKey.trim()
        : typeof authHeader === 'string' && authHeader.startsWith('Webhook ')
          ? authHeader.slice('Webhook '.length).trim()
          : '';

    if (!rawKey) {
      bumpMapCounter(webhookFailAttempts, clientIp, 15 * 60 * 1000);
      res.status(401).json({ error: 'Missing X-Webhook-Key header.' });
      return;
    }

    try {
      const keyRecord = await verifySmsWebhookKey(rawKey);
      if (!keyRecord) {
        bumpMapCounter(webhookFailAttempts, clientIp, 15 * 60 * 1000);
        res.status(401).json({ error: 'Invalid or revoked webhook key.' });
        return;
      }

      if (!checkMapRateLimit(webhookTraffic, keyRecord.id, 60, 60 * 1000)) {
        res.status(429).json({ error: 'Webhook rate limit exceeded.' });
        return;
      }
      bumpMapCounter(webhookTraffic, keyRecord.id, 60 * 1000);

      await ensureSeedData();
      const { rawSms = '', senderHeader = '', message = '', sender = '', receivedAt } =
        req.body ?? {};
      const resolvedRawSms = String(rawSms || message || '');
      const resolvedSenderHeader = String(senderHeader || sender || '');

      const result = await processSmsIngestion({
        rawSms: resolvedRawSms,
        senderHeader: resolvedSenderHeader,
        receivedAt: receivedAt ? String(receivedAt) : undefined,
        resolvedOperator: `Android Auto (${keyRecord.label})`,
        createdByUid: keyRecord.createdByUid,
      });

      if (result.status === 422) {
        res.status(200).json({ ok: true, ignored: true, reason: result.body.error });
        return;
      }

      res.status(result.status).json(result.body);
    } catch (error) {
      if (error instanceof DuplicateReferenceError) {
        res.status(409).json({ duplicate: true, error: error.message });
        return;
      }
      handleServerError(res, error);
    }
  });

  app.post(
    '/api/sms/ingest',
    requireAuth,
    requireActiveUser,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const {
          rawSms = '',
          senderHeader = '',
          receivedAt,
          actorId,
          operatorName,
        } = req.body ?? {};

        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );
        const resolvedOperator =
          actor?.name ||
          String(
            operatorName ||
              req.appUser?.displayName ||
              req.appUser?.email ||
              'Branch Operator'
          );

        const result = await processSmsIngestion({
          rawSms: String(rawSms),
          senderHeader: String(senderHeader),
          receivedAt: receivedAt ? String(receivedAt) : undefined,
          resolvedOperator,
          createdByUid: req.appUser!.uid,
        });

        res.status(result.status).json(result.body);
      } catch (error) {
        if (error instanceof DuplicateReferenceError) {
          res.status(409).json({ duplicate: true, error: error.message });
          return;
        }
        handleServerError(res, error);
      }
    }
  );

  app.post(
    '/api/transactions/:id/calculate',
    requireAuth,
    requireActiveUser,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { id } = req.params;
        const { actorId } = req.body ?? {};
        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );
        const tx = await getTransactionById(id);
        if (!tx) {
          res.status(404).json({ error: 'Transaction not found.' });
          return;
        }
        if (tx.paymentStatus === 'Successful') {
          res
            .status(400)
            .json({ error: 'Confirmed transactions cannot be recalculated.' });
          return;
        }

        const settings = await getSettings();
        const sosAmount = calculateSosAmount(tx.usdAmount, settings.exchangeRate);
        const prefix = getProviderUssdPrefix(
          tx.provider,
          settings.edahabUssdPrefix,
          settings.zaadUssdPrefix
        );
        const ussdCode = generateUssdCode(tx.senderPhone, sosAmount, prefix);

        const updated = await updateTransactionCalculation(
          id,
          settings.exchangeRate,
          sosAmount,
          ussdCode
        );

        await writeAudit(
          actor?.name || req.appUser?.displayName || 'Operator',
          'TRANSACTION_CALCULATED',
          'Transaction',
          id,
          `Calculated ${sosAmount} SOS at ${settings.exchangeRate} -> ${ussdCode}`
        );

        res.json({ transaction: updated });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.post(
    '/api/transactions/:id/prepare-dialer',
    requireAuth,
    requireActiveUser,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { id } = req.params;
        const { actorId, userConfirmed, targetProvider } = req.body ?? {};
        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );

        if (actor && !actor.canOpenDialer) {
          res.status(403).json({
            error: `${actor.name} (${actor.role}) does not have permission to open the USSD dialer.`,
          });
          return;
        }

        const tx = await getTransactionById(id);
        if (!tx) {
          res.status(404).json({ error: 'Transaction not found.' });
          return;
        }

        const settings = await getSettings();
        if (settings.requireConfirmationBeforeDialer && !userConfirmed) {
          res.status(400).json({
            error: 'Explicit operator confirmation is required before opening the dialer.',
          });
          return;
        }

        const chosenProvider: ProviderName =
          targetProvider === 'eDahab Dollar' || targetProvider === 'ZAAD Dollar'
            ? targetProvider
            : tx.provider;

        const expectedPrefix = getProviderUssdPrefix(
          chosenProvider,
          settings.edahabUssdPrefix,
          settings.zaadUssdPrefix
        );

        const sosAmount =
          tx.sosAmount && tx.sosAmount !== '0'
            ? tx.sosAmount
            : calculateSosAmount(tx.usdAmount, tx.exchangeRate || settings.exchangeRate);

        let launchCode = tx.ussdCode;
        if (!isValidUssdCode(launchCode, expectedPrefix)) {
          try {
            launchCode = generateUssdCode(tx.senderPhone, sosAmount, expectedPrefix);
          } catch (err) {
            res.status(400).json({ error: (err as Error).message });
            return;
          }
        }

        const updated = await updateTransactionDialerOpened(
          id,
          launchCode,
          actor?.name || tx.operatorName
        );

        await writeAudit(
          actor?.name || req.appUser?.displayName || 'Operator',
          'DIALER_OPENED',
          'Transaction',
          id,
          `Launched ${chosenProvider} dialer URI tel:${encodeURIComponent(launchCode)}`
        );

        res.json({ transaction: updated });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.post(
    '/api/transactions/:id/confirm-payment',
    requireAuth,
    requireActiveUser,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { id } = req.params;
        const { actorId, outcome, notes } = req.body ?? {};
        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );

        if (actor && !actor.canConfirmPayment) {
          res.status(403).json({
            error: `${actor.name} (${actor.role}) does not have permission to confirm payment outcomes.`,
          });
          return;
        }

        const tx = await getTransactionById(id);
        if (!tx) {
          res.status(404).json({ error: 'Transaction not found.' });
          return;
        }

        const validOutcomes: PaymentStatus[] = ['Successful', 'Failed', 'Pending'];
        if (!validOutcomes.includes(outcome)) {
          res.status(400).json({ error: 'Invalid payment outcome.' });
          return;
        }

        const nextProcessing: ProcessingStatus =
          outcome === 'Successful'
            ? 'Payment Confirmed'
            : outcome === 'Failed'
              ? 'Payment Failed'
              : 'Awaiting Confirmation';

        const cleanNotes = notes ? String(notes).trim() : null;
        const updated = await updateTransactionOutcome(
          id,
          nextProcessing,
          outcome,
          cleanNotes,
          actor?.name
        );

        await writeAudit(
          actor?.name || req.appUser?.displayName || 'Operator',
          `PAYMENT_${outcome.toUpperCase()}`,
          'Transaction',
          id,
          `Marked payment ${outcome}${cleanNotes ? ` (${cleanNotes})` : ''}`
        );

        res.json({ transaction: updated });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  // Admin-only configuration routes
  app.patch(
    '/api/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const {
          actorId,
          exchangeRate,
          autoSmsReading,
          autoCalculation,
          autoDialerPrep,
          edahabUssdPrefix,
          zaadUssdPrefix,
        } = req.body ?? {};

        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );
        if (actor && !actor.canEditRate) {
          res.status(403).json({
            error: `${actor.name} (${actor.role}) is not authorized to change Admin settings.`,
          });
          return;
        }

        const current = await getSettings();
        const nextRate =
          exchangeRate !== undefined
            ? String(exchangeRate).trim()
            : current.exchangeRate;
        const parsedRate = tryParsePositiveDecimal(nextRate);
        if (!parsedRate) {
          res.status(400).json({ error: 'Exchange rate must be a positive number.' });
          return;
        }

        const cleanEdahabPrefix =
          edahabUssdPrefix !== undefined
            ? String(edahabUssdPrefix).replace(/\D/g, '') || '770'
            : current.edahabUssdPrefix;
        const cleanZaadPrefix =
          zaadUssdPrefix !== undefined
            ? String(zaadUssdPrefix).replace(/\D/g, '') || '220'
            : current.zaadUssdPrefix;

        const actorName = actor?.name || req.appUser?.displayName || 'Admin';
        const nextAutoSms =
          autoSmsReading === undefined
            ? current.autoSmsReading
            : Boolean(autoSmsReading);
        const nextAutoCalc =
          autoCalculation === undefined
            ? current.autoCalculation
            : Boolean(autoCalculation);
        const nextAutoDialer =
          autoDialerPrep === undefined
            ? current.autoDialerPrep
            : Boolean(autoDialerPrep);

        const settings = await updateSettingsRecord({
          exchangeRate: parsedRate.toFixed(0),
          autoSmsReading: nextAutoSms,
          autoCalculation: nextAutoCalc,
          autoDialerPrep: nextAutoDialer,
          edahabUssdPrefix: cleanEdahabPrefix,
          zaadUssdPrefix: cleanZaadPrefix,
          updatedBy: actorName,
        });

        await writeAudit(
          actorName,
          'SETTINGS_UPDATED',
          'AdminSettings',
          '1',
          `Rate: ${parsedRate.toFixed(0)} SOS/USD · eDahab: *${cleanEdahabPrefix}* · ZAAD: *${cleanZaadPrefix}* · AutoSMS: ${nextAutoSms} · AutoCalc: ${nextAutoCalc} · AutoDialerPrep: ${nextAutoDialer}`
        );

        res.json({ settings });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.put(
    '/api/parsers/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { id } = req.params;
        const {
          actorId,
          name,
          senderWhitelist,
          enabled,
          amountRegex,
          phoneRegex,
          referenceRegex,
          datetimeRegex,
          sampleSms,
        } = req.body ?? {};

        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );
        if (actor && !actor.canEditParsers) {
          res.status(403).json({
            error: `${actor.name} (${actor.role}) is not authorized to modify SMS parsers.`,
          });
          return;
        }

        const existing = await getParserById(id);
        if (!existing) {
          res.status(404).json({ error: 'Parser rule not found.' });
          return;
        }

        try {
          new RegExp(String(amountRegex));
          new RegExp(String(phoneRegex));
          new RegExp(String(referenceRegex));
          if (String(datetimeRegex || '').trim()) {
            new RegExp(String(datetimeRegex));
          }
        } catch (err) {
          res.status(400).json({
            error: `Invalid regular expression syntax: ${(err as Error).message}`,
          });
          return;
        }

        await updateParserRecord(id, {
          name: String(name ?? existing.name),
          senderWhitelist: String(senderWhitelist ?? existing.senderWhitelist),
          enabled: Boolean(enabled),
          amountRegex: String(amountRegex),
          phoneRegex: String(phoneRegex),
          referenceRegex: String(referenceRegex),
          datetimeRegex: String(datetimeRegex ?? ''),
          sampleSms: String(sampleSms ?? existing.sampleSms),
        });

        await writeAudit(
          actor?.name || req.appUser?.displayName || 'Admin',
          'PARSER_UPDATED',
          'SmsParser',
          id,
          `Updated regex rules for ${existing.provider}`
        );

        res.json({ parsers: await getParsers() });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.post(
    '/api/staff',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { actorId, name, role } = req.body ?? {};
        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );
        if (actor && actor.role !== 'Admin') {
          res.status(403).json({ error: 'Only Admins can add staff members.' });
          return;
        }

        const cleanName = String(name || '').trim();
        if (!cleanName) {
          res.status(400).json({ error: 'Staff name is required.' });
          return;
        }

        const validRoles: StaffRole[] = ['Admin', 'Cashier', 'Auditor'];
        const resolvedRole: StaffRole = validRoles.includes(role) ? role : 'Cashier';
        const id = `staff_${crypto.randomBytes(4).toString('hex')}`;
        const isAdmin = resolvedRole === 'Admin';
        const isCashier = resolvedRole === 'Cashier';

        await addStaffMemberRecord({
          id,
          name: cleanName,
          role: resolvedRole,
          canEditRate: isAdmin,
          canOpenDialer: isAdmin || isCashier,
          canConfirmPayment: isAdmin || isCashier,
          canEditParsers: isAdmin,
        });

        await writeAudit(
          actor?.name || req.appUser?.displayName || 'Admin',
          'STAFF_ADDED',
          'StaffMember',
          id,
          `Added ${cleanName} as ${resolvedRole}`
        );

        res.status(201).json({ staff: await getStaff() });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.patch(
    '/api/staff/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureSeedData();
        const { id } = req.params;
        const {
          actorId,
          active,
          canEditRate,
          canOpenDialer,
          canConfirmPayment,
          canEditParsers,
        } = req.body ?? {};

        const actor = await getStaffActor(
          typeof actorId === 'string' ? actorId : undefined
        );
        if (actor && actor.role !== 'Admin') {
          res.status(403).json({ error: 'Only Admins can modify staff permissions.' });
          return;
        }

        const existing = await getStaffById(id);
        if (!existing) {
          res.status(404).json({ error: 'Staff member not found.' });
          return;
        }

        await updateStaffPermissionsRecord(id, {
          active: active === undefined ? existing.active : Boolean(active),
          canEditRate:
            canEditRate === undefined ? existing.canEditRate : Boolean(canEditRate),
          canOpenDialer:
            canOpenDialer === undefined
              ? existing.canOpenDialer
              : Boolean(canOpenDialer),
          canConfirmPayment:
            canConfirmPayment === undefined
              ? existing.canConfirmPayment
              : Boolean(canConfirmPayment),
          canEditParsers:
            canEditParsers === undefined
              ? existing.canEditParsers
              : Boolean(canEditParsers),
        });

        await writeAudit(
          actor?.name || req.appUser?.displayName || 'Admin',
          'STAFF_PERMISSIONS_UPDATED',
          'StaffMember',
          id,
          `Updated permissions for ${existing.name}`
        );

        res.json({ staff: await getStaff() });
      } catch (error) {
        handleServerError(res, error);
      }
    }
  );

  app.use((err: Error, _req: AuthRequest, res: Response, _next: NextFunction) => {
    console.error('[server] Unhandled error:', err);
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Garoose Exchange server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
