# Deena Studio — Firebase client integration

The browser modules in `public/js` initialize Firebase Authentication and Cloud Firestore. Firebase Storage is intentionally not initialized.

## Available client functions
- `registerWithEmail(email, password, name)`
- `loginWithEmail(email, password)`
- `loginWithGoogle()`
- `observeAuth(callback)`
- `logout()`
- `saveProject({ name, type, prompt, status })`
- `listProjects()`

Import them in a page served from the `public` directory:
```js
import { registerWithEmail, loginWithEmail, loginWithGoogle, observeAuth, logout, saveProject, listProjects } from "/js/firebase-client.js";
```

Profiles are stored at `users/{Firebase Auth UID}`; projects are stored under `users/{uid}/projects`. Existing manually-created documents with random IDs are not automatically migrated.

## Remaining setup and validation
1. Add the deployed website hostname under Firebase Console > Authentication > Settings > Authorized domains.
2. Test email registration/login and Google popup on the deployed HTTPS hostname.
3. Confirm Firestore rules are published and test user isolation.
4. Connect these functions to the actual login, signup and project UI. This repository currently contains integration modules, not the complete Deena Studio frontend.
5. Backend AI endpoints require secure hosting secrets for Firebase Admin and AI providers. Never commit service-account JSON or provider API keys.

Generated media is not uploaded to Firebase Storage. Browser downloads require a user action and may appear in Downloads rather than Gallery.
