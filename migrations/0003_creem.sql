-- Revenue comes from Creem instead of Dodo Payments.
ALTER TABLE sites ADD COLUMN creem_webhook_secret TEXT;
ALTER TABLE sites DROP COLUMN dodo_webhook_secret;

-- A Creem subscription's first payment arrives twice (checkout.completed and subscription.paid),
-- and refunds name the transaction they reverse; both are matched through these.
ALTER TABLE payments ADD COLUMN subscription_id TEXT;
CREATE INDEX payments_subscription ON payments (site_id, subscription_id, ts);
