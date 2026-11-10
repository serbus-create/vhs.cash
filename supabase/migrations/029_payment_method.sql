BEGIN;
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'prevod'
  CHECK (payment_method IN ('prevod', 'hotove'));
COMMIT;
