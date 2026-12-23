-- Data only. "Setup completed" used to mean "both NIC photos uploaded"; it is now a profile-completeness flag that the
-- application recomputes on write (decision D-IDENTITY-1). Every existing student is marked complete so nobody is locked
-- out when the server-side guard goes live. Students with no birth date or no way to reach the family are not hidden by this:
-- the front desk finds them with the "missing details" filter, which reads the stored data, not this flag.
UPDATE "User" SET "setupCompleted" = true WHERE "role" = 'STUDENT' AND "setupCompleted" = false;
