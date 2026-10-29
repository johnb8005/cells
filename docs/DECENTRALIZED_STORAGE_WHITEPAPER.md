# EuroSheets Decentralized Storage Architecture

## Whitepaper v0.1

---

## Abstract

This document outlines a decentralized, end-to-end encrypted (E2EE) storage architecture for EuroSheets. The system stores encrypted blobs on S3-compatible storage while users maintain their own file index locally. This approach eliminates the need for a central database, provides true data ownership, and enables multi-device sync without trusting the server.

---

## 1. Design Principles

### 1.1 Zero-Knowledge Server

The storage backend (S3) never sees unencrypted data. It stores opaque blobs identified by content hashes. The server cannot:

- Read file contents
- Know file names or metadata
- Determine which users own which files
- Correlate files across users

### 1.2 User-Owned Index

Each user maintains their own encrypted index file containing:

- File metadata (names, dates, permissions)
- Blob locations (S3 keys/URLs)
- Encryption keys for each file
- Share permissions

### 1.3 Content-Addressable Storage

Files are stored by their content hash (SHA-256), enabling:

- Deduplication across the system
- Integrity verification
- Immutable snapshots
- Easy caching

---

## 2. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        USER DEVICE                               │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐   │
│  │  EuroSheets  │───▶│  CryptoLayer │───▶│  Local Index     │   │
│  │  Application │    │  (AES-256)   │    │  (Encrypted)     │   │
│  └──────────────┘    └──────────────┘    └──────────────────┘   │
│                              │                    │              │
│                              │                    │              │
│                              ▼                    ▼              │
│                      ┌──────────────┐    ┌──────────────────┐   │
│                      │  Encrypted   │    │  LMDB/RocksDB    │   │
│                      │  Blob        │    │  Cache (Phase 2) │   │
│                      └──────────────┘    └──────────────────┘   │
│                              │                                   │
└──────────────────────────────┼───────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                     S3-COMPATIBLE STORAGE                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  bucket/                                                         │
│  ├── blobs/                                                      │
│  │   ├── sha256_abc123...  (encrypted spreadsheet data)         │
│  │   ├── sha256_def456...  (encrypted spreadsheet data)         │
│  │   └── sha256_789ghi...  (encrypted spreadsheet data)         │
│  │                                                               │
│  └── indexes/                                                    │
│      ├── user_pubkey_hash_1.idx  (encrypted user index)         │
│      ├── user_pubkey_hash_2.idx  (encrypted user index)         │
│      └── user_pubkey_hash_3.idx  (encrypted user index)         │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. Data Structures

### 3.1 User Index (Encrypted)

The user index is the master record of all files a user owns or has access to. It's encrypted with the user's master key.

```typescript
interface UserIndex {
  version: number;
  createdAt: string;
  updatedAt: string;

  // User's identity (public info)
  publicKey: string; // RSA-4096 public key (PEM)

  // Files owned by this user
  files: FileEntry[];

  // Files shared with this user (by others)
  sharedWithMe: SharedFileEntry[];

  // Sync metadata
  lastSyncHash: string;
  deviceId: string;
}

interface FileEntry {
  id: string; // UUID
  name: string; // "Budget 2024.euros"
  createdAt: string;
  updatedAt: string;

  // Storage location
  blobHash: string; // SHA-256 of encrypted blob
  blobUrl: string; // S3 URL or path
  blobSize: number; // Bytes

  // Encryption
  fileKey: string; // AES-256 key (base64)
  fileIv: string; // Initialization vector

  // Sharing
  isPublic: boolean;
  shareToken: string | null; // For public link access
  sharedWith: SharedUser[]; // Users with access

  // Version history
  versions: FileVersion[];
}

interface SharedUser {
  publicKeyHash: string; // SHA-256 of their public key
  wrappedKey: string; // FileKey encrypted with their public key
  permission: "read" | "write";
  sharedAt: string;
}

interface FileVersion {
  blobHash: string;
  createdAt: string;
  size: number;
}

interface SharedFileEntry {
  // Reference to the owner's file
  ownerPublicKeyHash: string;
  fileId: string;

  // Our copy of the wrapped key
  wrappedKey: string;

  // Cached metadata (may be stale)
  cachedName: string;
  cachedBlobHash: string;
  cachedBlobUrl: string;
}
```

