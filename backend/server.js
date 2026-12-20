import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import OpenAI from 'openai';
import admin from 'firebase-admin';
import textToSpeech from '@google-cloud/text-to-speech';

const app = express();
const port = Number(process.env.PORT || 3000);
app.use(helmet());
app.use(cors({ origin: (process.env.APP_ORIGIN || '').split(',').filter(Boolean), credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }));

let db = null;
if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount), storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined });
  db = admin.firestore();
}
const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const tts = new textToSpeech.TextToSpeechClient();

async function requireUser(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token || !admin.apps.length) return res.status(401).json({ error: 'Firebase sign-in required' });
    req.user = await admin.auth().verifyIdToken(token);
    next();
  } catch { res.status(401).json({ error: 'Invalid or expired sign-in token' }); }
}
function requireOpenAI(req,res,next) { if (!openai) return res.status(503).json({error:'AI script service is not configured'}); next(); }

app.get('/health', (_req,res) => res.json({ ok:true, service:'Deena Studio API', firebase:!!db, scriptAI:!!openai, voiceAI:!!process.env.GOOGLE_APPLICATION_CREDENTIALS || !!process.env.FIREBASE_SERVICE_ACCOUNT_JSON }));
app.post('/api/script/generate', requireUser, requireOpenAI, async (req,res) => {
  try {
    const { prompt, language='Hindi', style='cinematic', duration='60 seconds' } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.length > 12000) return res.status(400).json({error:'Please provide a script idea between 5 and 12000 characters'});
    const out = await openai.chat.completions.create({model:process.env.OPENAI_MODEL || 'gpt-4o-mini',messages:[{role:'system',content:'You are Deena Studio scriptwriter. Create original, production-ready video scripts with scene-by-scene visuals, narration and shot prompts. Do not claim to render video.'},{role:'user',content:`Language: ${language}\nStyle: ${style}\nTarget duration: ${duration}\nIdea: ${prompt}`}],temperature:0.7});
    const script = out.choices?.[0]?.message?.content || '';
    if (db) await db.collection('users').doc(req.user.uid).collection('projects').add({type:'script',prompt,script,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    res.json({script});
  } catch(e) { res.status(502).json({error:'Script generation failed',detail:process.env.NODE_ENV==='development'?e.message:undefined}); }
});
app.post('/api/voice/synthesize', requireUser, async (req,res) => {
  try {
    const {text, languageCode='hi-IN', voiceName='hi-IN-Neural2-A'} = req.body || {};
    if (typeof text!=='string' || !text.trim() || text.length>4500) return res.status(400).json({error:'Text is required (maximum 4500 characters)'});
    const [result] = await tts.synthesizeSpeech({input:{text},voice:{languageCode,name:voiceName},audioConfig:{audioEncoding:'MP3'}});
    res.json({audioBase64:Buffer.from(result.audioContent || []).toString('base64'),mimeType:'audio/mpeg'});
  } catch(e) { res.status(502).json({error:'Voice service unavailable; configure Google Cloud Text-to-Speech credentials'}); }
});
app.get('/api/projects', requireUser, async (req,res) => {
  if (!db) return res.status(503).json({error:'Firebase database is not configured'});
  const snap=await db.collection('users').doc(req.user.uid).collection('projects').orderBy('createdAt','desc').limit(50).get();
  res.json({projects:snap.docs.map(d=>({id:d.id,...d.data()}))});
});
app.post('/api/projects', requireUser, async (req,res) => {
  if (!db) return res.status(503).json({error:'Firebase database is not configured'});
  const {name='',type='video',prompt=''}=req.body || {};
  const ref=await db.collection('users').doc(req.user.uid).collection('projects').add({name:String(name).slice(0,120),type:String(type).slice(0,40),prompt:String(prompt).slice(0,12000),status:'draft',createdAt:admin.firestore.FieldValue.serverTimestamp()});
  res.status(201).json({id:ref.id});
});
app.use((err,_req,res,_next)=>{ console.error(err); res.status(500).json({error:'Internal server error'}); });
app.listen(port,()=>console.log(`Deena Studio API listening on ${port}`));
