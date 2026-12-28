import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Operator'),
  role: text('role').notNull().default('user'),
  isActive: boolean('is_active').notNull().default(false),
  activatedAt: timestamp('activated_at'),
  activatedByKeyId: text('activated_by_key_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const activationKeys = pgTable(
  'activation_keys',
  {
    id: text('id').primaryKey(),
    keyHash: text('key_hash').notNull().unique(),
    keyHint: text('key_hint').notNull(),
    role: text('role').notNull().default('user'),
    label: text('label').notNull().default(''),
    status: text('status').notNull().default('active'),
    expiresAt: timestamp('expires_at'),
    createdByUid: text('created_by_uid').references(() => users.uid),
    usedByUid: text('used_by_uid').references(() => users.uid),
    usedByEmail: text('used_by_email'),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_activation_keys_status').on(table.status)]
);

export const smsWebhookKeys = pgTable(
  'sms_webhook_keys',
  {
    id: text('id').primaryKey(),
    keyHash: text('key_hash').notNull().unique(),
    keyHint: text('key_hint').notNull(),
    label: text('label').notNull().default('Android SMS Receiver'),
    status: text('status').notNull().default('active'),
    createdByUid: text('created_by_uid').references(() => users.uid),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_sms_webhook_keys_status').on(table.status)]
);

export const adminSettings = pgTable('admin_settings', {
  id: integer('id').primaryKey(),
  exchangeRate: text('exchange_rate').notNull().default('10000'),
  autoSmsReading: boolean('auto_sms_reading').notNull().default(true),
  autoCalculation: boolean('auto_calculation').notNull().default(true),
  autoDialerPrep: boolean('auto_dialer_prep').notNull().default(true),
  requireConfirmation: boolean('require_confirmation').notNull().default(true),
  edahabUssdPrefix: text('edahab_ussd_prefix').notNull().default('770'),
  zaadUssdPrefix: text('zaad_ussd_prefix').notNull().default('220'),
  updatedBy: text('updated_by').notNull().default('Admin'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const smsParsers = pgTable('sms_parsers', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(),
  name: text('name').notNull(),
  senderWhitelist: text('sender_whitelist').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  amountRegex: text('amount_regex').notNull(),
  phoneRegex: text('phone_regex').notNull(),
  referenceRegex: text('reference_regex').notNull(),
  datetimeRegex: text('datetime_regex').notNull().default(''),
  sampleSms: text('sample_sms').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const staffMembers = pgTable('staff_members', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  active: boolean('active').notNull().default(true),
  canEditRate: boolean('can_edit_rate').notNull().default(false),
  canOpenDialer: boolean('can_open_dialer').notNull().default(true),
  canConfirmPayment: boolean('can_confirm_payment').notNull().default(true),
  canEditParsers: boolean('can_edit_parsers').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const transactions = pgTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(),
    senderPhone: text('sender_phone').notNull(),
    usdAmount: text('usd_amount').notNull(),
    exchangeRate: text('exchange_rate').notNull(),
    sosAmount: text('sos_amount').notNull(),
    ussdCode: text('ussd_code').notNull(),
    smsReference: text('sms_reference').notNull().unique(),
    smsTimestamp: text('sms_timestamp').notNull(),
    rawSms: text('raw_sms').notNull(),
    senderHeader: text('sender_header').notNull().default(''),
    processingStatus: text('processing_status').notNull(),
    paymentStatus: text('payment_status').notNull(),
    operatorName: text('operator_name').notNull(),
    createdByUid: text('created_by_uid').references(() => users.uid),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_tx_sender_phone').on(table.senderPhone),
    index('idx_tx_created_at').on(table.createdAt),
  ]
);

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: text('details').notNull(),
});
