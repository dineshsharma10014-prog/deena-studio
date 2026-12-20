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

- Firebase email/password and Google sign-in are implemented in the frontend.
- Express backend verifies Firebase ID tokens and has a `/health` endpoint.
- OpenAI script generation and image poster generation endpoints are present.
- Google Text-to-Speech endpoint is present; Google credentials and voices must be tested in the deployed environment.
- WaveSpeed Wan 2.2 text-to-video endpoint currently generates 5- or 8-second 720p clips. The 30/60-second pricing display is not an implemented capability.
- Video URLs are currently saved as project metadata; permanent video storage still needs Firebase Storage integration.
- Shopkeeper plan buttons currently select a plan only. Real subscription activation and credit enforcement are not implemented.
- Wallet, secure admin panel, subscription/payment backend and transaction ledger are not implemented.
- Payment gateway is not integrated. Gateway selection and merchant onboarding are required before secure live payments can be enabled.

## Local development

1. Copy `.env.example` to `.env` and fill credentials locally.
2. Run `npm install`.
3. Run `npm start`.
4. Check `http://localhost:3000/health`.

The project is not production-ready until provider credentials are configured, deployment succeeds, security rules are reviewed, and end-to-end tests pass.
