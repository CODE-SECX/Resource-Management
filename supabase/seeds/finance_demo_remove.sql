-- Removes only what finance_demo.sql added (links and readings go with their notes and indicators).
-- A link you added yourself to a demo note goes too.
DELETE FROM finance_calls WHERE id::text LIKE 'd1000000-0000-4000-8000-%';
DELETE FROM finance_notes WHERE id::text LIKE 'd0000000-0000-4000-8000-%';
DELETE FROM finance_indicators WHERE id::text LIKE 'd2000000-0000-4000-8000-%';
