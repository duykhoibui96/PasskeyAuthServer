# 🔑 Passkey Auth Server

A production-ready **WebAuthn/Passkey** authentication server for iOS apps. Built with Node.js, Express, and TypeScript using the [SimpleWebAuthn](https://simplewebauthn.dev) library.

## Features

- ✅ Full WebAuthn registration & authentication ceremonies
- ✅ iOS passkey support (Face ID / Touch ID via `ASAuthorizationController`)
- ✅ JWT-based session tokens
- ✅ SQLite storage (easy to swap for PostgreSQL)
- ✅ Apple App Site Association endpoint for Associated Domains
- ✅ Rate limiting, CORS, input validation (Zod)
- ✅ TypeScript throughout

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

| Variable | Description | Example |
|---|---|---|
| `RP_ID` | Your domain (must match iOS Associated Domain) | `example.com` |
| `RP_NAME` | Shown to users in passkey prompts | `My App` |
| `RP_ORIGIN` | Full origin of your server | `https://example.com` |
| `APPLE_TEAM_ID` | From developer.apple.com | `A1B2C3D4E5` |
| `APPLE_BUNDLE_ID` | Your iOS app bundle ID | `com.example.myapp` |
| `JWT_SECRET` | Random secret ≥ 32 chars | *(generate below)* |

Generate a secure JWT secret:
```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

### 3. Run the server

```bash
# Development (hot reload)
npm run dev

# Production
npm run build && npm start
```

### 4. Run smoke tests

```bash
npm test
```

---

## API Reference

### `POST /auth/register/begin`

Start passkey registration. Call this first, pass the response to `ASAuthorizationController`.

**Request:**
```json
{
  "username": "tony@example.com",
  "displayName": "Tony"
}
```

**Response:** `PublicKeyCredentialCreationOptions` (pass directly to iOS)

---

### `POST /auth/register/complete`

Verify the attestation from the iOS authenticator and save the passkey.

**Request:**
```json
{
  "username": "tony@example.com",
  "credential": { /* PublicKeyCredential JSON from iOS */ }
}
```

**Response:**
```json
{
  "verified": true,
  "token": "<jwt>",
  "user": { "id": "...", "username": "...", "displayName": "..." }
}
```

---

### `POST /auth/login/begin`

Start passkey authentication.

**Request:**
```json
{ "username": "tony@example.com" }
```

**Response:** `PublicKeyCredentialRequestOptions` (pass directly to iOS)

---

### `POST /auth/login/complete`

Verify the assertion from iOS and issue a JWT.

**Request:**
```json
{
  "username": "tony@example.com",
  "credential": { /* PublicKeyCredential JSON from iOS */ }
}
```

**Response:**
```json
{
  "verified": true,
  "token": "<jwt>",
  "user": { "id": "...", "username": "...", "displayName": "..." }
}
```

---

### `GET /auth/me`

Returns the current user's profile and registered passkeys.

**Headers:** `Authorization: Bearer <jwt>`

---

### `GET /.well-known/apple-app-site-association`

Required for iOS Associated Domains. Apple's servers fetch this automatically.

---

## iOS Integration Guide

### 1. Associated Domains Entitlement

In Xcode, go to **Signing & Capabilities** → **+ Capability** → **Associated Domains**.

Add:
```
webcredentials:example.com
```

> ⚠️ For local testing, use `webcredentials:localhost` and run with `ngrok` or the iOS Simulator's `localhost`.

### 2. Swift Client Example

```swift
import AuthenticationServices

class PasskeyManager: NSObject, ASAuthorizationControllerDelegate {
    
    let serverURL = "https://example.com"
    
    // MARK: - Registration
    
    func beginRegistration(username: String, displayName: String) async throws {
        // 1. Get registration options from server
        let url = URL(string: "\(serverURL)/auth/register/begin")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode([
            "username": username,
            "displayName": displayName
        ])
        
        let (data, _) = try await URLSession.shared.data(for: request)
        let options = try JSONDecoder().decode(RegistrationOptions.self, from: data)
        
        // 2. Create passkey with ASAuthorizationController
        let platformProvider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: "example.com"
        )
        let registrationRequest = platformProvider.createCredentialRegistrationRequest(
            challenge: Data(base64URLEncoded: options.challenge)!,
            name: username,
            userID: Data(base64URLEncoded: options.user.id)!
        )
        
        let controller = ASAuthorizationController(authorizationRequests: [registrationRequest])
        controller.delegate = self
        controller.presentationContextProvider = self
        controller.performRequests()
    }
    
    // MARK: - Authentication
    
    func beginAuthentication(username: String) async throws {
        // 1. Get authentication options from server
        let url = URL(string: "\(serverURL)/auth/login/begin")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["username": username])
        
        let (data, _) = try await URLSession.shared.data(for: request)
        let options = try JSONDecoder().decode(AuthenticationOptions.self, from: data)
        
        // 2. Assert with ASAuthorizationController
        let platformProvider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: "example.com"
        )
        let assertionRequest = platformProvider.createCredentialAssertionRequest(
            challenge: Data(base64URLEncoded: options.challenge)!
        )
        assertionRequest.allowedCredentials = options.allowCredentials.map {
            ASAuthorizationPlatformPublicKeyCredentialDescriptor(
                credentialID: Data(base64URLEncoded: $0.id)!
            )
        }
        
        let controller = ASAuthorizationController(authorizationRequests: [assertionRequest])
        controller.delegate = self
        controller.presentationContextProvider = self
        controller.performRequests()
    }
    
    // MARK: - ASAuthorizationControllerDelegate
    
    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        if let credential = authorization.credential as? ASAuthorizationPlatformPublicKeyCredentialRegistration {
            // Send to server: /auth/register/complete
            Task { await completeRegistration(credential: credential) }
        } else if let credential = authorization.credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion {
            // Send to server: /auth/login/complete
            Task { await completeAuthentication(credential: credential) }
        }
    }
    
    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithError error: Error
    ) {
        print("Passkey error: \(error.localizedDescription)")
    }
    
    // MARK: - Complete Registration
    
    private func completeRegistration(
        credential: ASAuthorizationPlatformPublicKeyCredentialRegistration
    ) async {
        let body: [String: Any] = [
            "username": "tony@example.com", // store this from your UI
            "credential": [
                "id": credential.credentialID.base64URLEncodedString(),
                "rawId": credential.credentialID.base64URLEncodedString(),
                "type": "public-key",
                "response": [
                    "clientDataJSON": credential.rawClientDataJSON.base64URLEncodedString(),
                    "attestationObject": credential.rawAttestationObject!.base64URLEncodedString()
                ]
            ]
        ]
        
        var request = URLRequest(url: URL(string: "\(serverURL)/auth/register/complete")!)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        
        if let (data, _) = try? await URLSession.shared.data(for: request),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let token = json["token"] as? String {
            // Store the JWT securely in Keychain
            print("✅ Registered! Token: \(token)")
        }
    }
    
    // MARK: - Complete Authentication
    
    private func completeAuthentication(
        credential: ASAuthorizationPlatformPublicKeyCredentialAssertion
    ) async {
        let body: [String: Any] = [
            "username": "tony@example.com", // store this from your UI
            "credential": [
                "id": credential.credentialID.base64URLEncodedString(),
                "rawId": credential.credentialID.base64URLEncodedString(),
                "type": "public-key",
                "response": [
                    "clientDataJSON": credential.rawClientDataJSON.base64URLEncodedString(),
                    "authenticatorData": credential.rawAuthenticatorData.base64URLEncodedString(),
                    "signature": credential.signature.base64URLEncodedString(),
                    "userHandle": credential.userID.base64URLEncodedString()
                ]
            ]
        ]
        
        var request = URLRequest(url: URL(string: "\(serverURL)/auth/login/complete")!)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        
        if let (data, _) = try? await URLSession.shared.data(for: request),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let token = json["token"] as? String {
            // Store the JWT securely in Keychain
            print("✅ Authenticated! Token: \(token)")
        }
    }
}

