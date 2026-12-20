# Deena Studio V40 — Deployment Status

## Current state
- V40 source archive has been inspected locally.
- Backend JavaScript syntax check: passed (`node --check backend/server.js`).
- No hard-coded provider secret patterns were found in the archive.
- The source package contains frontend pages, Node backend, Firebase rules/config examples, Netlify configuration, Render/Firebase/Razorpay/WaveSpeed setup guides, and Play Store artwork.

## Not live yet — required external account setup
This repository does not yet contain the complete V40 source tree. The source archive must be uploaded before deploying the frontend/backend.

The app is not production-live until the owner configures their own:
1. Firebase project and web app configuration; Authentication, Firestore, Storage, rules, and admin custom claims.
2. Render backend service and private environment variables (`WAVESPEED_API_KEY`, Firebase Admin credentials, Razorpay secrets, webhook secret, plan IDs, and exact `APP_ORIGIN`).
3. Netlify frontend deployment and the backend URL in `api-config.js`.
4. Razorpay recurring monthly plans and signed webhook events, tested in Test Mode first.
5. WaveSpeed provider balance/credit arrangement. Customer subscription settlement does not automatically fund WaveSpeed.

## V40 subscription plans
- Reel Pack: ₹199/month
- Creator Pack: ₹499/month
- Video Pack: ₹1,499/month
- Pro Pack: ₹2,999/month

The source's own V40 status notes that long-form 5/10-minute multi-clip rendering is not yet certified end-to-end. Do not advertise these flows as production-verified until tested.

## Security
Never commit API keys, Razorpay secrets, Firebase service-account JSON, OTPs, or admin tokens. Put private credentials only in the hosting provider's secret environment settings.

## Validation performed
`node --check backend/server.js` completed successfully. This is a syntax check only, not an end-to-end deployment or payment/video integration test.