### 3.2 Encrypted Blob Format

Each file stored in S3 follows this format:

```typescript
interface EncryptedBlob {
  // Header (unencrypted, for verification)
  header: {
    version: 1;
    algorithm: "AES-256-GCM";
    contentHash: string; // SHA-256 of plaintext (for integrity)
    encryptedSize: number;
  };

  // Encrypted payload
  iv: Uint8Array; // 12 bytes for GCM
  ciphertext: Uint8Array; // Encrypted spreadsheet data
  authTag: Uint8Array; // 16 bytes GCM auth tag
}
```

### 3.3 Public Share Token

For public links, we use a self-contained token:

```typescript
interface ShareToken {
  fileId: string;
  blobUrl: string;
  fileKey: string; // The actual decryption key!
  expiresAt: string | null;
}

// Encoded as base64url for URL-safe sharing
// Example: https://eurosheets.app/s/eyJmaWxlSWQiOiIxMjM...
```

---

## 4. Cryptographic Operations

### 4.1 Authentication vs Encryption

**Important distinction:**

| Layer          | Technology             | Purpose                      |
| -------------- | ---------------------- | ---------------------------- |
| Authentication | WebAuthn (Passkeys)    | Prove identity to unlock app |
| Encryption     | AES-256 + Recovery Key | Encrypt/decrypt files        |

WebAuthn passkeys are **not extractable** - they can only sign authentication challenges.
We cannot use them directly for file encryption.

**Solution: WebAuthn PRF Extension**

The PRF (Pseudo-Random Function) extension allows passkeys to derive encryption keys - bridging authentication and encryption:

```
┌─────────────────────────────────────────────────────────────────┐
│                    WEBAUTHN + PRF                                │
│                                                                  │
│   Passkey Authentication                                         │
│   ├── Signs challenge (proves identity)                         │
│   └── PRF extension derives 32-byte key (for encryption)        │
│                                                                  │
│   PRF Output ──▶ HKDF ──▶ Master Encryption Key                 │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    RECOVERY LAYER                                │
│                                                                  │
│   Recovery Key (256-bit) ──▶ Backup for device loss             │
│   Stored: encrypted in S3 with PRF-derived key                  │
│   Shown: once at signup, user saves offline                     │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

**PRF Support Status:**

- Chrome 116+ (August 2023)
- Safari 18+ (2024)
- Security keys: varies by model
- Platform authenticators: most modern ones

**Fallback for unsupported browsers:**

- Enter recovery key once per session (like a password)
- Or use platform keychain APIs (less portable)

### 4.2 Key Hierarchy

```
Recovery Key (256-bit random, shown once at signup)
        │
        │  Stored encrypted, unlocked by WebAuthn session
        ▼
┌───────────────────┐
│  HKDF-SHA256      │  (derive multiple keys)
└───────────────────┘
        │
        ├────────────────────┬────────────────────┐
        ▼                    ▼                    ▼
   Index Key (IK)      Sharing Key (SK)     Device Key (DK)
        │                    │                    │
        ▼                    ▼                    ▼
  Encrypts Index      For multi-user        Encrypts local
                      key exchange          cache/secrets
```

### 4.3 Multi-User Sharing (Simplified)

Instead of complex RSA key management, we use **share links with embedded keys**:

**Option A: Link-Based Sharing (Simple)**

```
Share URL: https://eurosheets.app/s/{fileId}#k={base64_FileKey}

- FileKey is in URL fragment (never sent to server)
- Anyone with link can decrypt
- Revoke by re-encrypting file with new key
```

**Option B: User-to-User Sharing (With Account)**

```
1. Recipient has account with their own Recovery Key
2. Sharer encrypts FileKey with a shared secret:
   - Derived from: ECDH(Sharer_PublicKey, Recipient_PublicKey)
   - Using X25519 key agreement (simpler than RSA)
