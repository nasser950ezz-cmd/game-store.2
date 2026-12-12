import { config } from './config.js';
import { sha256, money, verifyFawryNotificationSignature } from './security.js';

export function fawryConfigured() {
  return config.FAWRY_MODE === 'production' &&
    Boolean(config.FAWRY_MERCHANT_CODE && config.FAWRY_SECURE_KEY && config.FAWRY_WEBHOOK_URL) &&
    config.FAWRY_WEBHOOK_URL.startsWith('https://') &&
    config.FAWRY_CHARGE_URL.startsWith('https://') &&
    !config.FAWRY_CHARGE_URL.includes('fawrystaging.com');
}

export function buildFawryCharge({ merchantRefNum, amountPiasters, customerName, customerMobile, customerEmail, itemName }) {
  if (!fawryConfigured()) throw new Error('Fawry merchant credentials are not configured');
  const amount = money(amountPiasters);
  const paymentMethod = config.FAWRY_PAYMENT_METHOD;
  const signature = sha256(
    config.FAWRY_MERCHANT_CODE + merchantRefNum + '' + paymentMethod + amount + config.FAWRY_SECURE_KEY
  );
  return {
    merchantCode: config.FAWRY_MERCHANT_CODE,
    merchantRefNum,
    paymentMethod,
    customerName,
    customerMobile,
    customerEmail,
    amount,
    currencyCode: 'EGP',
    description: `Game Store order ${merchantRefNum}`,
    language: 'ar-eg',
    chargeItems: [{
      itemId: `ORDER-${merchantRefNum}`,
      description: String(itemName).slice(0, 100),
      price: amount,
      quantity: '1'
    }],
    orderWebHookUrl: config.FAWRY_WEBHOOK_URL || undefined,
    signature
  };
}

export async function createFawryCharge(payload) {
  if (!fawryConfigured()) throw new Error('الدفع غير مفعّل: بيانات تاجر فوري غير موجودة');
  const response = await fetch(config.FAWRY_CHARGE_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || Number(body.statusCode) !== 200) {
    const error = new Error('Fawry rejected the payment request');
    error.providerCode = body.statusCode ?? response.status;
    throw error;
  }
  return body;
}

export function verifyFawryNotification(body) {
  return verifyFawryNotificationSignature(body, config.FAWRY_SECURE_KEY);
}
