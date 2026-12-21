# Deena Studio — Current Build & Launch Readiness

## Repository snapshot
- Repository: `dineshsharma10014-prog/deena-studio`
- Default branch: `main`
- Frontend files are present under `public/`.
- Express backend is present at `backend/server.js` and serves the frontend static files as well as API routes.
- Netlify proxy function and Render Blueprint configuration are present.
- Firebase client configuration, Firestore rules, and Storage rules are present.
- Royal Purple Premium is the selected visual theme.

## Implemented in source (not the same as production-verified)
- Email/password and Google authentication flows, password reset, profile setup.
- Script generation and prompt enhancement endpoints using OpenAI.
- AI poster generation endpoint; permanent storage requires Firebase Storage.
- Google Cloud Text-to-Speech voice listing and synthesis endpoints.
- Wan 2.2 text-to-video job workflow, scene planning, FFmpeg concatenation and Firebase Storage upload.
- Firestore-backed projects, video/design wallets, usage records, admin wallet/subscription controls and Razorpay order/verification code.
- Shopkeeper poster and template editor UI.

## External setup still required
1. OpenAI API key and enabled API billing/model access.
2. WaveSpeed API key and sufficient provider credits.
3. Firebase project services: Authentication (Email/Password and Google), Firestore, Storage, published rules, correct web config and authorized domains.
4. Firebase Admin service-account JSON and exact Storage bucket in Render secrets.
5. Google Cloud Text-to-Speech credentials and API enabled.
6. Render backend deployment and its environment variables, including the exact Netlify origin in `APP_ORIGIN`.
7. Netlify frontend deployment with `RENDER_API_URL` set to the deployed Render service URL.
8. Razorpay merchant credentials, configured plans and webhook secret. Payments must be verified in Test Mode before enabling live payments.
9. Owner Firebase Authentication UID added to `ADMIN_UIDS` if admin controls are required.

## Validation status
- A prior `node --check backend/server.js` syntax check passed. This does not validate browser code, API credentials, database rules, external providers, payments, or full user journeys.
- No successful production deployment or complete end-to-end test is confirmed by this status file.
- Long-form video generation (multi-clip 5–10 minute workflows) must be tested with actual provider credits, Render resources and Firebase Storage before being advertised as reliable.

## Security rules
- Never commit `.env`, OpenAI/WaveSpeed/Razorpay secrets, Firebase service-account JSON, admin tokens or customer data.
- Keep all private credentials in local `.env` for development or encrypted hosting environment variables.
- Test user data isolation and wallet/payment flows before accepting real customers.

## Local run
```bash
npm install
npm start
```
Then open `http://localhost:3000`. The server serves the frontend and API from the same local origin. Without provider credentials, account and AI features will show configuration errors rather than generating real content.
