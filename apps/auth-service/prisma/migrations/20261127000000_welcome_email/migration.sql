CREATE TYPE "WelcomeEmailState" AS ENUM ('PENDING', 'SENT', 'FAILED');

CREATE TABLE "WelcomeEmail" (
    "userId" UUID NOT NULL,
    "state" "WelcomeEmailState" NOT NULL DEFAULT 'PENDING',
    "nextDispatchAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "WelcomeEmail_pkey" PRIMARY KEY ("userId")
);

CREATE INDEX "WelcomeEmail_state_nextDispatchAt_userId_idx"
    ON "WelcomeEmail"("state", "nextDispatchAt", "userId");

ALTER TABLE "WelcomeEmail" ADD CONSTRAINT "WelcomeEmail_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
