-- A login is an indivisible pair. Ordinary terminal-only employees have neither.
-- Existing accounts retain their credentials, ID, PIN and booking history.
ALTER TABLE "Employee"
  ALTER COLUMN "email" DROP NOT NULL,
  ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD CONSTRAINT "Employee_login_pair" CHECK (
    ("email" IS NOT NULL AND "passwordHash" IS NOT NULL)
    OR ("email" IS NULL AND "passwordHash" IS NULL AND "role" = 'Employee')
  );
