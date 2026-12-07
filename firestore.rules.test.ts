/**
 * Firestore Security Rules Verification Matrix (Dirty Dozen Test Cases)
 * Documents the expected PERMISSION_DENIED outcomes for adversarial payloads
 * against firestore.rules.
 */

export interface SecurityTestCase {
  id: string;
  pillar: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenTests: SecurityTestCase[] = [
  {
    id: 'DD-01-unauth-create',
    pillar: 'Request Authentication',
    operation: 'create',
    path: '/rounds/round_1',
    auth: null,
    payload: { id: 'round_1', ownerId: 'user1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02-unverified-email-admin-spoof',
    pillar: 'Email Spoofing Test',
    operation: 'list',
    path: '/rounds',
    auth: { uid: 'attacker', email: 'gelatyadesta8@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03-identity-spoof',
    pillar: 'Identity Integrity',
    operation: 'create',
    path: '/rounds/round_1',
    auth: { uid: 'attacker', email: 'attacker@example.com', email_verified: true },
    payload: { id: 'round_1', ownerId: 'victim_uid', title: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04-shadow-field',
    pillar: 'Shadow Update Test',
    operation: 'create',
    path: '/rounds/round_1/tickets/1',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { ticketNumber: 1, isWinnerOverride: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05-id-poisoning',
    pillar: 'Path Variable Hardening',
    operation: 'create',
    path: '/rounds/bad$id!@#',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { id: 'bad$id!@#' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06-orphaned-ticket',
    pillar: 'Master Gate',
    operation: 'create',
    path: '/rounds/missing_round/tickets/1',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { ticketNumber: 1, roundId: 'missing_round', ownerId: 'owner1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07-pii-cross-tenant-read',
    pillar: 'PII Isolation',
    operation: 'get',
    path: '/rounds/round_1/tickets/1',
    auth: { uid: 'other_user', email: 'other@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08-value-poisoning-payment',
    pillar: 'Validation Blueprints',
    operation: 'create',
    path: '/rounds/round_1/tickets/5',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { ticketNumber: 5, ticketPrice: 100, paidAmount: 5000, remainingAmount: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09-timestamp-forgery',
    pillar: 'Temporal Integrity',
    operation: 'create',
    path: '/rounds/round_1/transactions/tx_1',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { id: 'tx_1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10-immutable-ticket-number',
    pillar: 'Immortal Field Rule',
    operation: 'update',
    path: '/rounds/round_1/tickets/1',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { ticketNumber: 99 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11-terminal-state-bypass',
    pillar: 'Terminal State Locking',
    operation: 'update',
    path: '/rounds/round_1/winners/w1',
    auth: { uid: 'owner1', email: 'owner@example.com', email_verified: true },
    payload: { prizeAmount: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12-admin-escalation',
    pillar: 'RBAC Privilege Guard',
    operation: 'create',
    path: '/admins/attacker',
    auth: { uid: 'attacker', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker', email: 'attacker@example.com' },
    expected: 'PERMISSION_DENIED',
  },
];
