import crypto from 'node:crypto';

export function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}
export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aa = Buffer.from(a.toLowerCase(), 'hex');
  const bb = Buffer.from(b.toLowerCase(), 'hex');
  return aa.length === 32 && bb.length === 32 && crypto.timingSafeEqual(aa, bb);
}
export function money(piasters) {
  return (Number(piasters) / 100).toFixed(2);
}
export function newMerchantReference() {
  return `${Date.now()}${crypto.randomInt(100000, 999999)}`;
}


export function verifyFawryNotificationSignature(body, secureKey) {
  if (!body || typeof secureKey !== 'string' || !secureKey) return false;
  const required = [
    body.fawryRefNumber ?? body.referenceNumber,
    body.merchantRefNumber, body.paymentAmount,
    body.orderAmount, body.orderStatus, body.paymentMethod
  ];
  if (required.some(value => value === undefined || value === null || String(value).length === 0)) return false;

  const amount = value => {
    if (value === undefined || value === null || value === '') return '';
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(2) : null;
  };
  const paymentAmount = amount(body.paymentAmount);
  const orderAmount = amount(body.orderAmount);
  const fawryFees = amount(body.fawryFees);
  const shippingFees = amount(body.shippingFees);
  if ([paymentAmount, orderAmount, fawryFees, shippingFees].includes(null)) return false;

  const signaturePayload =
    String(body.referenceNumber ?? body.fawryRefNumber ?? '') +
    String(body.merchantRefNumber) + paymentAmount + orderAmount +
    String(body.orderStatus) + String(body.paymentMethod) +
    fawryFees + shippingFees + String(body.authNumber ?? '') +
    String(body.customerMail ?? '') + String(body.customerMobile ?? '') + secureKey;

  return safeEqualHex(sha256(signaturePayload), String(body.messageSignature ?? ''));
}
