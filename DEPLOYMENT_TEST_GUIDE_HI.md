# Deena Studio — Hindi Setup & Testing Guide

यह guide मौजूदा GitHub source को local और hosted test environment में चलाने के लिए है। API keys/credentials इस file या GitHub में कभी paste न करें।

## 1) पहले local preview खोलें
1. VS Code में repository का root folder खोलें (जहाँ `package.json` है)।
2. Terminal → New Terminal खोलें।
3. चलाएँ:
   ```bash
   npm install
   npm start
   ```
4. Browser में `http://localhost:3000` खोलें।
5. Login और AI generation तभी काम करेंगे जब Firebase और provider credentials सेट हों। बिना credentials के configuration errors आना expected है।

## 2) Local secrets
Root folder में `.env.example` की copy बनाकर उसका नाम `.env` रखें। `.env` को GitHub पर commit न करें। आवश्यक backend variables:
- `PORT=3000`
- `APP_ORIGIN=http://localhost:3000`
- `OPENAI_API_KEY` — OpenAI Platform से secret key
- `OPENAI_MODEL=gpt-4o-mini`
- `OPENAI_IMAGE_MODEL=gpt-image-1`
- `WAVESPEED_API_KEY` — WaveSpeed account
- `FIREBASE_SERVICE_ACCOUNT_JSON` — Firebase Admin service-account JSON एक line JSON string के रूप में
- `FIREBASE_STORAGE_BUCKET` — Firebase Storage bucket का exact नाम
- `GOOGLE_APPLICATION_CREDENTIALS_JSON` — Google Cloud service-account JSON
- `ADMIN_UIDS` — Admin के Firebase Authentication UID; email नहीं

Razorpay को अभी configure न करें जब तक Test Mode credentials, webhook secret और plan IDs तैयार न हों। कोई secret browser JavaScript या public Firebase config में न डालें।

## 3) Firebase
1. Firebase Console में सही project चुनें।
2. Authentication में Email/Password और Google providers enable करें।
3. Firestore Database और Storage enable करें।
4. Authentication → Settings → Authorized domains में local host और बाद में Netlify hostname जोड़ें।
5. Repository की `firestore.rules` और `storage.rules` publish करें।
6. Project Settings → Service accounts से Admin SDK key बनाएं; JSON को सुरक्षित रखें और केवल Render/local secret में दें।
7. Storage bucket का exact नाम `FIREBASE_STORAGE_BUCKET` में डालें।
8. Admin controls चाहिए तो Firebase Authentication से अपना UID लेकर `ADMIN_UIDS` में डालें।

## 4) Render backend deploy
1. Render Dashboard → New → Blueprint चुनें।
2. GitHub repository `dineshsharma10014-prog/deena-studio` चुनें; Render `render.yaml` पढ़ेगा।
3. Render service के Environment में सभी required secret values भरें।
4. `APP_ORIGIN` में deployed Netlify site का exact origin डालें, जैसे `https://your-site.netlify.app` (आखिर में slash न लगाएँ)।
5. Deploy पूरा होने पर Render service URL खोलकर `/health` जाँचें। Health response में `firebase`, `scriptAI`, `voiceAI`, `videoAI` flags देखें।

## 5) Netlify frontend deploy
1. Netlify → Add new site → Import an existing project → GitHub चुनें।
2. `deena-studio` repository और `main` branch चुनें।
3. Publish directory `public` रखें। Build command खाली रखें।
4. Netlify Site configuration → Environment variables में `RENDER_API_URL` को Render backend के base URL से set करें, जैसे `https://deena-studio-api.onrender.com` (आखिर में slash न लगाएँ)।
5. Deploy करें। Firebase Authentication Authorized domains में Netlify hostname जोड़ें।
6. Render पर `APP_ORIGIN` को भी उसी Netlify origin से मिलाएँ और Render redeploy करें।

## 6) Test order
1. Site खुलना और mobile layout।
2. Email signup/login, logout, password reset।
3. Firestore profile और user-specific project save/list/edit/delete।
4. Script generation और prompt enhancement।
5. Voice list और TTS audio storage/playback।
6. Poster generation और Storage save।
7. Wallet quote; फिर test account पर controlled admin credit।
8. 5-second video job; WaveSpeed credits, FFmpeg और Firebase Storage जाँचें।
9. Razorpay केवल Test Mode में: order, signature verification, webhook, duplicate-event handling।
10. दूसरे user account से जाँचें कि पहले user का data/media दिखाई न दे।

## 7) अभी क्या live-ready नहीं माना जा सकता
- केवल source code मौजूद होना successful integration का प्रमाण नहीं है।
- OpenAI, WaveSpeed, Google TTS, Firebase, Render और Netlify credentials/configuration के बिना AI flows वास्तविक रूप से नहीं चलेंगे।
- Payment Test Mode और webhook verification के बिना कोई payment feature live न करें।
- 1–10 minute video generation को provider cost, Render timeouts, FFmpeg resource limits और storage के साथ end-to-end test किए बिना advertise न करें।
- हर deployment के बाद logs और `/health` जाँचें। किसी भी secret को screenshot/chat/GitHub में साझा न करें।
