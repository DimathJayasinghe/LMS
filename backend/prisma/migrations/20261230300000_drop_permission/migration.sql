-- D-IDENTITY-4: per-user permission overrides were never read or written by the application.
-- The table is dropped only when it is empty, so rows somebody added by hand are never lost. If this migration refuses,
-- export and clear the rows, then run `prisma migrate resolve --rolled-back 20261230300000_drop_permission` and deploy again.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Permission") THEN
    RAISE EXCEPTION 'The "Permission" table holds rows. It was expected to be empty; nothing was dropped.';
  END IF;
END
$$;

DROP TABLE "Permission";
