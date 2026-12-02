-- =============================================================================
-- 280 · One payment, several ways of paying (the owner, 2 December 2026)
-- =============================================================================
-- "If there is a full payment of 1000, it could be 500 cash and 500 online like
-- UPI." Each way is still its own payment posting, so the cash in the drawer,
-- the methods on Payments and the bill's lines stay exactly as they were; the
-- lines taken together at one press share this id, so the bill can say they
-- were one payment (₹1,000: Cash ₹500, UPI ₹500).
--
-- NULL on a payment taken alone, and on every payment before 280. It is the
-- press's idempotency key where the desk sent one. Re-runnable.
-- =============================================================================

alter table payments add column if not exists receipt_id uuid;

comment on column payments.receipt_id is
  'The lines of one payment taken in several ways at one press (2 Dec 2026): '
  'the same id on each. NULL on a payment taken in one way.';
