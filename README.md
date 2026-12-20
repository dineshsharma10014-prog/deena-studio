# Deena Studio — AI Creation Platform

## Deploy the existing Express backend to Render

1. In Render, choose **New → Blueprint** and select this GitHub repository.
2. Render reads `render.yaml` and creates the `deena-studio-api` service.
3. Add the secret values requested by Render. Never put secrets in GitHub.
4. Set `APP_ORIGIN` to the exact deployed Netlify site origin (for example, `https://your-site.netlify.app`).
5. Deploy and open the Render service URL followed by `/health`.
6. Copy the actual Render service URL into `netlify.toml` in place of `https://YOUR_BACKEND_HOST`, then commit and redeploy Netlify.

## Required secure environment variables

- `FIREBASE_SERVICE_ACCOUNT_JSON`: Firebase Admin service-account JSON.
- `OPENAI_API_KEY`: OpenAI API key with access/billing for selected models.
- `WAVESPEED_API_KEY`: WaveSpeed API key for the currently integrated Wan 2.2 endpoint.
- `GOOGLE_APPLICATION_CREDENTIALS_JSON`: Google service-account JSON for Text-to-Speech.
- `APP_ORIGIN`: exact frontend origin (Netlify URL).

No API keys, service-account credentials, payment secrets, or customer data should be committed to this repository.

## Current implementation and limitations

- Firebase email/password and Google sign-in are implemented in the frontend; live operation requires the correct Firebase web configuration and authorized domains.
- The Express backend verifies Firebase ID tokens. Firestore and Firebase Storage require the service-account secret, bucket name, enabled services, and deployed security rules.
- OpenAI script generation and image poster generation endpoints are implemented; provider keys, account access, quota and billing must be configured.
- Google Text-to-Speech endpoint is implemented; credentials and voices must be tested in the deployed environment.
- WaveSpeed Wan 2.2 text-to-video currently generates 5- or 8-second 720p clips. Longer video workflows use scene generation, FFmpeg MP4 assembly and Firebase Storage; they still require provider credentials, a working FFmpeg deployment and end-to-end testing.
- User wallet balances and ledger entries are stored in Firestore. Video points and design credits can be granted or adjusted by an authorized admin without processing a payment.
- Admin-only endpoints support audited wallet adjustments and complimentary/manual subscriptions. Configure `ADMIN_UIDS` with the owner's Firebase Authentication UID; otherwise admin access is disabled.
- Manual subscriptions are not recurring billing. Selecting a plan in the shop does not activate it unless a verified payment flow or an authorized manual admin action completes it.
- Razorpay checkout/order/webhook code is present and intentionally remains separate; payment setup is not included in the non-payment work.
- No provider integration should be considered live until credentials are configured and the real service is successfully tested.

## Production setup checklist

1. Configure Firebase Authentication (Email/Password and Google), Firestore, Firebase Storage, and deploy the repository's Firestore and Storage rules.
2. Set Render secrets: `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_STORAGE_BUCKET`, `ADMIN_UIDS`, `OPENAI_API_KEY`, `WAVESPEED_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS_JSON`, and exact `APP_ORIGIN`.
3. Confirm the owner's Firebase UID is in `ADMIN_UIDS`. Never use an email address in place of the UID.
4. Deploy the backend and verify `/health`; then test login, script, poster, voice, video, storage, wallet and admin flows with real accounts.
5. Do not advertise features as production-ready until those end-to-end tests pass.

## Local development

1. Copy `.env.example` to `.env` and fill credentials locally.
2. Run `npm install`.
3. Run `npm start`.
4. Check `http://localhost:3000/health`.

The project is not production-ready until provider credentials are configured, deployment succeeds, security rules are reviewed, and end-to-end tests pass.
