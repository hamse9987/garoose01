import Decimal from 'decimal.js';
import type { ParsedSmsResult, SmsParserRule } from './types';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

/**
 * Normalizes Somali / Somaliland phone numbers to canonical local digits (e.g. 634433912).
 * Strips +252 / 252 / leading 0 without hardcoding any fixed prefix.
 */
export function normalizeSomaliPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('252') && digits.length >= 11) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0') && digits.length >= 9) {
    digits = digits.slice(1);
  }
  if (digits.length < 7 || digits.length > 12) {
    return null;
  }
  return digits;
}

export function tryParsePositiveDecimal(raw: string): Decimal | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  try {
    const val = new Decimal(cleaned);
    if (!val.isFinite() || val.lte(0)) return null;
    return val;
  } catch {
    return null;
  }
}

export function normalizeUsdAmount(raw: string): string {
  const val = tryParsePositiveDecimal(raw);
  if (!val) {
    throw new Error('USD amount must be a positive decimal value.');
  }
  return val.toFixed(2);
}

/**
 * Calculates SOS payout using exact base-10 decimal arithmetic:
 * Example: $20.00 * 10000 = 200000 SOS
 */
export function calculateSosAmount(usdAmount: string, exchangeRate: string): string {
  const usd = tryParsePositiveDecimal(usdAmount);
  const rate = tryParsePositiveDecimal(exchangeRate);
  if (!usd || !rate) {
    throw new Error('Both USD amount and exchange rate must be positive numbers.');
  }
  const product = usd.times(rate);
  return product.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
}

/**
 * Resolves the USSD service code for each mobile money provider:
 * - eDahab Dollar (Somtel): 770  -> *770*<PHONE>*<SOS>#
 * - ZAAD Dollar (Telesom):  220  -> *220*<PHONE>*<SOS>#
 */
export function getProviderUssdPrefix(
  provider: string,
  edahabPrefix = '770',
  zaadPrefix = '220'
): string {
  const normalized = provider.toLowerCase();
  if (normalized.includes('edahab') || normalized.includes('somtel')) {
    return edahabPrefix.replace(/\D/g, '') || '770';
  }
  return zaadPrefix.replace(/\D/g, '') || '220';
}

/**
 * Validates sender phone and calculated SOS amount before generating USSD code:
 * - eDahab format:  *770*<SENDER_PHONE_NUMBER>*<CALCULATED_SOS_AMOUNT>#
 * - Telesom/ZAAD:   *220*<SENDER_PHONE_NUMBER>*<CALCULATED_SOS_AMOUNT>#
 */
export function generateUssdCode(
  senderPhone: string,
  sosAmount: string,
  prefix = '220'
): string {
  const cleanPrefix = prefix.replace(/\D/g, '');
  const cleanPhone = senderPhone.replace(/\D/g, '');
  const cleanSos = sosAmount.replace(/\D/g, '');

  if (!cleanPrefix) {
    throw new Error('USSD service prefix is required.');
  }
  if (!/^\d{7,12}$/.test(cleanPhone)) {
    throw new Error('Sender phone number is missing or invalid for USSD generation.');
  }
  if (!/^[1-9]\d*$/.test(cleanSos)) {
    throw new Error('Calculated SOS amount must be a positive whole number.');
  }

  const code = `*${cleanPrefix}*${cleanPhone}*${cleanSos}#`;
  if (!isValidUssdCode(code, cleanPrefix)) {
    throw new Error('Generated USSD code failed final validation check.');
  }
  return code;
}

export function isValidUssdCode(code: string, prefix?: string): boolean {
  const trimmed = code.trim();
  if (prefix) {
    const cleanPrefix = prefix.replace(/\D/g, '');
    if (!cleanPrefix) return false;
    const pattern = new RegExp(`^\\*${cleanPrefix}\\*\\d{7,12}\\*[1-9]\\d*#$`);
    return pattern.test(trimmed);
  }
  return /^\*\d{2,6}\*\d{7,12}\*[1-9]\d*#$/.test(trimmed);
}

/**
 * Runs configurable regex rules for eDahab Dollar and ZAAD Dollar.
 * Rejects unrelated SMS messages (personal texts, carrier promos, OTPs).
 */
export function parseIncomingSms(
  rawSms: string,
  senderHeader: string,
  rules: SmsParserRule[],
  fallbackTimestamp: string
): ParsedSmsResult {
  const normalizedBody = rawSms.trim();
  if (!normalizedBody) {
    return { matched: false, reason: 'SMS body is empty.' };
  }

  const normalizedHeader = senderHeader.trim().toLowerCase();
  const enabledRules = rules.filter((r) => r.enabled);

  if (enabledRules.length === 0) {
    return { matched: false, reason: 'No enabled SMS parser rules are configured.' };
  }

  for (const rule of enabledRules) {
    const allowedSenders = rule.senderWhitelist
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (normalizedHeader && allowedSenders.length > 0) {
      const headerMatches = allowedSenders.some((s) => normalizedHeader.includes(s));
      const bodyKeyword = rule.provider.split(' ')[0].toLowerCase();
      const bodyMentionsProvider = normalizedBody.toLowerCase().includes(bodyKeyword);
      if (!headerMatches && !bodyMentionsProvider) {
        continue;
      }
    }

    let amountRe: RegExp;
    let phoneRe: RegExp;
    let refRe: RegExp;
    let dtRe: RegExp | null = null;

    try {
      amountRe = new RegExp(rule.amountRegex, 'i');
      phoneRe = new RegExp(rule.phoneRegex, 'i');
      refRe = new RegExp(rule.referenceRegex, 'i');
      if (rule.datetimeRegex.trim()) {
        dtRe = new RegExp(rule.datetimeRegex, 'i');
      }
    } catch {
      continue;
    }

    const amountMatch = amountRe.exec(normalizedBody);
    const phoneMatch = phoneRe.exec(normalizedBody);
    const refMatch = refRe.exec(normalizedBody);

    if (!amountMatch?.[1] || !phoneMatch?.[1] || !refMatch?.[1]) {
      continue;
    }

    const parsedUsd = tryParsePositiveDecimal(amountMatch[1]);
    const normalizedPhone = normalizeSomaliPhone(phoneMatch[1]);
    const normalizedRef = refMatch[1].trim().toUpperCase();

    if (!parsedUsd || !normalizedPhone || normalizedRef.length < 3) {
      continue;
    }

    let extractedTimestamp = fallbackTimestamp;
    if (dtRe) {
      const dtMatch = dtRe.exec(normalizedBody);
      if (dtMatch?.[1]) {
        extractedTimestamp = dtMatch[1].trim();
      }
    }

    return {
      matched: true,
      ruleId: rule.id,
      provider: rule.provider,
      usdAmount: parsedUsd.toFixed(2),
      senderPhone: normalizedPhone,
      smsReference: normalizedRef,
      smsTimestamp: extractedTimestamp,
    };
  }

  return {
    matched: false,
    reason:
      'Unrelated or unsupported SMS format: did not match active eDahab Dollar or ZAAD Dollar parser rules.',
  };
}
