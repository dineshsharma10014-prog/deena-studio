# Deena Studio — AI Video Creator

Razorpay is intentionally excluded at this stage.

## Repository foundation added
- Node 20+ Express backend with health endpoint and security middleware.
- Firebase ID-token verification and per-user Firestore project storage.
- OpenAI script-generation endpoint.
- Google Cloud Text-to-Speech MP3 synthesis endpoint.
- Firestore and Storage security rules.
- Environment-variable template; no secrets committed.

## Run backend locally
1. Copy `.env.example` to `.env` and configure secrets locally.
2. Run `npm install`.
3. Run `npm start`.
4. Check `/health`.

## Provider setup still required
- Firebase Web App, Authentication, Firestore and Storage.
- Firebase Admin service-account JSON in secure hosting secret `FIREBASE_SERVICE_ACCOUNT_JSON`.
- `OPENAI_API_KEY`.
- Google Cloud Text-to-Speech credentials.
- Exact frontend origin in `APP_ORIGIN`.

## Honest feature status
This commit establishes backend foundations, not a fully deployed production app. Text-to-video and image-to-video need a selected provider's official API schema, account access, credentials and callback configuration. 2D/3D scene authoring can be implemented in the frontend, while rendered output also needs a compatible rendering service. Subscription and credit enforcement, admin UI, frontend integration, provider-specific video adapter, security review and end-to-end deployment/testing remain to be completed.

Never commit `.env`, API keys, Firebase service-account JSON, admin tokens, or customer data.