3. Wrapped key stored in sharer's index
4. Recipient can unwrap with their private key

Key Exchange:
┌──────────────┐                      ┌──────────────┐
│   Sharer     │                      │  Recipient   │
├──────────────┤                      ├──────────────┤
│ X25519 Priv  │                      │ X25519 Priv  │
│ X25519 Pub ──┼──────────────────────┼─▶ Derives    │
│              │                      │   SharedKey  │
│ Derives ◀────┼──────────────────────┼── X25519 Pub │
│ SharedKey    │                      │              │
└──────────────┘                      └──────────────┘

SharedKey = X25519(MyPrivate, TheirPublic)
         = X25519(TheirPrivate, MyPublic)  // Same result!

FileKey wrapped with SharedKey using AES-256-GCM
```

### 4.4 WebAuthn PRF Implementation

```typescript
// Salt for PRF - must be consistent for same user
const PRF_SALT = new TextEncoder().encode("eurosheets-v1");

// Registration: Create passkey with PRF, generate recovery key
async function register(username: string): Promise<{ recoveryKey: string }> {
  // 1. Generate recovery key (show to user ONCE, they must save it)
  const recoveryKey = crypto.getRandomValues(new Uint8Array(32));

  // 2. Create WebAuthn credential WITH PRF extension
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "EuroSheets", id: "eurosheets.app" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: username,
        displayName: username,
      },
      pubKeyCredParams: [{ alg: -7, type: "public-key" }],
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
      extensions: {
        prf: {}, // Enable PRF for this credential
      },
    },
  })) as PublicKeyCredential;

  // 3. Check if PRF is supported
  const prfSupported = credential.getClientExtensionResults().prf?.enabled;
  if (!prfSupported) {
    throw new Error(
      "Your authenticator doesn't support encryption. Please use a newer device.",
    );
  }

  // 4. Get PRF-derived key by doing an immediate assertion
  const prfKey = await getPrfDerivedKey(credential.rawId);

  // 5. Derive master key from recovery key (this is the actual encryption key)
  const masterKey = await deriveMasterKey(recoveryKey);

  // 6. Generate X25519 keypair for sharing
  const sharingKeyPair = await generateX25519KeyPair();

  // 7. Encrypt recovery key + sharing private key WITH PRF-derived key
  //    This is the magic: PRF key protects our secrets at rest
  const encryptedSecrets = await encryptWithKey(prfKey, {
    recoveryKey: base64Encode(recoveryKey),
    sharingPrivateKey: base64Encode(sharingKeyPair.privateKey),
  });

  // 8. Store encrypted secrets locally (IndexedDB)
  await db.put("secrets", {
    credentialId: base64Encode(credential.rawId),
    encryptedSecrets,
  });

  // 9. Encrypt and upload index to S3
  const index = createEmptyIndex(username, sharingKeyPair.publicKey);
  await uploadEncryptedIndex(index, masterKey);

  // 10. Upload public sharing key (for others to find us)
  await uploadPublicKey(username, sharingKeyPair.publicKey);

  return {
    recoveryKey: formatAsWords(recoveryKey),
    // Display: "apple banana cherry delta echo foxtrot golf hotel"
    // (BIP-39 style mnemonic, easier to write down)
  };
}

