# Deena Studio — AI Video Creator

Deena Studio is a bilingual Hindi/English AI-assisted video creation workspace.

## Project layout
- `index.html` — main creator app
- `landing.html` — public landing page
- `showcase.html` — product showcase
- `ai-center.html` — AI support and provider workflows
- `backend/` — Node.js API service
- `functions/` — Firebase functions
- `play-store-assets/` — store artwork

## Deployment
The frontend is designed for Netlify. The Node.js backend must be deployed separately (for example, on Render). Configure secrets only in the hosting provider's environment settings; never commit real API keys or service-account credentials.

See the Hindi setup guides included in this repository before deploying. External services such as Firebase, WaveSpeed, Google Cloud Text-to-Speech, OpenAI, and Razorpay require their own accounts, credentials, configuration, and testing. Payment and AI generation features must be verified before accepting customers.
