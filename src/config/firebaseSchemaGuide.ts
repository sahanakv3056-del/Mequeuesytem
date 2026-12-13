export interface FirestoreCollectionBlueprint {
  collection: string;
  purpose: string;
  keyFields: string[];
  accessPolicy: string;
}

export const FIREBASE_COLLECTION_BLUEPRINT: FirestoreCollectionBlueprint[] = [
  {
    collection: 'patients',
    purpose: 'Master patient demographic records linked to active and archived registrations',
    keyFields: ['patientId', 'fullName', 'mobileNumber', 'age', 'createdAt'],
    accessPolicy: 'Hospital staff & authenticated admins only (PII protected)',
  },
  {
    collection: 'doctors',
    purpose: 'Outpatient doctors, departments, rooms, token prefixes, and per-doctor avgConsultationMinutes',
    keyFields: ['doctorId', 'name', 'department', 'roomNumber', 'tokenPrefix', 'avgConsultationMinutes', 'active'],
    accessPolicy: 'Public read for active doctors; admin-only writes',
  },
  {
    collection: 'tokens',
    purpose: 'Real-time daily queue entries for both ONLINE and HOSPITAL registrations',
    keyFields: ['tokenNumber', 'tokenSeq', 'doctorId', 'registrationType', 'status', 'patientsAhead', 'estimatedWaitMinutes', 'reminderSmsSent'],
    accessPolicy: 'Atomic Firestore transactions for token sequence & NEXT CALL; PII fields restricted to staff',
  },
  {
    collection: 'notifications',
    purpose: 'Registration confirmation and 5-minute reminder SMS logs with requestId and delivery status',
    keyFields: ['tokenId', 'type', 'provider', 'requestId', 'status', 'message', 'createdAt', 'sentAt'],
    accessPolicy: 'Backend/admin write & read only',
  },
  {
    collection: 'daily_queue',
    purpose: 'Per-day queue counters and closing-time archive summaries',
    keyFields: ['date', 'closedAt', 'totalRegistered', 'completedCount', 'cancelledCount', 'archivedWaitingCount'],
    accessPolicy: 'Admin read/write and scheduled reset job',
  },
  {
    collection: 'admin',
    purpose: 'Authorized hospital staff & administrator role registry (RBAC source of truth)',
    keyFields: ['uid', 'name', 'email', 'role', 'createdAt'],
    accessPolicy: 'Verified admin lookup only; self-elevation blocked in firestore.rules',
  },
  {
    collection: 'device_status',
    purpose: 'ESP32 hardware heartbeats, assigned doctorId, LCD token mirror, and buzzer sequence',
    keyFields: ['deviceId', 'doctorId', 'online', 'lastHeartbeatAt', 'currentToken', 'buzzerSequence'],
    accessPolicy: 'Updated via authenticated backend API (/api/esp32/*); read by admin dashboard',
  },
];

export const FIREBASE_LATER_SETUP_STEPS: string[] = [
  'When ready to migrate from the local preview store to Firebase, enable Firebase provisioning or create a Firestore database and Authentication provider.',
  'Configure the Firebase web app config (apiKey, authDomain, projectId, appId, firestoreDatabaseId) — never hardcode private admin service account keys in frontend code.',
  'Create the 7 Firestore collections mapped above (patients, doctors, tokens, notifications, daily_queue, admin, device_status).',
  'Deploy strict Firestore Security Rules restricting PII reads/writes to verified hospital staff in the admin collection and enforcing atomic runTransaction() for token numbering and NEXT CALL.',
  'Point the backend Express store adapter to Firestore and verify real-time onSnapshot listeners before switching out of preview mode.',
];