// Get encryption key from passkey via PRF
async function getPrfDerivedKey(credentialId: ArrayBuffer): Promise<CryptoKey> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: "eurosheets.app",
      allowCredentials: [
        {
          id: credentialId,
          type: "public-key",
        },
      ],
      userVerification: "required",
      extensions: {
        prf: {
          eval: {
            first: PRF_SALT, // Deterministic: same salt = same key
          },
        },
      },
    },
  })) as PublicKeyCredential;

  const prfResult = assertion.getClientExtensionResults().prf;
  if (!prfResult?.results?.first) {
    throw new Error("PRF evaluation failed");
  }

  // Convert PRF output to AES key
  return crypto.subtle.importKey(
    "raw",
    prfResult.results.first,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Login: Authenticate with passkey, PRF derives the key
async function login(): Promise<void> {
  // 1. Get stored credential ID
  const stored = await db.get("secrets");
  if (!stored) {
    throw new Error("No account on this device. Use recovery key.");
  }

  // 2. WebAuthn + PRF in one step
  const prfKey = await getPrfDerivedKey(base64Decode(stored.credentialId));

  // 3. Decrypt secrets with PRF-derived key
  const secrets = await decryptWithKey(prfKey, stored.encryptedSecrets);

  // 4. Derive master key from recovery key
  const masterKey = await deriveMasterKey(base64Decode(secrets.recoveryKey));

  // 5. Session ready - can now encrypt/decrypt files
  sessionStore.setKeys({
    masterKey,
    sharingPrivateKey: base64Decode(secrets.sharingPrivateKey),
  });
}

// Recovery: New device, enter recovery key
async function recover(mnemonicWords: string): Promise<void> {
  // 1. Parse recovery key from mnemonic
  const recoveryKey = parseMnemonic(mnemonicWords);

  // 2. Derive master key
  const masterKey = await deriveMasterKey(recoveryKey);

  // 3. Fetch and decrypt index from S3 to verify key is correct
  const index = await fetchAndDecryptIndex(masterKey);

  // 4. Create NEW passkey on this device (with PRF)
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "EuroSheets", id: "eurosheets.app" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: index.username,
        displayName: index.username,
      },
      pubKeyCredParams: [{ alg: -7, type: "public-key" }],
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
      extensions: { prf: {} },
    },
  })) as PublicKeyCredential;

  // 5. Get new PRF key from new credential
  const prfKey = await getPrfDerivedKey(credential.rawId);

  // 6. Re-encrypt secrets with new PRF key
  const encryptedSecrets = await encryptWithKey(prfKey, {
    recoveryKey: base64Encode(recoveryKey),
    sharingPrivateKey: index.sharingPrivateKey, // Retrieved from index
  });

  // 7. Store on this device
  await db.put("secrets", {
    credentialId: base64Encode(credential.rawId),
    encryptedSecrets,
  });

  // 8. Ready to use
  sessionStore.setKeys({
    masterKey,
    sharingPrivateKey: index.sharingPrivateKey,
  });
}
```

**Key insight:** The PRF-derived key protects secrets **at rest** on the device. The recovery key derives the actual **master encryption key** for files. Two layers:

```
┌─────────────────────────────────────────────────────┐
│  Device Storage (IndexedDB)                         │
│  ┌───────────────────────────────────────────────┐  │
│  │  Encrypted with PRF key (from passkey):       │  │
│  │  ├── Recovery Key                             │  │
│  │  └── X25519 Private Key                       │  │
│  └───────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────┘
            │
            │ PRF key unlocks
            ▼
┌─────────────────────────────────────────────────────┐
│  Recovery Key                                        │
│  └── Derives Master Key (HKDF)                      │
│      └── Encrypts/Decrypts files in S3              │
└─────────────────────────────────────────────────────┘
```

### 4.2 File Encryption Flow

```
1. Generate random FileKey (32 bytes)
2. Generate random IV (12 bytes)
3. Encrypt spreadsheet data with AES-256-GCM(FileKey, IV)
4. Compute SHA-256 of ciphertext → BlobHash
5. Upload to S3 at path: blobs/{BlobHash}
6. Store FileKey + IV + BlobHash in user's index
7. Re-encrypt and upload user index
```

### 4.3 File Sharing Flow

```
Sharing with another user:

1. Retrieve recipient's public key (from their published index)
2. Encrypt FileKey with RSA-OAEP(RecipientPublicKey)
3. Add to file's sharedWith[] array:
   {
     publicKeyHash: SHA256(RecipientPublicKey),
     wrappedKey: RSA_Encrypted_FileKey,
     permission: 'read'
   }
4. Update and upload our index
5. Notify recipient (optional - they can poll)

Recipient accessing shared file:

