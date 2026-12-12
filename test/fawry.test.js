import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, verifyFawryNotificationSignature } from '../src/security.js';

const secureKey = 'unit-test-secure-key';

function callbackPayload() {
    const body = {
        fawryRefNumber: '970177',
        merchantRefNumber: '202612120123456',
        customerMobile: '01000000000',
        customerMail: 'customer@example.test',
        paymentAmount: '152.00',
        orderAmount: '150.00',
        fawryFees: '2.00',
        shippingFees: '',
        orderStatus: 'PAID',
        paymentMethod: 'PAYATFAWRY',
        authNumber: ''
    };
    const signatureText = body.fawryRefNumber + body.merchantRefNumber + '152.00' + '150.00' +
        body.orderStatus + body.paymentMethod + '2.00' + '' + '' +
        body.customerMail + body.customerMobile + secureKey;
    return { ...body, messageSignature: sha256(signatureText) };
}

test('Fawry V2 callback signature accepts the documented field order', () => {
    assert.equal(verifyFawryNotificationSignature(callbackPayload(), secureKey), true);
});

test('Fawry V2 callback signature rejects a changed payment amount', () => {
    const payload = callbackPayload();
    payload.paymentAmount = '151.00';
    assert.equal(verifyFawryNotificationSignature(payload, secureKey), false);
});

test('Fawry V2 callback signature rejects missing required fields', () => {
    const payload = callbackPayload();
    delete payload.paymentMethod;
    assert.equal(verifyFawryNotificationSignature(payload, secureKey), false);
});
