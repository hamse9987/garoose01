export type ProviderName = 'eDahab Dollar' | 'ZAAD Dollar';

export type ProcessingStatus =
  | 'SMS Received'
  | 'Calculated'
  | 'Awaiting Confirmation'
  | 'Dialer Opened'
  | 'Payment Confirmed'
  | 'Payment Failed';

export type PaymentStatus = 'Pending' | 'Successful' | 'Failed';

export type StaffRole = 'Admin' | 'Cashier' | 'Auditor';

export interface ExchangeTransaction {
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
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSettings {
  exchangeRate: string;
  autoSmsReading: boolean;
  autoCalculation: boolean;
  autoDialerPrep: boolean;
  requireConfirmationBeforeDialer: boolean;
  edahabUssdPrefix: string;
  zaadUssdPrefix: string;
  updatedBy: string;
  updatedAt: string;
}

export interface SmsParserRule {
  id: string;
  provider: ProviderName;
  name: string;
  senderWhitelist: string;
  enabled: boolean;
  amountRegex: string;
  phoneRegex: string;
  referenceRegex: string;
  datetimeRegex: string;
  sampleSms: string;
  updatedAt: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  active: boolean;
  canEditRate: boolean;
  canOpenDialer: boolean;
  canConfirmPayment: boolean;
  canEditParsers: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}

export interface ParsedSmsResult {
  matched: boolean;
  ruleId?: string;
  provider?: ProviderName;
  usdAmount?: string;
  senderPhone?: string;
  smsReference?: string;
  smsTimestamp?: string;
  reason?: string;
}

export type AccountRole = 'admin' | 'user';

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  role: AccountRole;
  isActive: boolean;
  activatedAt: string | null;
  createdAt: string;
}

export interface ActivationKeyRecord {
  id: string;
  keyHint: string;
  role: AccountRole;
  label: string;
  status: 'active' | 'used' | 'revoked';
  expiresAt: string | null;
  usedByEmail: string | null;
  usedAt: string | null;
  createdAt: string;
}

export interface AdminAccessPayload {
  users: AppUser[];
  activationKeys: ActivationKeyRecord[];
}

export interface SmsWebhookKeyRecord {
  id: string;
  keyHint: string;
  label: string;
  status: 'active' | 'revoked';
  lastUsedAt: string | null;
  createdAt: string;
}

export interface BootstrapPayload {
  currentUser: AppUser;
  settings: AdminSettings;
  parsers: SmsParserRule[];
  staff: StaffMember[];
  transactions: ExchangeTransaction[];
  auditLogs: AuditLogEntry[];
}