1. Find entry in sharedWithMe[]
2. Decrypt wrappedKey with their RSA private key
3. Fetch blob from blobUrl
4. Decrypt blob with recovered FileKey
```

---

## 5. Sync Protocol

### 5.1 Multi-Device Sync

Each device maintains a local copy of the user index. Sync follows optimistic concurrency:

```
Device A                          S3                          Device B
   │                               │                               │
   │  1. Fetch index              │                               │
   │─────────────────────────────▶│                               │
   │                               │                               │
   │  2. Compare lastSyncHash     │                               │
   │     with local               │                               │
   │                               │                               │
   │  3. If different, merge:     │                               │
   │     - Union of files         │                               │
   │     - Latest updatedAt wins  │                               │
   │     - Conflicts → keep both  │                               │
   │                               │                               │
   │  4. Upload merged index      │                               │
   │─────────────────────────────▶│                               │
   │                               │                               │
   │                               │  5. Device B fetches         │
   │                               │◀─────────────────────────────│
   │                               │                               │
```

### 5.2 Conflict Resolution

```typescript
function mergeIndexes(local: UserIndex, remote: UserIndex): UserIndex {
  const merged: UserIndex = {
    ...local,
    updatedAt: new Date().toISOString(),
    files: [],
  };

  // Create map of all files by ID
  const fileMap = new Map<string, FileEntry>();

  // Add local files
  for (const file of local.files) {
    fileMap.set(file.id, file);
  }

  // Merge remote files
  for (const file of remote.files) {
    const existing = fileMap.get(file.id);
    if (!existing) {
      // New file from remote
      fileMap.set(file.id, file);
    } else if (file.updatedAt > existing.updatedAt) {
      // Remote is newer
      fileMap.set(file.id, file);
    }
    // else: local is newer, keep it
  }

  merged.files = Array.from(fileMap.values());
  return merged;
}
```

---

## 6. Phase 2: Local Cache with LMDB/RocksDB

### 6.1 Motivation

For power users with many files, fetching the full index from S3 on every operation is slow. We introduce a local embedded database for:

- Fast file lookups
- Offline access
- Incremental sync
- Version history browsing

### 6.2 Cache Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      LOCAL CACHE LAYER                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                    LMDB / RocksDB                         │   │
│  ├──────────────────────────────────────────────────────────┤   │
│  │                                                           │   │
│  │  Keyspaces:                                               │   │
│  │                                                           │   │
│  │  files/                                                   │   │
│  │  ├── {fileId} → FileEntry (encrypted)                    │   │
│  │  └── ...                                                  │   │
│  │                                                           │   │
│  │  blobs/                                                   │   │
│  │  ├── {blobHash} → EncryptedBlob (cached)                 │   │
│  │  └── ...                                                  │   │
│  │                                                           │   │
│  │  meta/                                                    │   │
│  │  ├── lastSync → timestamp                                │   │
│  │  ├── indexHash → SHA-256                                 │   │
│  │  └── deviceId → UUID                                     │   │
│  │                                                           │   │
│  │  shares/                                                  │   │
│  │  ├── {publicKeyHash}:{fileId} → SharedFileEntry          │   │
│  │  └── ...                                                  │   │
│  │                                                           │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### 6.3 Sync Strategy (Blockchain-Inspired)

Like blockchain nodes, we use a "catch-up" sync model:

```typescript
interface SyncState {
  localHead: string; // Hash of our latest index
  remoteHead: string; // Hash of S3 index
  pendingOps: Operation[]; // Local changes not yet pushed
}

interface Operation {
  type: "create" | "update" | "delete" | "share";
  fileId: string;
  timestamp: string;
  data: any;
}