// MARK: - Data extension for Base64URL
extension Data {
    func base64URLEncodedString() -> String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
    
    init?(base64URLEncoded string: String) {
        var base64 = string
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let padding = 4 - base64.count % 4
        if padding < 4 {
            base64 += String(repeating: "=", count: padding)
        }
        self.init(base64Encoded: base64)
    }
}
```

### 3. Store JWT in Keychain

Never store JWTs in `UserDefaults`. Use the Keychain:

```swift
import Security

func saveTokenToKeychain(_ token: String, forKey key: String) {
    let data = token.data(using: .utf8)!
    let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrAccount: key,
        kSecValueData: data,
        kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    ]
    SecItemDelete(query as CFDictionary)
    SecItemAdd(query as CFDictionary, nil)
}
```

---

## Production Deployment

1. **HTTPS is mandatory** — deploy behind nginx/Caddy or use Railway/Render/Fly.io
2. **Scale out** — replace `challengeStore.ts` in-memory store with Redis for multi-instance
3. **Database** — swap SQLite for PostgreSQL by replacing `better-sqlite3` with `pg`
4. **Secrets** — use a secrets manager (AWS Secrets Manager, Doppler, etc.) for `JWT_SECRET`
5. **Logging** — add structured logging with `pino` or `winston`

---

## Project Structure

```
PasskeyAuthServer/
├── src/
│   ├── index.ts            # Express app entry point
│   ├── config.ts           # Env var loading & validation
│   ├── db.ts               # SQLite database layer
│   ├── challengeStore.ts   # In-memory challenge TTL store
│   ├── types.ts            # TypeScript interfaces
│   ├── middleware/
│   │   └── auth.ts         # JWT verification middleware
│   ├── routes/
│   │   ├── auth.ts         # WebAuthn ceremony endpoints
│   │   └── apple.ts        # Apple App Site Association
│   └── test/
│       └── smoke.ts        # Smoke tests
├── data/                   # SQLite DB (auto-created)
├── .env.example
├── package.json
└── tsconfig.json
```
