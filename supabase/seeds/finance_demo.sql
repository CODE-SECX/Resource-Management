-- DEMO DATA for trying the Finance section and its Ask tab. All figures and predictions are made up.
-- Run the whole file in the Supabase SQL Editor. Running it twice adds nothing new.
-- To remove it again, run finance_demo_remove.sql.

DO $$
DECLARE
  v_email TEXT := '4techusage@gmail.com';  -- your app login email; can stay empty if the project has only one user
  v_user UUID;
BEGIN
  IF v_email = '' THEN
    IF (SELECT count(*) FROM auth.users) <> 1 THEN
      RAISE EXCEPTION 'There is more than one user (or none): put your login email in v_email';
    END IF;
    SELECT id INTO v_user FROM auth.users;
  ELSE
    SELECT id INTO v_user FROM auth.users WHERE lower(email) = lower(v_email);
    IF v_user IS NULL THEN RAISE EXCEPTION 'No user with email %', v_email; END IF;
  END IF;

  -- Notes (ids ending 01-08)
  INSERT INTO finance_notes (id, user_id, kind, title, summary, topic, source, happened_on, sections) VALUES
  ('d0000000-0000-4000-8000-000000000001', v_user, 'concept', 'Policy interest rate',
   'The price of short-term money, set by the central bank.', 'Monetary policy', 'Demo data', NULL,
   '{"how":"<p>The central bank lends to banks at this rate, and other borrowing costs are priced off it.</p>","matters":"<p>It changes loan EMIs, deposit returns and how much companies invest.</p>","trap":"<p>Assuming long-term rates move one for one with it.</p>"}'),
  ('d0000000-0000-4000-8000-000000000002', v_user, 'concept', 'Borrowing and credit growth',
   'How much households and companies borrow.', 'Banking', 'Demo data', NULL,
   '{"how":"<p>Cheaper loans encourage more borrowing, which raises spending.</p>","example":"<p>A home loan EMI falls, so more families can afford to buy.</p>"}'),
  ('d0000000-0000-4000-8000-000000000003', v_user, 'concept', 'Inflation',
   'Money buying less over time.', 'Macro', 'Demo data', NULL,
   '{"how":"<p>Prices rise when spending grows faster than the supply of goods.</p>","trap":"<p>Confusing falling inflation with falling prices.</p>"}'),
  ('d0000000-0000-4000-8000-000000000004', v_user, 'concept', 'Bond prices',
   'Old bonds lose appeal when new ones pay more.', 'Markets', 'Demo data', NULL,
   '{"how":"<p>A bond pays a fixed coupon, so its price adjusts to match the return available on new bonds.</p>","matters":"<p>Debt mutual funds lose value when rates rise.</p>"}'),
  ('d0000000-0000-4000-8000-000000000005', v_user, 'concept', 'Real return',
   'What you earn after inflation.', 'Personal finance', 'Demo data', NULL,
   '{"how":"<p>Take the return on an investment and subtract inflation.</p>","example":"<p>A deposit paying 7% when inflation is 5% gives a real return of about 2%.</p>"}'),
  ('d0000000-0000-4000-8000-000000000006', v_user, 'concept', 'Rupee exchange rate',
   'How many rupees one US dollar costs.', 'Trade', 'Demo data', NULL,
   '{"matters":"<p>A weaker rupee makes imports such as crude oil and gold costlier.</p>"}'),
  ('d0000000-0000-4000-8000-000000000007', v_user, 'event', '2008 global financial crisis',
   'Housing debt went bad and banks stopped trusting each other.', 'Banking', 'Demo data', '2008-09-15',
   '{"what":"<p>Lehman Brothers filed for bankruptcy and credit markets froze.</p>","why":"<p>Risky home loans were repackaged and sold as safe, with heavy borrowing on top.</p>","lesson":"<p>Watch how fast debt is growing and who finally holds the risk.</p>"}'),
  ('d0000000-0000-4000-8000-000000000008', v_user, 'idea', 'Low-cost index funds suit most investors',
   'Fees compound, and few pickers beat the market for long.', 'Investing', 'Demo data', NULL,
   '{"idea":"<p>For long-term goals, hold a broad index fund with a low expense ratio.</p>","for":"<p>Lower fees leave more of the return with the investor.</p>","against":"<p>An index holds expensive companies too, and cannot avoid a falling market.</p>","use":"<p>Make it the core of my portfolio and keep stock picking small.</p>"}')
  ON CONFLICT DO NOTHING;

  -- Plain-text copy of the sections, which search and the assistant read.
  UPDATE finance_notes n SET body_text = (
    SELECT string_agg(regexp_replace(s.value, '<[^>]+>', '', 'g'), E'\n') FROM jsonb_each_text(n.sections) s
  ) WHERE n.user_id = v_user AND n.id::text LIKE 'd0000000-%' AND n.body_text = '';

  -- Cause and effect
  INSERT INTO finance_links (user_id, from_id, to_id, effect)
  SELECT v_user, ('d0000000-0000-4000-8000-00000000000' || f)::uuid, ('d0000000-0000-4000-8000-00000000000' || t)::uuid, e
  FROM (VALUES (1, 2, 'lowers'), (2, 3, 'raises'), (3, 1, 'raises'), (1, 4, 'lowers'), (3, 5, 'lowers'), (6, 3, 'raises')) AS l(f, t, e)
  ON CONFLICT DO NOTHING;

  -- Calls: 6 scored, 1 that can't be judged, 2 due, 2 still open
  INSERT INTO finance_calls (id, user_id, statement, reasoning, confidence, due_date, note_id, outcome, lesson, created_at)
  SELECT ('d1000000-0000-4000-8000-0000000000' || lpad(k::text, 2, '0'))::uuid, v_user, statement, reasoning, confidence, due::date,
         CASE WHEN note IS NULL THEN NULL ELSE ('d0000000-0000-4000-8000-00000000000' || note)::uuid END,
         outcome, lesson, made::timestamptz
  FROM (VALUES
    (1, 'Inflation falls below 5% by June 2026', 'Food prices are cooling.', 90, '2026-06-30', 3, 'right', 'Food prices drove it, as expected.', '2026-01-10'),
    (2, 'The central bank cuts rates at its April 2026 meeting', 'Growth looks weak.', 90, '2026-04-15', 1, 'wrong', 'I ignored that inflation was still above target.', '2026-02-01'),
    (3, 'The rupee strengthens against the dollar by July 2026', 'Oil was falling.', 80, '2026-07-31', 6, 'wrong', 'Capital flows mattered more than oil.', '2026-03-05'),
    (4, 'Bank credit growth slows by September 2026', 'Loan rates stayed high.', 70, '2026-09-30', 2, 'right', '', '2026-04-20'),
    (5, 'Gold ends September 2026 higher than it began the year', 'Uncertainty is high.', 60, '2026-09-30', NULL, 'right', '', '2026-01-05'),
    (6, 'Long-term bond prices rally by October 2026', 'I expected quick rate cuts.', 85, '2026-10-31', 4, 'wrong', 'I assumed cuts would come faster than they did.', '2026-05-12'),
    (7, 'Global trade tensions ease in 2026', 'Talks had restarted.', 55, '2026-11-30', NULL, 'void', 'Too vague to judge. Name a measurable event next time.', '2026-05-30'),
    (8, 'The central bank cuts rates before December 2026', 'Inflation is cooling.', 75, '2026-12-05', 1, NULL, '', '2026-08-10'),
    (9, 'Inflation prints below 4.5% for November 2026', 'Base effect helps.', 65, '2026-12-15', 3, NULL, '', '2026-09-01'),
    (10, 'The policy rate is below 6% by June 2027', 'Real rates look high.', 70, '2027-06-30', 1, NULL, '', '2026-11-15'),
    (11, 'The rupee weakens further by March 2027', 'The import bill is rising.', 60, '2027-03-31', 6, NULL, '', '2026-12-01')
  ) AS c(k, statement, reasoning, confidence, due, note, outcome, lesson, made)
  ON CONFLICT DO NOTHING;

  -- Indicators, marked (demo) so they never clash with ones you track yourself
  INSERT INTO finance_indicators (id, user_id, name, unit) VALUES
    ('d2000000-0000-4000-8000-000000000001', v_user, 'CPI inflation (demo)', '%'),
    ('d2000000-0000-4000-8000-000000000002', v_user, 'Repo rate (demo)', '%'),
    ('d2000000-0000-4000-8000-000000000003', v_user, 'USD/INR (demo)', 'INR')
  ON CONFLICT DO NOTHING;

  INSERT INTO finance_readings (indicator_id, user_id, as_of, value)
  SELECT ('d2000000-0000-4000-8000-00000000000' || i)::uuid, v_user, d::date, v
  FROM (VALUES
    (1, '2026-01-31', 5.7), (1, '2026-03-31', 5.3), (1, '2026-05-31', 4.8), (1, '2026-07-31', 5.4), (1, '2026-09-30', 4.9), (1, '2026-11-30', 4.3),
    (2, '2026-02-01', 6.50), (2, '2026-06-01', 6.50), (2, '2026-08-01', 6.25), (2, '2026-12-01', 6.00),
    (3, '2026-01-31', 86.2), (3, '2026-04-30', 87.1), (3, '2026-07-31', 88.4), (3, '2026-10-31', 88.9), (3, '2026-12-20', 89.6)
  ) AS r(i, d, v)
  ON CONFLICT DO NOTHING;
END $$;