async function sync(state: SyncState): Promise<void> {
  // 1. Fetch remote head
  const remoteIndex = await fetchIndex();
  const remoteHead = sha256(remoteIndex);

  // 2. If we're behind, pull changes
  if (state.localHead !== remoteHead && state.pendingOps.length === 0) {
    await applyRemoteChanges(remoteIndex);
    state.localHead = remoteHead;
    return;
  }

  // 3. If we have pending ops, push them
  if (state.pendingOps.length > 0) {
    // Optimistic: apply our changes to remote
    const merged = applyOperations(remoteIndex, state.pendingOps);
    await uploadIndex(merged);
    state.pendingOps = [];
    state.localHead = sha256(merged);
  }
}
```

### 6.4 LMDB vs RocksDB Trade-offs

| Feature           | LMDB                      | RocksDB              |
| ----------------- | ------------------------- | -------------------- |
| Read performance  | Excellent (memory-mapped) | Very good            |
| Write performance | Good                      | Excellent (LSM tree) |
| Concurrency       | MVCC, single writer       | Multi-threaded       |
| Memory usage      | Maps entire DB            | Configurable         |
| Browser support   | Via WebAssembly           | Via WebAssembly      |
| Compaction        | Not needed                | Automatic            |
| Max DB size       | Limited by address space  | Unlimited            |

**Recommendation**: Start with LMDB for simplicity. Move to RocksDB if write throughput becomes a bottleneck.

---

## 7. Implementation Phases

### Phase 1: MVP (Current)

- [x] Mock cloud storage with localStorage
- [x] Basic file list UI
- [x] Share toggle (public links)
- [ ] Real S3 upload/download
- [ ] Client-side encryption (AES-256-GCM)
- [ ] User index management
- [ ] WebAuthn authentication

### Phase 2: Multi-Device Sync

- [ ] Index sync protocol
- [ ] Conflict resolution
- [ ] LMDB local cache
- [ ] Offline support
- [ ] Background sync

### Phase 3: Collaboration

- [ ] RSA key generation
- [ ] Key wrapping for sharing
- [ ] Real-time collaboration (WebRTC + CRDTs)
- [ ] Permission management

### Phase 4: Decentralization (Optional)

- [ ] IPFS integration (alternative to S3)
- [ ] Blockchain access control
- [ ] Smart contract for payments
- [ ] Distributed index (DHT)

---

## 8. Security Considerations

### 8.1 Threat Model

| Threat            | Mitigation                                    |
| ----------------- | --------------------------------------------- |
| S3 breach         | All data encrypted; keys not stored on server |
| Man-in-the-middle | TLS + content hash verification               |
| Key theft         | Keys derived from password; WebAuthn for auth |
| Replay attacks    | Timestamps + nonces in operations             |
| Index tampering   | Signed index with user's private key          |

### 8.2 Key Storage

```typescript
// Browser: Use Web Crypto API + IndexedDB
const masterKey = await crypto.subtle.deriveKey(
  {
    name: "PBKDF2",
    salt: userSalt,
    iterations: 100000,
    hash: "SHA-256",
  },
  passwordKey,
  { name: "AES-GCM", length: 256 },
  false, // not extractable
  ["encrypt", "decrypt"],
);

// Store only encrypted private key in IndexedDB
// Master key lives only in memory during session
```

### 8.3 Share Link Security

Public share links contain the decryption key in the URL fragment:

```
https://eurosheets.app/s/abc123#key=base64urlEncodedKey
```

The fragment (`#key=...`) is never sent to the server, only processed client-side.

---

## 9. API Design

### 9.1 Storage Interface

```typescript
interface StorageProvider {
  // Blob operations
  uploadBlob(hash: string, data: Uint8Array): Promise<string>;  // Returns URL
  downloadBlob(url: string): Promise<Uint8Array>;
  deleteBlob(url: string): Promise<void>;

  // Index operations
  uploadIndex(publicKeyHash: string, data: Uint8Array): Promise<void>;
  downloadIndex(publicKeyHash: string): Promise<Uint8Array | null>;

  // Discovery (optional)
  getPublicKey(publicKeyHash: string): Promise<string | null>;
  publishPublicKey(publicKeyHash: string, publicKey: string): Promise<void>;
}

// Implementations
class InfomaniakS3Provider implements StorageProvider { ... }
class AWSS3Provider implements StorageProvider { ... }
class IPFSProvider implements StorageProvider { ... }
```

### 9.2 Crypto Interface

