# Firestore Security Specification (Temu 100k Lottery)

## 1. Data Invariants
1. **Round Ownership**: Every `/rounds/{roundId}` document must have `ownerId == request.auth.uid` on creation and cannot transfer `ownerId` on update.
2. **Master Gate Sync**: Every subcollection document under `/rounds/{roundId}/tickets`, `/winners`, and `/transactions` must reference an existing parent `/rounds/{roundId}` document owned by `request.auth.uid` (or accessed by a verified admin).
3. **Zero Double-Booking / Valid Ticket Numbers**: `ticketNumber` must be an integer within `[1, 5000]` and `paidAmount + remainingAmount` must not exceed negative bounds (`paidAmount >= 0`, `remainingAmount >= 0`, `paidAmount <= ticketPrice`).
4. **No Shadow Fields**: Every write must satisfy strict `keys().hasAll(...)` and `keys().hasOnly(...)` allowlists.
5. **Immutable Audit Fields & Server Time**: `createdAt`, `ownerId`, `roundId`, and `ticketNumber` are immutable once created. Timestamps (`createdAt`, `updatedAt`) must equal `request.time`.
6. **PII Protection**: Participant phone numbers (`buyerPhone`, `winnerPhone`) are only readable by the owning operator or verified admin—never via blanket `isSignedIn()` reads.
7. **Terminal State Locking**: Closed rounds (`status == 'closed'`) and paid winners (`payoutStatus == 'paid'`) lock against further client modifications unless overridden by an admin.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Creating a round with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Authenticated user with `email_verified: false` creating a round or claiming admin -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: Creating `/rounds/r1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Creating a ticket with an extra `"isWinnerOverride": true` field -> `PERMISSION_DENIED`.
5. **Path Variable Poisoning**: Writing to `/rounds/invalid$id!` or a 1,500-char ID -> `PERMISSION_DENIED`.
6. **Orphaned Subcollection Write**: Creating `/rounds/nonexistent_round/tickets/1` -> `PERMISSION_DENIED`.
7. **Cross-Tenant Ticket Theft**: User B attempting `get` or `list` on `/rounds/userA_round/tickets` -> `PERMISSION_DENIED`.
8. **Negative / Over-Price Payment Poisoning**: Creating a ticket with `paidAmount: -500` or `paidAmount: 999999` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating a transaction with `createdAt` set to a backdated client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
10. **Immutable Field Tampering**: Updating a ticket to change `ticketNumber` or `ownerId` -> `PERMISSION_DENIED`.
11. **Terminal State Bypass**: Non-admin attempting to edit a winner after `payoutStatus == 'paid'` or edit a round after `status == 'closed'` -> `PERMISSION_DENIED`.
12. **Privilege Escalation**: Non-admin writing to `/admins/{uid}` -> `PERMISSION_DENIED`.
