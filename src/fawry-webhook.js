function amountToPiasters(value) {
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;

  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0'));
  return whole * 100n + fraction;
}

export async function processFawryWebhook(body, withTransaction) {
  const merchantRef = String(body?.merchantRefNumber ?? '').trim();
  if (!merchantRef) return { missing: true };

  return withTransaction(async client => {
    const result = await client.query(
      `SELECT p.*, o.id AS internal_order_id, o.total_piasters
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.merchant_ref_num = $1
       FOR UPDATE OF p, o`,
      [merchantRef]
    );

    const payment = result.rows[0];
    if (!payment) return { missing: true };

    const received = amountToPiasters(body.orderAmount);
    const orderAmount = BigInt(payment.total_piasters);
    const paymentAmount = BigInt(payment.amount_piasters);

    if (
      received === null ||
      received !== orderAmount ||
      paymentAmount !== orderAmount
    ) {
      return { mismatch: true };
    }

    const status = String(body.orderStatus ?? '').toUpperCase();
    const paymentRef = String(body.fawryRefNumber ?? body.referenceNumber ?? '');

    if (status === 'PAID') {
      if (payment.status !== 'paid') {
        await client.query(
          `UPDATE payments
           SET status='paid',
               provider_ref_num=COALESCE(NULLIF($2,''), provider_ref_num),
               provider_payload=$3,
               updated_at=NOW()
           WHERE id=$1`,
          [
            payment.id,
            paymentRef,
            JSON.stringify({
              orderStatus: status,
              paymentMethod: body.paymentMethod
            })
          ]
        );
      }
    } else if (['EXPIRED', 'CANCELED', 'FAILED'].includes(status)) {
      if (payment.status !== 'paid') {
        await client.query(
          `UPDATE payments
           SET status=$2, provider_payload=$3, updated_at=NOW()
           WHERE id=$1`,
          [
            payment.id,
            status === 'EXPIRED' ? 'expired' : 'failed',
            JSON.stringify({ orderStatus: status })
          ]
        );
      }
    } else {
      return { ok: true, ignored: true };
    }

    // Derive the order state from every payment attempt, not just this callback.
    const states = await client.query(
      `SELECT
         COALESCE(bool_or(status='paid'), FALSE) AS has_paid,
         COALESCE(bool_or(status IN ('created','pending')), FALSE) AS has_pending
       FROM payments
       WHERE order_id=$1`,
      [payment.internal_order_id]
    );

    const state = states.rows[0];
    const orderPaymentStatus = state.has_paid
      ? 'paid'
      : state.has_pending
        ? 'pending'
        : 'failed';

    await client.query(
      `UPDATE orders
       SET payment_status=$2,
           status=CASE WHEN $2='paid' THEN 'paid' ELSE status END,
           updated_at=NOW()
       WHERE id=$1
         AND (payment_status <> 'paid' OR $2='paid')`,
      [payment.internal_order_id, orderPaymentStatus]
    );

    return { ok: true };
  });
}
