import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type Auth,
  type ConfirmationResult,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    firebaseConfig?.apiKey
);

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let firebaseDb: Firestore | null = null;

if (isFirebaseConfigured) {
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  firebaseAuth = getAuth(firebaseApp);
  firebaseDb = firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
    : getFirestore(firebaseApp);
}

export function isFirebaseReady(): boolean {
  return Boolean(firebaseApp && firebaseAuth && firebaseDb);
}

export function getFirebaseProjectId(): string | null {
  return isFirebaseConfigured ? firebaseConfig.projectId : null;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const currentUser = firebaseAuth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  if (!firebaseDb) return { ok: false, error: 'Firebase not configured.' };
  try {
    await getDocFromServer(doc(firebaseDb, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { ok: false, error: 'Firestore client offline — verify firebase-applet-config.json.' };
    }
    // Permission/missing doc means network reached Firestore cleanly
    return { ok: true };
  }
}

// Run startup connection check gracefully
if (typeof window !== 'undefined' && firebaseDb) {
  void testFirestoreConnection();
}

export function enableFirebaseTestModeAuth(enabled: boolean): void {
  if (!firebaseAuth) return;
  try {
    firebaseAuth.settings.appVerificationDisabledForTesting = enabled;
  } catch {
    // Non-fatal in environments where settings cannot be mutated post-init
  }
}

export async function signInWithFirebaseGooglePopup(): Promise<{ idToken: string; uid: string; email: string | null; displayName: string | null }> {
  if (!firebaseAuth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred: UserCredential = await signInWithPopup(firebaseAuth, provider);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    uid: cred.user.uid,
    email: cred.user.email,
    displayName: cred.user.displayName,
  };
}

export async function startFirebaseTestPhoneVerification(
  phoneE164: string,
  recaptchaContainerId: string
): Promise<ConfirmationResult> {
  if (!firebaseAuth) {
    throw new Error('Firebase Auth is not initialized.');
  }
  enableFirebaseTestModeAuth(true);
  const verifier = new RecaptchaVerifier(firebaseAuth, recaptchaContainerId, {
    size: 'invisible',
  });
  return signInWithPhoneNumber(firebaseAuth, phoneE164, verifier);
}

export async function recordSandboxFirebaseSession(role: string, mobile = ''): Promise<void> {
  if (!firebaseAuth?.currentUser || !firebaseDb) return;
  const uid = firebaseAuth.currentUser.uid;
  const docPath = `sandbox_sessions/${uid}`;
  try {
    await setDoc(doc(firebaseDb, 'sandbox_sessions', uid), {
      uid,
      role,
      mobile: mobile.slice(0, 20),
      mode: 'test',
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function signOutFirebaseTestSession(): Promise<void> {
  if (!firebaseAuth) return;
  try {
    await signOut(firebaseAuth);
  } catch {
    // ignore signout error
  }
}