```typescript
interface CryptoService {
  // Key management
  generateMasterKey(password: string, salt: Uint8Array): Promise<CryptoKey>;
  generateKeyPair(): Promise<CryptoKeyPair>;

  // Encryption
  encryptBlob(data: Uint8Array, key: CryptoKey): Promise<EncryptedBlob>;
  decryptBlob(blob: EncryptedBlob, key: CryptoKey): Promise<Uint8Array>;

  // Key wrapping
  wrapKey(key: CryptoKey, publicKey: CryptoKey): Promise<Uint8Array>;
  unwrapKey(wrapped: Uint8Array, privateKey: CryptoKey): Promise<CryptoKey>;

  // Signatures
  sign(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array>;
  verify(
    data: Uint8Array,
    signature: Uint8Array,
    publicKey: CryptoKey,
  ): Promise<boolean>;
}
```

---

## 10. Cost Analysis

### 10.1 S3 Storage Costs (Infomaniak)

| Usage               | Size   | Monthly Cost |
| ------------------- | ------ | ------------ |
| 100 files × 100KB   | 10 MB  | ~€0.01       |
| 1,000 files × 1MB   | 1 GB   | ~€0.02       |
| 10,000 files × 10MB | 100 GB | ~€2.00       |

### 10.2 Bandwidth Costs

- Upload: Free (most providers)
- Download: ~€0.01/GB
- Typical user (10 syncs/day × 1MB): ~€0.003/month

### 10.3 Total Cost Per User

| Tier | Storage | Bandwidth | Total     |
| ---- | ------- | --------- | --------- |
| Free | 100 MB  | 1 GB/mo   | ~€0.02/mo |
| Pro  | 10 GB   | 50 GB/mo  | ~€0.70/mo |
| Team | 100 GB  | 500 GB/mo | ~€7.00/mo |

---

## 11. Conclusion

This architecture provides:

1. **True data ownership**: Users hold their encryption keys
2. **Zero-knowledge server**: S3 sees only encrypted blobs
3. **Multi-device sync**: Via user-controlled index
4. **Collaboration**: Through RSA key wrapping
5. **Provider agnostic**: Any S3-compatible storage works
6. **Offline capable**: With LMDB local cache
7. **Cost effective**: Minimal server infrastructure

The design is inspired by:

- **Signal Protocol**: For E2EE key management
- **Bitcoin/Ethereum**: For content-addressable storage and sync
- **Git**: For content hashing and version history
- **Keybase**: For public key discovery

---

## Appendix A: Example Workflows

### A.1 First-Time Setup

```
1. User enters email + password
2. Generate salt, derive MasterKey via PBKDF2
3. Generate RSA-4096 keypair
4. Encrypt private key with MasterKey
5. Create empty UserIndex
6. Encrypt UserIndex with IndexEncryptionKey
7. Upload encrypted index to S3
8. Upload public key to S3 (for discovery)
9. Store salt + encrypted private key locally
```

### A.2 Opening a File

```
1. Load UserIndex from local cache (or fetch from S3)
2. Decrypt index with MasterKey
3. Find file entry by ID
4. Fetch encrypted blob from S3
5. Decrypt blob with FileKey from index
6. Parse spreadsheet data
7. Display in UI
```

### A.3 Saving a File

```
1. Serialize spreadsheet to binary
2. Generate new FileKey (or reuse existing)
3. Encrypt with AES-256-GCM
4. Compute SHA-256 hash
5. Upload blob to S3 at blobs/{hash}
6. Update FileEntry with new blobHash, blobUrl
7. Re-encrypt and upload UserIndex
8. Update local cache
```

### A.4 Sharing a File

```
1. Recipient shares their public key hash
2. Fetch recipient's public key from S3
3. Encrypt FileKey with recipient's public key (RSA-OAEP)
4. Add SharedUser entry to file
5. Upload updated index
6. Send recipient the file ID + our public key hash
```

---

## Appendix B: Migration Path

### From localStorage Mock to Real S3

```typescript
// Current (mock)
localStorage.setItem("eurosheets-cloud-files", JSON.stringify(files));

// Future (real)
const encrypted = await crypto.encryptIndex(index, masterKey);
await s3.uploadIndex(publicKeyHash, encrypted);
```

The migration is transparent to the UI layer - only the storage implementation changes.

---

_Document Version: 0.1_
_Last Updated: 2024-02-12_
_Authors: EuroSheets Team_
