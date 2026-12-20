import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import OpenAI from 'openai';
import admin from 'firebase-admin';
import textToSpeech from '@google-cloud/text-to-speech';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { randomUUID } from 'node:crypto';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT || 3000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(helmet({ contentSecurityPolicy: false }));
const allowedOrigins = (process.env.APP_ORIGIN || '')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    // Requests without an Origin header include server-to-server health checks.
    // Browser origins must be explicitly listed in APP_ORIGIN.
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed by Deena Studio API CORS policy'));
  },
  credentials: true
}));
app.use(express.json({ limit: '2mb', verify:(req,_res,buf)=>{req.rawBody=Buffer.from(buf);} }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false, message:{error:'Too many requests from this network. Please wait and retry.'} }));

let db = null;
let firebaseAdminReady = false;
if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error('Service account JSON is missing project_id, client_email, or private_key.');
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(serviceAccount), ...(process.env.FIREBASE_STORAGE_BUCKET ? { storageBucket: process.env.FIREBASE_STORAGE_BUCKET } : {}) });
    db = admin.firestore();
    firebaseAdminReady = true;
  } catch (error) {
    console.error('Firebase Admin initialization failed. Database features are disabled:', error.message);
    db = null;
  }
}
const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
// Support either Render's JSON secret or Application Default Credentials.
let tts = null;
try {
  const rawTtsCredentials = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (rawTtsCredentials) {
    const credentials = JSON.parse(rawTtsCredentials);
    tts = new textToSpeech.TextToSpeechClient({ credentials });
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    tts = new textToSpeech.TextToSpeechClient();
  }
} catch (error) {
  console.error('Google TTS credentials could not be initialized:', error.message);
  tts = null;
}


// Authenticated per-user limits: a noisy account cannot consume the entire shared quota.
const userApiLimiter = rateLimit({windowMs:60_000,limit:60,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>req.user.uid,message:{error:'आपकी API request सीमा पूरी हो गई है। एक मिनट बाद कोशिश करें।'}});
const expensiveUserLimiter = rateLimit({windowMs:60_000,limit:8,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>req.user.uid,message:{error:'AI generation की आपकी प्रति-मिनट सीमा पूरी हो गई है। थोड़ी देर बाद कोशिश करें।'}});
function firestoreError(res,error,operation='Firestore operation') {
  const code=String(error?.code||'');
  console.error(operation+' failed:',code,error?.message||error);
  if(code==='7'||code==='permission-denied') return res.status(403).json({error:'Firebase permission denied. Firestore Rules और service account access जाँचें.'});
  if(code==='5'||code==='not-found') return res.status(404).json({error:'माँगा गया Firebase रिकॉर्ड नहीं मिला।'});
  if(code==='6'||code==='already-exists') return res.status(409).json({error:'यह रिकॉर्ड पहले से मौजूद है।'});
  if(code==='8'||code==='resource-exhausted') return res.status(429).json({error:'Firebase quota पूरी हो गई है। कुछ देर बाद प्रयास करें।'});
  if(code==='14'||code==='unavailable'||code==='deadline-exceeded') return res.status(503).json({error:'Firebase अभी उपलब्ध नहीं है। कुछ देर बाद दोबारा प्रयास करें।'});
  if(code==='16'||code==='unauthenticated') return res.status(401).json({error:'Firebase authentication असफल हुई। दोबारा Login करें।'});
  return res.status(500).json({error:'Firebase में काम पूरा नहीं हो सका। कृपया बाद में कोशिश करें।'});
}
async function recordUsage(uid,{feature,model='',units=1,estimatedCostUsd=0,status='success',metadata={}}) {
  if(!db)return;
  await db.collection('users').doc(uid).collection('usage').add({
    feature,model,units,estimatedCostUsd:Number(estimatedCostUsd)||0,status,
    metadata,createdAt:admin.firestore.FieldValue.serverTimestamp()
  });
}
const estimatedRates = {
 script:Number(process.env.EST_COST_SCRIPT_USD||0),
 poster:Number(process.env.EST_COST_POSTER_USD||0),
 voicePer1000Chars:Number(process.env.EST_COST_VOICE_PER_1000_CHARS_USD||0),
 videoPerClip:Number(process.env.EST_COST_VIDEO_PER_CLIP_USD||0)
};

async function requireUser(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token || !admin.apps.length) return res.status(401).json({ error: 'Firebase sign-in required' });
    req.user = await admin.auth().verifyIdToken(token);
    next();
  } catch { res.status(401).json({ error: 'Invalid or expired sign-in token' }); }
}
function requireAdmin(req,res,next) {
  const admins=(process.env.ADMIN_UIDS||'').split(',').map(v=>v.trim()).filter(Boolean);
  if(!admins.length)return res.status(503).json({error:'Admin access is not configured. Set ADMIN_UIDS in hosting environment.'});
  if(!admins.includes(req.user?.uid))return res.status(403).json({error:'Admin access required.'});
  next();
}
function requireOpenAI(req,res,next) { if (!openai) return res.status(503).json({error:'AI script service is not configured'}); next(); }
function requireWaveSpeed(req,res,next) { if (!process.env.WAVESPEED_API_KEY) return res.status(503).json({error:'Video generation is not configured. Add WAVESPEED_API_KEY in hosting secrets.'}); next(); }

app.get('/health', (_req,res) => res.status(db&&openai?200:200).json({ ok:true, service:'Deena Studio API', firebase:!!db, firebaseAdminReady, scriptAI:!!openai, voiceAI:!!tts, videoAI:!!process.env.WAVESPEED_API_KEY, uptimeSeconds:Math.floor(process.uptime()), timestamp:new Date().toISOString() }));
app.post('/api/script/generate', requireUser, userApiLimiter, expensiveUserLimiter, requireOpenAI, async (req,res) => {
  try {
    const { prompt, language='Hindi', style='cinematic', duration='60 seconds' } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.length > 12000) return res.status(400).json({error:'Please provide a script idea between 5 and 12000 characters'});
    const out = await openai.chat.completions.create({model:process.env.OPENAI_MODEL || 'gpt-4o-mini',messages:[{role:'system',content:'You are Deena Studio scriptwriter. Create original, production-ready video scripts with scene-by-scene visuals, narration and shot prompts. Do not claim to render video.'},{role:'user',content:`Language: ${language}\nStyle: ${style}\nTarget duration: ${duration}\nIdea: ${prompt}`}],temperature:0.7});
    const script = out.choices?.[0]?.message?.content || '';
    await recordUsage(req.user.uid,{feature:'script',model:process.env.OPENAI_MODEL||'gpt-4o-mini',units:1,estimatedCostUsd:estimatedRates.script});
    res.json({script});
  } catch(e) { res.status(502).json({error:'Script generation failed',detail:process.env.NODE_ENV==='development'?e.message:undefined}); }
});
// Generate a shopkeeper poster directly from the user's script using OpenAI Images.
app.post('/api/poster/generate', requireUser, userApiLimiter, expensiveUserLimiter, requireOpenAI, async (req,res) => {
  try {
    const {script,language='Hindi',style='premium modern',size='1024x1024'}=req.body||{};
    if(typeof script!=='string'||script.trim().length<8||script.length>5000) return res.status(400).json({error:'Poster script must be 8–5000 characters.'});
    if(!['1024x1024','1024x1536','1536x1024'].includes(size)) return res.status(400).json({error:'Unsupported poster size.'});
    const prompt = `Create a polished, professional, print-quality advertising poster for an Indian local shop or small business. Design style: ${style}. Poster language: ${language}. Use the supplied script as the exact content brief. Extract a short prominent headline, key offer or message, and a clear call to action. Preserve names, prices, dates, addresses and phone numbers exactly as supplied; never invent contact details, claims, prices or offers. Use a strong visual hierarchy, legible typography, attractive relevant imagery, balanced spacing and a premium commercial layout. Avoid mockups, watermarks, extra logos and unnecessary text. User's complete script: ${script.trim()}`;
    const result=await openai.images.generate({model:process.env.OPENAI_IMAGE_MODEL||'gpt-image-1',prompt,size,quality:'medium',n:1});
    const imageData=result.data?.[0]?.b64_json;
    if(!imageData) return res.status(502).json({error:'Image provider did not return a poster image.'});
    if(!db||!process.env.FIREBASE_STORAGE_BUCKET)return res.status(503).json({error:'Permanent poster storage is not configured.'});
    const imageBuffer=Buffer.from(imageData,'base64'),bucket=admin.storage().bucket(process.env.FIREBASE_STORAGE_BUCKET),id=randomUUID(),token=randomUUID();
    const objectPath='users/'+req.user.uid+'/posters/'+id+'.png',file=bucket.file(objectPath);
    await file.save(imageBuffer,{metadata:{contentType:'image/png',metadata:{firebaseStorageDownloadTokens:token,ownerUid:req.user.uid}}});
    const imageUrl='https://firebasestorage.googleapis.com/v0/b/'+bucket.name+'/o/'+encodeURIComponent(objectPath)+'?alt=media&token='+token;
    const project=await db.collection('users').doc(req.user.uid).collection('projects').add({name:'AI Poster '+new Date().toLocaleDateString('en-IN'),type:'poster',prompt:script.trim(),imageUrl,status:'completed',createdAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
    await recordUsage(req.user.uid,{feature:'poster',model:process.env.OPENAI_IMAGE_MODEL||'gpt-image-1',units:1,estimatedCostUsd:estimatedRates.poster});
    res.json({imageUrl,projectId:project.id,mimeType:'image/png'});
  } catch(e) {
    res.status(502).json({error:'AI poster generation failed. Check OpenAI image API access and billing.',detail:process.env.NODE_ENV==='development'?e.message:undefined});
  }
});
const supportedVoiceLanguages = new Set(['hi-IN','en-IN','pa-IN','bn-IN','ta-IN','te-IN','mr-IN','gu-IN']);
app.get('/api/voice/voices', requireUser, userApiLimiter, async (req,res) => {
  if (!tts) return res.status(503).json({error:'Voice service is not configured. Check Google Cloud credentials.'});
  const languageCode=String(req.query.languageCode||'');
  if(!supportedVoiceLanguages.has(languageCode)) return res.status(400).json({error:'Unsupported language.'});
  try {
    const [result]=await tts.listVoices({languageCode});
    const voices=(result.voices||[]).filter(v=>(v.languageCodes||[]).includes(languageCode)).map(v=>({name:v.name,ssmlGender:v.ssmlGender||'NEUTRAL'}));
    res.json({voices});
  } catch { res.status(502).json({error:'Could not load voices for this language.'}); }
});
app.post('/api/voice/synthesize', requireUser, userApiLimiter, expensiveUserLimiter, async (req,res) => {
  if (!tts) return res.status(503).json({error:'Voice service is not configured. Check Google Cloud credentials.'});
  if (!db || !process.env.FIREBASE_STORAGE_BUCKET) return res.status(503).json({error:'Permanent audio storage is not configured. Set FIREBASE_STORAGE_BUCKET in Render and enable Firebase Storage.'});
  try {
    const {text, languageCode='hi-IN', voiceName=''} = req.body || {};
    if (typeof text!=='string' || !text.trim() || text.length>4500) return res.status(400).json({error:'Text is required (maximum 4500 characters)'});
    if(!supportedVoiceLanguages.has(languageCode)) return res.status(400).json({error:'Unsupported language.'});
    const [voiceList]=await tts.listVoices({languageCode});
    const validVoice=(voiceList.voices||[]).find(v=>v.name===voiceName&&(v.languageCodes||[]).includes(languageCode));
    if(!validVoice) return res.status(400).json({error:'Selected voice does not match the chosen language. Please choose a listed voice.'});
    const [result]=await tts.synthesizeSpeech({input:{text:text.trim()},voice:{languageCode,name:voiceName},audioConfig:{audioEncoding:'MP3'}});
    const audio=Buffer.from(result.audioContent||[]);
    if(!audio.length) return res.status(502).json({error:'Voice provider returned empty audio.'});
    const bucket=admin.storage().bucket(process.env.FIREBASE_STORAGE_BUCKET);
    const id=randomUUID();
    const file=bucket.file(`users/${req.user.uid}/audio/${id}.mp3`);
    const downloadToken=randomUUID();
    await file.save(audio,{metadata:{contentType:'audio/mpeg',metadata:{firebaseStorageDownloadTokens:downloadToken,ownerUid:req.user.uid}}});
    const audioUrl=`https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(file.name)}?alt=media&token=${downloadToken}`;
    const project=await db.collection('users').doc(req.user.uid).collection('projects').add({
      name:'Voice Audio - '+new Date().toLocaleDateString('en-IN'),type:'audio',prompt:text.trim(),
      audioUrl,voiceName,languageCode,status:'completed',
      createdAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()
    });
    await recordUsage(req.user.uid,{feature:'voice',model:voiceName,units:text.trim().length,estimatedCostUsd:(text.trim().length/1000)*estimatedRates.voicePer1000Chars});
    res.status(201).json({projectId:project.id,audioUrl,mimeType:'audio/mpeg',voiceName,languageCode});
  } catch(e) {
    console.error('Voice synthesis/storage failed:',e.message);
    res.status(502).json({error:'Voice generation or permanent audio saving failed. Check Google TTS and Firebase Storage configuration.'});
  }
});
// Turn a short idea into a detailed, provider-ready cinematic video prompt.
app.post('/api/video/enhance-prompt', requireUser, userApiLimiter, expensiveUserLimiter, requireOpenAI, async (req,res) => {
  try {
    const {prompt,style='cinematic',orientation='portrait'}=req.body||{};
    if(typeof prompt!=='string'||prompt.trim().length<8||prompt.length>3000) return res.status(400).json({error:'Prompt must be 8–3000 characters.'});
    const out=await openai.chat.completions.create({
      model:process.env.OPENAI_MODEL||'gpt-4o-mini',
      temperature:0.65,
      messages:[
        {role:'system',content:'You are Deena Studio, an expert text-to-video prompt writer. Rewrite the user idea as one vivid, coherent, production-ready video prompt. Include subject, action, setting, lighting, camera movement, composition, mood and visual continuity. Keep it suitable for a single 5–8 second clip. Do not add dialogue, captions, logos, watermarks, extra characters or events not requested. Return only the final prompt, no explanation.'},
        {role:'user',content:'Style: '+style+'\nOrientation: '+orientation+'\nIdea: '+prompt.trim()}
      ]
    });
    const enhancedPrompt=out.choices?.[0]?.message?.content?.trim()||'';
    if(!enhancedPrompt) return res.status(502).json({error:'AI could not improve this prompt.'});
    await recordUsage(req.user.uid,{feature:'video-prompt',model:process.env.OPENAI_MODEL||'gpt-4o-mini',units:1,estimatedCostUsd:estimatedRates.script});
    res.json({prompt:enhancedPrompt});
  } catch(e) { res.status(502).json({error:'Prompt improvement failed. Please try again.'}); }
});
// Wan 2.2 text-to-video: one request creates a 5- or 8-second clip.
// Submit is deliberately never retried automatically to avoid duplicate billed jobs.
// Server-authoritative points wallet. Credits are added only by verified payment processing.

// Razorpay billing: amounts and entitlements are server-controlled; never trust browser totals.
const VIDEO_PACKS = Object.freeze({
  video_150:{amount:15000,points:100,label:'Video 100 points'},
  video_299:{amount:29900,points:210,label:'Video 210 points'},
  video_499:{amount:49900,points:360,label:'Video 360 points'},
  video_999:{amount:99900,points:750,label:'Video 750 points'},
  video_1999:{amount:199900,points:1550,label:'Video 1,550 points'},
  video_4999:{amount:499900,points:4000,label:'Video 4,000 points'},
  design_99:{amount:9900,credits:20,label:'Shopkeeper 20 design credits'},
  design_199:{amount:19900,credits:50,label:'Shopkeeper 50 design credits'},
  design_399:{amount:39900,credits:120,label:'Shopkeeper 120 design credits'}
});
function safeEqualHex(a,b){
  if(typeof a!=='string'||typeof b!=='string'||!/^[a-f0-9]+$/i.test(a)||!/^[a-f0-9]+$/i.test(b)||a.length!==b.length)return false;
  return timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
}
async function creditVerifiedPayment({uid,orderId,paymentId,planId,amountPaise,source}){
  if(!db)throw new Error('Wallet database is not configured.');
  const plan=VIDEO_PACKS[planId]; if(!plan||plan.amount!==amountPaise)throw new Error('Payment plan mismatch.');
  const userRef=db.collection('users').doc(uid);
  const paymentRef=userRef.collection('payments').doc(paymentId);
  const walletRef=userRef.collection('wallets').doc(plan.points?'video':'design');
  const ledgerRef=userRef.collection('walletLedger').doc(paymentId);
  await db.runTransaction(async tx=>{
    const orderRef=userRef.collection('paymentOrders').doc(orderId);
    const [paymentSnap,orderSnap,walletSnap,ledgerSnap]=await Promise.all([tx.get(paymentRef),tx.get(orderRef),tx.get(walletRef),tx.get(ledgerRef)]);
    if(paymentSnap.exists||ledgerSnap.exists)return;
    if(!orderSnap.exists)throw new Error('Payment order does not belong to this account.');
    const order=orderSnap.data();
    if(order.planId!==planId||order.amountPaise!==amountPaise||order.status==='paid')throw new Error('Payment order details do not match.');
    const current=walletSnap.data()||{};
    const field=plan.points?'points':'credits';
    tx.set(walletRef,{[field]:Math.max(0,Number(current[field])||0)+(plan.points||plan.credits),updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    tx.set(paymentRef,{orderId,paymentId,planId,amountPaise,status:'paid',source,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.set(ledgerRef,{type:'purchase',wallet:plan.points?'video':'design',amount:plan.points||plan.credits,orderId,paymentId,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.update(orderRef,{status:'paid',paymentId,paidAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.set(userRef.collection('subscriptions').doc(paymentId),{planId,planName:plan.label,status:'active',wallet:plan.points?'video':'design',credits:plan.credits||null,points:plan.points||null,createdAt:admin.firestore.FieldValue.serverTimestamp()});
  });
}
app.post('/api/payments/order',requireUser,userApiLimiter,async(req,res)=>{
  try{
    if(!db)return res.status(503).json({error:'Payment database is not configured.'});
    if(!process.env.RAZORPAY_KEY_ID||!process.env.RAZORPAY_KEY_SECRET)return res.status(503).json({error:'Razorpay keys are not configured on the server.'});
    const planId=String(req.body?.planId||''),plan=VIDEO_PACKS[planId];
    if(!plan)return res.status(400).json({error:'Invalid plan.'});
    const receipt='ds_'+randomUUID().replace(/-/g,'').slice(0,24);
    const auth=Buffer.from(process.env.RAZORPAY_KEY_ID+':'+process.env.RAZORPAY_KEY_SECRET).toString('base64');
    const response=await fetch('https://api.razorpay.com/v1/orders',{method:'POST',headers:{Authorization:'Basic '+auth,'Content-Type':'application/json'},body:JSON.stringify({amount:plan.amount,currency:'INR',receipt,notes:{uid:req.user.uid,planId}})});
    const order=await response.json();
    if(!response.ok||!order.id)return res.status(502).json({error:'Razorpay order could not be created.'});
    await db.collection('users').doc(req.user.uid).collection('paymentOrders').doc(order.id).set({gatewayOrderId:order.id,planId,amountPaise:plan.amount,currency:'INR',status:'created',createdAt:admin.firestore.FieldValue.serverTimestamp()});
    res.status(201).json({orderId:order.id,amount:plan.amount,currency:'INR',keyId:process.env.RAZORPAY_KEY_ID,planName:plan.label});
  }catch(error){console.error('Create payment order failed:',error.message);res.status(500).json({error:'Payment order could not be created.'});}
});
app.post('/api/payments/verify',requireUser,userApiLimiter,async(req,res)=>{
  try{
    if(!db||!process.env.RAZORPAY_KEY_SECRET)return res.status(503).json({error:'Payment verification is not configured.'});
    const {razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:signature}=req.body||{};
    if(!orderId||!paymentId||!signature)return res.status(400).json({error:'Payment verification details are missing.'});
    const expected=createHmac('sha256',process.env.RAZORPAY_KEY_SECRET).update(orderId+'|'+paymentId).digest('hex');
    if(!safeEqualHex(expected,signature))return res.status(400).json({error:'Payment signature is invalid.'});
    const orderRef=db.collection('users').doc(req.user.uid).collection('paymentOrders').doc(orderId);
    const orderSnap=await orderRef.get();if(!orderSnap.exists)return res.status(404).json({error:'Payment order not found.'});
    const order=orderSnap.data();
    const auth=Buffer.from(process.env.RAZORPAY_KEY_ID+':'+process.env.RAZORPAY_KEY_SECRET).toString('base64');
    const response=await fetch('https://api.razorpay.com/v1/payments/'+encodeURIComponent(paymentId),{headers:{Authorization:'Basic '+auth}});
    const payment=await response.json();
    if(!response.ok||payment.order_id!==orderId||payment.status!=='captured'||payment.amount!==order.amountPaise)return res.status(409).json({error:'Payment is not captured or payment details do not match yet.'});
    await creditVerifiedPayment({uid:req.user.uid,orderId,paymentId,planId:order.planId,amountPaise:order.amountPaise,source:'checkout-verification'});
    res.json({ok:true,message:'भुगतान सत्यापित हुआ और आपका वॉलेट अपडेट हो गया।'});
  }catch(error){console.error('Verify payment failed:',error.message);res.status(500).json({error:'Payment verification could not be completed.'});}
});
app.post('/api/payments/webhook',async(req,res)=>{
  try{
    const secret=process.env.RAZORPAY_WEBHOOK_SECRET,signature=String(req.headers['x-razorpay-signature']||'');
    if(!secret||!req.rawBody)return res.status(503).json({error:'Webhook verification is not configured.'});
    const expected=createHmac('sha256',secret).update(req.rawBody).digest('hex');
    if(!safeEqualHex(expected,signature))return res.status(400).json({error:'Invalid webhook signature.'});
    const event=req.body?.event,p=req.body?.payload?.payment?.entity;
    if(event!=='payment.captured'||!p?.id||!p?.order_id)return res.json({received:true,ignored:true});
    const users=await db.collectionGroup('paymentOrders').where('gatewayOrderId','==',p.order_id).limit(1).get();
    if(users.empty)return res.status(404).json({error:'Payment order not found.'});
    const orderDoc=users.docs[0],uid=orderDoc.ref.parent.parent.id,order=orderDoc.data();
    if(p.amount!==order.amountPaise||p.currency!=='INR')return res.status(409).json({error:'Captured payment amount does not match the order.'});
    await creditVerifiedPayment({uid,orderId:p.order_id,paymentId:p.id,planId:order.planId,amountPaise:p.amount,source:'razorpay-webhook'});
    res.json({received:true,credited:true});
  }catch(error){console.error('Razorpay webhook failed:',error.message);res.status(500).json({error:'Webhook processing failed.'});}
});
app.get('/api/wallets',requireUser,userApiLimiter,async(req,res)=>{
  try{
    if(!db)return res.status(503).json({error:'Wallet database is not configured.'});
    const base=db.collection('users').doc(req.user.uid).collection('wallets');
    const [video,design]=await Promise.all([base.doc('video').get(),base.doc('design').get()]);
    res.json({videoPoints:Math.max(0,Number(video.data()?.points)||0),designCredits:Math.max(0,Number(design.data()?.credits)||0)});
  }catch(error){firestoreError(res,error,'Read separate wallets');}
});
app.post('/api/design/consume',requireUser,userApiLimiter,async(req,res)=>{
  try{
    if(!db)return res.status(503).json({error:'Design wallet database is not configured.'});
    const kind=String(req.body?.kind||'');
    if(!['poster','template'].includes(kind))return res.status(400).json({error:'Invalid design type.'});
    const uid=req.user.uid,ref=db.collection('users').doc(uid).collection('wallets').doc('design');
    const ledger=db.collection('users').doc(uid).collection('walletLedger').doc('design_'+String(req.body?.requestId||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,100));
    if(ledger.id==='design_')return res.status(400).json({error:'A unique request ID is required.'});
    await db.runTransaction(async tx=>{
      const [walletSnap,ledgerSnap]=await Promise.all([tx.get(ref),tx.get(ledger)]);
      if(ledgerSnap.exists)return;
      const credits=Math.max(0,Number(walletSnap.data()?.credits)||0);
      if(credits<1)throw new Error('NOT_ENOUGH_DESIGN_CREDITS');
      tx.set(ref,{credits:credits-1,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.create(ledger,{type:'usage',wallet:'design',kind,amount:-1,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    });
    res.json({ok:true});
  }catch(error){if(error.message==='NOT_ENOUGH_DESIGN_CREDITS')return res.status(402).json({error:'आपके डिजाइन क्रेडिट समाप्त हो गए हैं। पहले Shopkeeper पैक खरीदें।'});firestoreError(res,error,'Consume design credit');}
});

app.post('/api/design/refund',requireUser,userApiLimiter,async(req,res)=>{
  try{
    if(!db)return res.status(503).json({error:'Design wallet database is not configured.'});
    const requestId=String(req.body?.requestId||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,100);
    if(!requestId)return res.status(400).json({error:'A unique request ID is required.'});
    const userRef=db.collection('users').doc(req.user.uid),walletRef=userRef.collection('wallets').doc('design');
    const debitRef=userRef.collection('walletLedger').doc('design_'+requestId),refundRef=userRef.collection('walletLedger').doc('refund_'+requestId);
    await db.runTransaction(async tx=>{
      const [debit,refund,wallet]=await Promise.all([tx.get(debitRef),tx.get(refundRef),tx.get(walletRef)]);
      if(refund.exists)return;
      if(!debit.exists||debit.data()?.type!=='usage')throw new Error('DESIGN_DEBIT_NOT_FOUND');
      tx.set(walletRef,{credits:Math.max(0,Number(wallet.data()?.credits)||0)+1,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.create(refundRef,{type:'refund',wallet:'design',amount:1,requestId,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    });
    res.json({ok:true});
  }catch(error){if(error.message==='DESIGN_DEBIT_NOT_FOUND')return res.status(409).json({error:'इस डिजाइन का डेबिट रिकॉर्ड नहीं मिला।'});firestoreError(res,error,'Refund design credit');}
});
app.get('/api/wallet', requireUser, userApiLimiter, async (req,res) => {
  if(!db)return res.status(503).json({error:'Wallet database is not configured.'});
  try{
    const ref=db.collection('users').doc(req.user.uid).collection('wallets').doc('video');
    const snap=await ref.get();
    const balance=Math.max(0,Number(snap.data()?.points)||0);
    res.json({points:balance,history:[]});
  }catch(error){firestoreError(res,error,'Read points wallet');}
});
app.post('/api/video/quote', requireUser, userApiLimiter, async (req,res) => {
  if(!db)return res.status(503).json({error:'Wallet database is not configured.'});
  try{
    const requestedSeconds=Math.floor(Number(req.body?.requestedSeconds));
    if(!Number.isFinite(requestedSeconds)||requestedSeconds<1||requestedSeconds>600)return res.status(400).json({error:'वीडियो अवधि 1 से 600 सेकंड के बीच रखें।'});
    const snap=await db.collection('users').doc(req.user.uid).collection('wallets').doc('video').get();
    const points=Math.max(0,Number(snap.data()?.points)||0);
    const allowedSeconds=Math.min(requestedSeconds,points);
    res.json({balance:points,requestedSeconds,allowedSeconds,pointsRequired:allowedSeconds,pointsRemaining:points-allowedSeconds,canGenerate:allowedSeconds>0,limitedByBalance:allowedSeconds<requestedSeconds,rate:'1 point = 1 second'});
  }catch(error){firestoreError(res,error,'Quote video points');}
});
app.post('/api/video/generate', requireUser, userApiLimiter, expensiveUserLimiter, requireWaveSpeed, async (req,res) => {
  if (!db) return res.status(503).json({error:'Video task storage is not configured. Configure Firebase before generating videos.'});
  try {
    const {prompt, duration=5, orientation='portrait'}=req.body||{};
    if(typeof prompt!=='string'||prompt.trim().length<8||prompt.length>5000) return res.status(400).json({error:'Video prompt must be 8–5000 characters.'});
    if(![5,8].includes(Number(duration))) return res.status(400).json({error:'Wan 2.2 currently supports 5 or 8 seconds per clip.'});
    const response=await fetch('https://api.wavespeed.ai/api/v3/wavespeed-ai/wan-2.2/t2v-720p-ultra-fast',{method:'POST',headers:{Authorization:`Bearer ${process.env.WAVESPEED_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({prompt:prompt.trim(),size:orientation==='landscape'?'1280*720':'720*1280',duration:Number(duration)})});
    const payload=await response.json();
    if(!response.ok) return res.status(502).json({error:payload.message||'WaveSpeedAI rejected the video request.'});
    const data=payload.data||payload;
    if(!data.id) return res.status(502).json({error:'Video provider did not return a task ID.'});
    if(db) await db.collection('users').doc(req.user.uid).collection('videoJobs').doc(String(data.id)).set({prompt:prompt.trim(),status:data.status||'created',createdAt:admin.firestore.FieldValue.serverTimestamp(),model:'wavespeed-ai/wan-2.2/t2v-720p-ultra-fast'});
    await recordUsage(req.user.uid,{feature:'video',model:'wavespeed-ai/wan-2.2/t2v-720p-ultra-fast',units:Number(duration),estimatedCostUsd:estimatedRates.videoPerClip,status:'submitted'});
    res.status(202).json({id:data.id,status:data.status||'created',model:'Wan 2.2 T2V 720p'});
  } catch(e) { res.status(502).json({error:'Video request could not be submitted.'}); }
});
app.get('/api/video/status/:id', requireUser, userApiLimiter, requireWaveSpeed, async (req,res) => {
  if (!db) return res.status(503).json({error:'Video task ownership storage is not configured.'});
  try {
    const id=String(req.params.id||'');
    if(!/^[A-Za-z0-9_-]{4,160}$/.test(id)) return res.status(400).json({error:'Invalid task ID.'});
    const owned=await db.collection('users').doc(req.user.uid).collection('videoJobs').doc(id).get();
    if(!owned.exists)return res.status(404).json({error:'Video task not found for this account.'});
    const response=await fetch(`https://api.wavespeed.ai/api/v3/predictions/${encodeURIComponent(id)}/result`,{headers:{Authorization:`Bearer ${process.env.WAVESPEED_API_KEY}`}});
    const payload=await response.json();
    if(!response.ok)return res.status(502).json({error:'Could not retrieve video status.'});
    const data=payload.data||payload;
    if(data.status){await db.collection('users').doc(req.user.uid).collection('videoJobs').doc(id).set({status:data.status,outputs:data.outputs||[],error:data.error||null,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});}
    res.json({id:data.id,status:data.status,outputs:data.outputs||[],error:data.error||null});
  } catch(e){res.status(502).json({error:'Video status check failed.'});}
});

const activeVideoWorkers=new Set();
function providerClipPrompt(scene,style,orientation){
 return scene.prompt+' Visual style: '+style+'. '+(orientation==='landscape'?'16:9 landscape':'9:16 portrait')+'. Cinematic realistic video, natural motion, coherent lighting, no subtitles, no logos, no watermark.';
}
async function waitForWaveSpeed(id,jobRef,sceneIndex){
 for(let attempt=0;attempt<120;attempt++){
  const response=await fetch('https://api.wavespeed.ai/api/v3/predictions/'+encodeURIComponent(id)+'/result',{headers:{Authorization:'Bearer '+process.env.WAVESPEED_API_KEY}});
  const payload=await response.json();if(!response.ok)throw new Error(payload.message||'Video provider status request failed.');
  const data=payload.data||payload;
  await jobRef.update({currentScene:sceneIndex+1,providerStatus:data.status||'processing',updatedAt:admin.firestore.FieldValue.serverTimestamp()});
  if(['completed','succeeded','success'].includes(String(data.status).toLowerCase())){
   const url=Array.isArray(data.outputs)?(typeof data.outputs[0]==='string'?data.outputs[0]:data.outputs[0]?.url):data.output?.url;
   if(!url)throw new Error('Video provider completed without a downloadable video.');
   return url;
  }
  if(['failed','error','cancelled'].includes(String(data.status).toLowerCase()))throw new Error(data.error||'A video scene failed at the provider.');
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
 throw new Error('Video scene timed out while waiting for provider.');
}
async function submitClip(prompt,duration,orientation){
 const response=await fetch('https://api.wavespeed.ai/api/v3/wavespeed-ai/wan-2.2/t2v-720p-ultra-fast',{method:'POST',headers:{Authorization:'Bearer '+process.env.WAVESPEED_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({prompt,size:orientation==='landscape'?'1280*720':'720*1280',duration})});
 const payload=await response.json();if(!response.ok)throw new Error(payload.message||'WaveSpeed could not start a scene.');
 const data=payload.data||payload;if(!data.id)throw new Error('WaveSpeed did not return a scene task ID.');
 return data.id;
}
async function runLongVideoJob(uid,jobId){
 if(activeVideoWorkers.has(jobId))return;
 activeVideoWorkers.add(jobId);
 const userRef=db.collection('users').doc(uid),jobRef=userRef.collection('videoJobs').doc(jobId);
 let tempDir='';
 try{
  const snap=await jobRef.get();if(!snap.exists)return;
  const job=snap.data();if(['completed','failed'].includes(job.status))return;
  await jobRef.update({status:'processing',startedAt:admin.firestore.FieldValue.serverTimestamp()});
  tempDir=await fs.mkdtemp(path.join(os.tmpdir(),'deena-video-'));
  const sceneResponse=await openai.chat.completions.create({model:process.env.OPENAI_MODEL||'gpt-4o-mini',temperature:0.35,response_format:{type:'json_object'},messages:[
   {role:'system',content:'Convert the complete user script into an ordered JSON scene plan. Return {"scenes":[{"n":1,"narration":"...","prompt":"A self-contained visual prompt for this scene"}]}. Cover all important story beats in order, preserve character and location continuity, and do not add plot facts.'},
   {role:'user',content:'Requested final duration: '+job.targetSeconds+' seconds. Script:\n'+job.script}
  ]});
  let parsed;try{parsed=JSON.parse(sceneResponse.choices?.[0]?.message?.content||'{}')}catch{throw new Error('AI scene plan was not valid JSON.')}
  const scenes=(parsed.scenes||[]).filter(x=>typeof x.prompt==='string'&&x.prompt.trim()).slice(0,75);
  if(!scenes.length)throw new Error('No usable scenes were created from the script.');
  const clipCount=Math.floor(job.targetSeconds/5);
  if(clipCount<1)throw new Error('Minimum video duration with the current provider is 5 seconds.');
  const selected=Array.from({length:clipCount},(_,i)=>scenes[Math.min(scenes.length-1,Math.floor(i*scenes.length/clipCount))]);
  await jobRef.update({sceneCount:selected.length,completedScenes:0,scenePlan:selected.map((s,i)=>({n:i+1,narration:s.narration||'',prompt:s.prompt})),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
  const clipPaths=[];
  for(let i=0;i<selected.length;i++){
   const providerId=await submitClip(providerClipPrompt(selected[i],job.style,job.orientation),5,job.orientation);
   const url=await waitForWaveSpeed(providerId,jobRef,i);
   const response=await fetch(url);if(!response.ok)throw new Error('Could not download generated scene '+(i+1)+'.');
   const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length<1024)throw new Error('Generated scene '+(i+1)+' was empty or incomplete.');
   const clipPath=path.join(tempDir,'scene-'+String(i+1).padStart(3,'0')+'.mp4');
   await fs.writeFile(clipPath,bytes);clipPaths.push(clipPath);
   await jobRef.update({completedScenes:i+1,updatedAt:admin.firestore.FieldValue.serverTimestamp()});
  }
  const listPath=path.join(tempDir,'concat.txt');
  await fs.writeFile(listPath,clipPaths.map(p=>"file '"+p.replace(/'/g,"'\\''")+"'").join('\n'));
  const outputPath=path.join(tempDir,'final.mp4');
  await new Promise((resolve,reject)=>{
   const proc=spawn(ffmpegPath,['-y','-f','concat','-safe','0','-i',listPath,'-c','copy','-movflags','+faststart',outputPath],{stdio:['ignore','ignore','pipe']});
   let err='';proc.stderr.on('data',d=>{err+=d.toString()});proc.on('error',reject);proc.on('close',code=>code===0?resolve():reject(new Error('FFmpeg assembly failed: '+err.slice(-1000))));
  });
  const finalBytes=await fs.readFile(outputPath);if(!finalBytes.length)throw new Error('Final MP4 file is empty.');
  const bucket=admin.storage().bucket(process.env.FIREBASE_STORAGE_BUCKET),objectPath='users/'+uid+'/videos/'+jobId+'.mp4',file=bucket.file(objectPath),token=randomUUID();
  await file.save(finalBytes,{metadata:{contentType:'video/mp4',metadata:{firebaseStorageDownloadTokens:token,ownerUid:uid,jobId}}});
  const videoUrl='https://firebasestorage.googleapis.com/v0/b/'+bucket.name+'/o/'+encodeURIComponent(objectPath)+'?alt=media&token='+token;
  const actualSeconds=clipPaths.length*5,walletRef=userRef.collection('wallets').doc('video'),ledgerRef=userRef.collection('walletLedger').doc('video_'+jobId);
  await db.runTransaction(async tx=>{
   const [walletSnap,ledgerSnap]=await Promise.all([tx.get(walletRef),tx.get(ledgerRef)]);
   if(!ledgerSnap.exists){
    const wallet=walletSnap.data()||{},reserved=Number(job.reservedPoints)||actualSeconds,refund=Math.max(0,reserved-actualSeconds);
    tx.set(walletRef,{points:Math.max(0,Number(wallet.points)||0)+refund,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    tx.create(ledgerRef,{type:'usage',wallet:'video',amount:-actualSeconds,refund,jobId,createdAt:admin.firestore.FieldValue.serverTimestamp()});
   }
  });
  const project=await userRef.collection('projects').add({name:'AI Video '+new Date().toLocaleDateString('en-IN'),type:'video',prompt:job.script,script:job.script,videoUrl,status:'completed',createdAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
  await jobRef.update({status:'completed',videoUrl,projectId:project.id,actualSeconds,completedAt:admin.firestore.FieldValue.serverTimestamp()});
  await recordUsage(uid,{feature:'video',model:'wavespeed-ai/wan-2.2/t2v-720p-ultra-fast',units:actualSeconds,estimatedCostUsd:estimatedRates.videoPerClip*clipPaths.length,status:'success',metadata:{jobId}});
 }catch(error){
  console.error('Long video job failed:',jobId,error.message);
  try{
   const snap=await jobRef.get(),job=snap.data()||{},walletRef=userRef.collection('wallets').doc('video'),refundRef=userRef.collection('walletLedger').doc('video_refund_'+jobId);
   await db.runTransaction(async tx=>{
    const [wallet,refund]=await Promise.all([tx.get(walletRef),tx.get(refundRef)]);
    if(!refund.exists){tx.set(walletRef,{points:Math.max(0,Number(wallet.data()?.points)||0)+(Number(job.reservedPoints)||0),updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});tx.create(refundRef,{type:'refund',wallet:'video',amount:Number(job.reservedPoints)||0,jobId,createdAt:admin.firestore.FieldValue.serverTimestamp()});}
   });
   await jobRef.update({status:'failed',error:error.message.slice(0,500),failedAt:admin.firestore.FieldValue.serverTimestamp()});
  }catch(refundError){console.error('Video wallet refund failed:',refundError.message);await jobRef.set({status:'refund_pending',error:error.message.slice(0,500)},{merge:true});}
 }finally{if(tempDir)await fs.rm(tempDir,{recursive:true,force:true}).catch(()=>{});activeVideoWorkers.delete(jobId);}
}
app.post('/api/video/jobs',requireUser,userApiLimiter,expensiveUserLimiter,requireWaveSpeed,requireOpenAI,async(req,res)=>{
 try{
  if(!db||!process.env.FIREBASE_STORAGE_BUCKET||!ffmpegPath)return res.status(503).json({error:'Long-video processing requires Firebase Storage and FFmpeg to be configured.'});
  const script=String(req.body?.script||'').trim(),requested=Math.floor(Number(req.body?.durationSeconds)),orientation=req.body?.orientation==='landscape'?'landscape':'portrait',style=String(req.body?.style||'cinematic').slice(0,80);
  if(script.length<30||script.length>30000)return res.status(400).json({error:'पूरी स्क्रिप्ट 30 से 30,000 अक्षरों के बीच होनी चाहिए।'});
  if(!Number.isInteger(requested)||requested<5||requested>600)return res.status(400).json({error:'वीडियो अवधि 5 से 600 सेकंड के बीच रखें।'});
  const actual=Math.floor(requested/5)*5,userRef=db.collection('users').doc(req.user.uid),walletRef=userRef.collection('wallets').doc('video'),jobRef=userRef.collection('videoJobs').doc();
  if(actual<5)return res.status(400).json({error:'कम से कम 5 सेकंड चुनें।'});
  await db.runTransaction(async tx=>{
   const wallet=await tx.get(walletRef),points=Math.max(0,Number(wallet.data()?.points)||0);
   if(points<actual)throw new Error('NOT_ENOUGH_VIDEO_POINTS');
   tx.set(walletRef,{points:points-actual,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
   tx.create(userRef.collection('walletLedger').doc('video_reserve_'+jobRef.id),{type:'reservation',wallet:'video',amount:-actual,jobId:jobRef.id,createdAt:admin.firestore.FieldValue.serverTimestamp()});
   tx.create(jobRef,{script,targetSeconds:actual,requestedSeconds:requested,reservedPoints:actual,orientation,style,status:'queued',completedScenes:0,createdAt:admin.firestore.FieldValue.serverTimestamp()});
  });
  res.status(202).json({id:jobRef.id,status:'queued',reservedSeconds:actual,message:'आपकी स्क्रिप्ट कतार में लग गई है। सभी सीन अपने-आप बनेंगे और एक MP4 में जुड़ेंगे।'});
  setImmediate(()=>runLongVideoJob(req.user.uid,jobRef.id));
 }catch(error){if(error.message==='NOT_ENOUGH_VIDEO_POINTS')return res.status(402).json({error:'आपके पास पर्याप्त Video Points नहीं हैं। पहले वीडियो पॉइंट खरीदें।'});console.error('Create long video job failed:',error.message);res.status(500).json({error:'Video job could not be started.'});}
});
app.get('/api/video/jobs/:id',requireUser,userApiLimiter,async(req,res)=>{
 try{
  const ref=db.collection('users').doc(req.user.uid).collection('videoJobs').doc(String(req.params.id||'')),snap=await ref.get();
  if(!snap.exists)return res.status(404).json({error:'Video job not found.'});
  const d=snap.data();res.json({id:snap.id,status:d.status,sceneCount:d.sceneCount||0,completedScenes:d.completedScenes||0,targetSeconds:d.targetSeconds,actualSeconds:d.actualSeconds||0,videoUrl:d.videoUrl||'',error:d.error||null});
 }catch(error){firestoreError(res,error,'Read video job');}
});


/* Manual admin controls are intentionally separate from payment processing.
   Only UIDs listed in ADMIN_UIDS can grant credits or activate a complimentary subscription. */
app.get('/api/subscription/me', requireUser, userApiLimiter, async (req,res) => {
  if(!db)return res.status(503).json({error:'Subscription database is not configured.'});
  try{
    const snap=await db.collection('users').doc(req.user.uid).collection('subscriptions').orderBy('createdAt','desc').limit(50).get();
    const now=Date.now();
    const subscriptions=snap.docs.map(d=>{
      const x=d.data(),end=x.endsAt?.toDate?.()?.toISOString?.()||null;
      return {id:d.id,planName:x.planName||'Subscription',status:x.status||'unknown',startsAt:x.startsAt?.toDate?.()?.toISOString?.()||null,endsAt:end,active:x.status==='active'&&(!end||new Date(end).getTime()>now),source:x.source||'unknown'};
    });
    res.json({subscriptions,activeSubscription:subscriptions.find(x=>x.active)||null});
  }catch(error){firestoreError(res,error,'Read user subscriptions');}
});
app.post('/api/admin/wallet-adjust', requireUser, userApiLimiter, requireAdmin, async (req,res) => {
  if(!db)return res.status(503).json({error:'Firebase database is not configured.'});
  try{
    const uid=String(req.body?.uid||'').trim(),wallet=String(req.body?.wallet||''),amount=Number(req.body?.amount),reason=String(req.body?.reason||'').trim().slice(0,240);
    if(!/^[A-Za-z0-9_-]{10,128}$/.test(uid))return res.status(400).json({error:'Valid Firebase user UID is required.'});
    if(!['video','design'].includes(wallet))return res.status(400).json({error:'Wallet must be video or design.'});
    if(!Number.isSafeInteger(amount)||amount===0||Math.abs(amount)>100000)return res.status(400).json({error:'Amount must be a non-zero whole number up to 100000.'});
    if(!reason)return res.status(400).json({error:'Please enter an audit reason.'});
    const userRef=db.collection('users').doc(uid),walletRef=userRef.collection('wallets').doc(wallet),ledgerRef=userRef.collection('walletLedger').doc('admin_'+randomUUID());
    let balance=0;
    await db.runTransaction(async tx=>{
      const snap=await tx.get(walletRef),data=snap.data()||{},field=wallet==='video'?'points':'credits';
      balance=Math.max(0,Number(data[field])||0)+amount;
      if(balance<0)throw new Error('WALLET_BALANCE_CANNOT_BE_NEGATIVE');
      tx.set(walletRef,{[field]:balance,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.create(ledgerRef,{type:amount>0?'admin_grant':'admin_adjustment',wallet,amount,reason,adminUid:req.user.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    });
    await db.collection('adminAudit').add({action:'wallet_adjust',targetUid:uid,wallet,amount,reason,adminUid:req.user.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    res.json({ok:true,uid,wallet,balance});
  }catch(error){if(error.message==='WALLET_BALANCE_CANNOT_BE_NEGATIVE')return res.status(409).json({error:'Wallet balance cannot become negative.'});firestoreError(res,error,'Admin wallet adjustment');}
});
app.post('/api/admin/subscriptions/manual', requireUser, userApiLimiter, requireAdmin, async (req,res) => {
  if(!db)return res.status(503).json({error:'Firebase database is not configured.'});
  try{
    const uid=String(req.body?.uid||'').trim(),planName=String(req.body?.planName||'').trim().slice(0,100),days=Number(req.body?.days),videoPoints=Number(req.body?.videoPoints||0),designCredits=Number(req.body?.designCredits||0),reason=String(req.body?.reason||'').trim().slice(0,240);
    if(!/^[A-Za-z0-9_-]{10,128}$/.test(uid))return res.status(400).json({error:'Valid Firebase user UID is required.'});
    if(!planName||!Number.isInteger(days)||days<1||days>3650)return res.status(400).json({error:'Plan name and duration (1–3650 days) are required.'});
    if(!Number.isSafeInteger(videoPoints)||videoPoints<0||videoPoints>100000||!Number.isSafeInteger(designCredits)||designCredits<0||designCredits>100000)return res.status(400).json({error:'Wallet allowances must be whole numbers from 0 to 100000.'});
    if(!reason)return res.status(400).json({error:'Please enter an audit reason.'});
    const userRef=db.collection('users').doc(uid),subRef=userRef.collection('subscriptions').doc('manual_'+randomUUID()),now=Date.now(),endsAt=new Date(now+days*86400000);
    await db.runTransaction(async tx=>{
      const [userSnap,videoSnap,designSnap]=await Promise.all([tx.get(userRef),tx.get(userRef.collection('wallets').doc('video')),tx.get(userRef.collection('wallets').doc('design'))]);
      if(!userSnap.exists)throw new Error('TARGET_USER_NOT_FOUND');
      if(videoPoints)tx.set(userRef.collection('wallets').doc('video'),{points:Math.max(0,Number(videoSnap.data()?.points)||0)+videoPoints,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      if(designCredits)tx.set(userRef.collection('wallets').doc('design'),{credits:Math.max(0,Number(designSnap.data()?.credits)||0)+designCredits,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.create(subRef,{planName,status:'active',source:'admin_manual',startsAt:admin.firestore.FieldValue.serverTimestamp(),endsAt:admin.firestore.Timestamp.fromDate(endsAt),durationDays:days,videoPoints,designCredits,reason,createdBy:req.user.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
      if(videoPoints)tx.create(userRef.collection('walletLedger').doc('admin_sub_video_'+subRef.id),{type:'admin_grant',wallet:'video',amount:videoPoints,reason:'Subscription '+planName,subscriptionId:subRef.id,adminUid:req.user.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
      if(designCredits)tx.create(userRef.collection('walletLedger').doc('admin_sub_design_'+subRef.id),{type:'admin_grant',wallet:'design',amount:designCredits,reason:'Subscription '+planName,subscriptionId:subRef.id,adminUid:req.user.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    });
    await db.collection('adminAudit').add({action:'manual_subscription',targetUid:uid,subscriptionId:subRef.id,planName,days,videoPoints,designCredits,reason,adminUid:req.user.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
    res.status(201).json({ok:true,subscriptionId:subRef.id,planName,endsAt:endsAt.toISOString()});
  }catch(error){if(error.message==='TARGET_USER_NOT_FOUND')return res.status(404).json({error:'Target user was not found.'});firestoreError(res,error,'Admin manual subscription');}
});

app.get('/api/admin/dashboard', requireUser, userApiLimiter, requireAdmin, async (req,res) => {
  if(!db)return res.status(503).json({error:'Firebase database is not configured.'});
  try {
    const usersSnap=await db.collection('users').get();
    const users=usersSnap.docs.map(doc=>({uid:doc.id,...doc.data()}));
    const subscriptionSnaps=await Promise.all(users.map(u=>db.collection('users').doc(u.uid).collection('subscriptions').get()));
    const paymentSnaps=await Promise.all(users.map(u=>db.collection('users').doc(u.uid).collection('payments').get()));
    const usageSnaps=await Promise.all(users.map(u=>db.collection('users').doc(u.uid).collection('usage').get()));
    const subscriptions=subscriptionSnaps.flatMap((snap,i)=>snap.docs.map(d=>({id:d.id,uid:users[i].uid,email:users[i].email||'',...d.data()})));
    const payments=paymentSnaps.flatMap((snap,i)=>snap.docs.map(d=>({id:d.id,uid:users[i].uid,email:users[i].email||'',...d.data()})));
    const usage=usageSnaps.flatMap((snap,i)=>snap.docs.map(d=>({id:d.id,uid:users[i].uid,email:users[i].email||'',...d.data()})));
    const paid=payments.filter(p=>['paid','captured','success','completed'].includes(String(p.status||'').toLowerCase()));
    const revenuePaise=paid.reduce((sum,p)=>sum+(Number(p.amountPaise)||Math.round((Number(p.amount)||0)*100)),0);
    const activeSubscriptions=subscriptions.filter(x=>['active','trialing'].includes(String(x.status||'').toLowerCase()));
    const estimatedCostUsd=usage.reduce((sum,x)=>sum+(Number(x.estimatedCostUsd)||0),0);
    const recent=(items)=>items.sort((a,b)=>((b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0))).slice(0,100).map(x=>({...x,createdAt:x.createdAt?.toDate?.()?.toISOString?.()||null}));
    res.json({
      customers:users.length,activeSubscriptions:activeSubscriptions.length,subscriptionRecords:subscriptions.length,
      successfulPayments:paid.length,revenueInr:revenuePaise/100,estimatedApiCostUsd:estimatedCostUsd,
      usageRequests:usage.length,
      customersHistory:recent(users.map(u=>({...u,createdAt:u.createdAt}))),
      subscriptionsHistory:recent(subscriptions),paymentsHistory:recent(payments),usageHistory:recent(usage),
      note:'Revenue includes only payment records with paid/captured/success/completed status. Add payment records only from verified gateway webhooks.'
    });
  } catch(error){firestoreError(res,error,'Admin dashboard');}
});
app.get('/api/usage', requireUser, userApiLimiter, async (req,res) => {
  if(!db)return res.status(503).json({error:'Usage tracking database is not configured.'});
  try {
    const snap=await db.collection('users').doc(req.user.uid).collection('usage').orderBy('createdAt','desc').limit(500).get();
    const entries=snap.docs.map(d=>d.data());
    const totals=entries.reduce((out,item)=>{const key=String(item.feature||'other');out[key]??={requests:0,units:0,estimatedCostUsd:0};out[key].requests++;out[key].units+=Number(item.units)||0;out[key].estimatedCostUsd+=Number(item.estimatedCostUsd)||0;return out;},{});
    res.json({entries:entries.slice(0,100),totals,estimatedCostUsd:Object.values(totals).reduce((n,x)=>n+x.estimatedCostUsd,0),note:'Costs are estimates based on Render environment rates, not provider invoices.'});
  } catch(error){firestoreError(res,error,'Read usage');}
});
app.get('/api/projects', requireUser, userApiLimiter, async (req,res) => {
  if (!db) return res.status(503).json({error:'Firebase database is not configured'});
  try {
    const snap=await db.collection('users').doc(req.user.uid).collection('projects').orderBy('createdAt','desc').limit(100).get();
    res.json({projects:snap.docs.map(d=>({id:d.id,...d.data()}))});
  } catch (error) { firestoreError(res,error,'List projects'); }
});
app.post('/api/projects', requireUser, userApiLimiter, async (req,res) => {
  if (!db) return res.status(503).json({error:'Firebase database is not configured'});
  try {
    const {name='',type='video',prompt='',script='',videoUrl='',status='draft'}=req.body||{};
    if(typeof prompt!=='string'||typeof script!=='string'||prompt.length>12000||script.length>30000) return res.status(400).json({error:'Project content is too large or invalid.'});
    const ref=await db.collection('users').doc(req.user.uid).collection('projects').add({
      name:String(name).slice(0,120),type:String(type).slice(0,40),prompt,script,
      videoUrl:typeof videoUrl==='string'&&/^https:\/\//i.test(videoUrl)?videoUrl:'',
      status:String(status).slice(0,40),createdAt:admin.firestore.FieldValue.serverTimestamp(),
      updatedAt:admin.firestore.FieldValue.serverTimestamp()
    });
    res.status(201).json({id:ref.id});
  } catch (error) { firestoreError(res,error,'Save project'); }
});
app.put('/api/projects/:id', requireUser, userApiLimiter, async (req,res) => {
  if (!db) return res.status(503).json({error:'Firebase database is not configured'});
  const id=String(req.params.id||'');
  if(!/^[A-Za-z0-9_-]{8,160}$/.test(id)) return res.status(400).json({error:'Invalid project ID.'});
  const {name,prompt,script,status}=req.body||{};
  const patch={updatedAt:admin.firestore.FieldValue.serverTimestamp()};
  if(name!==undefined){if(typeof name!=='string'||name.length>120)return res.status(400).json({error:'Project name is invalid.'});patch.name=name.trim();}
  if(prompt!==undefined){if(typeof prompt!=='string'||prompt.length>12000)return res.status(400).json({error:'Project prompt is invalid.'});patch.prompt=prompt;}
  if(script!==undefined){if(typeof script!=='string'||script.length>30000)return res.status(400).json({error:'Project script is invalid.'});patch.script=script;}
  if(status!==undefined){if(typeof status!=='string'||status.length>40)return res.status(400).json({error:'Project status is invalid.'});patch.status=status;}
  try {
    const ref=db.collection('users').doc(req.user.uid).collection('projects').doc(id);
    const doc=await ref.get(); if(!doc.exists)return res.status(404).json({error:'Project not found.'});
    await ref.update(patch); res.json({ok:true});
  } catch (error) { firestoreError(res,error,'Update project'); }
});
app.delete('/api/projects/:id', requireUser, userApiLimiter, async (req,res) => {
  if (!db) return res.status(503).json({error:'Firebase database is not configured'});
  const id=String(req.params.id||'');
  if(!/^[A-Za-z0-9_-]{8,160}$/.test(id)) return res.status(400).json({error:'Invalid project ID.'});
  try {
    const ref=db.collection('users').doc(req.user.uid).collection('projects').doc(id);
    const doc=await ref.get(); if(!doc.exists)return res.status(404).json({error:'Project not found.'});
    await ref.delete(); res.json({ok:true});
  } catch (error) { firestoreError(res,error,'Delete project'); }
});
app.use(express.static(path.join(__dirname,'..','public')));
app.get('*',(req,res,next)=>{if(req.path.startsWith('/api/'))return next();res.sendFile(path.join(__dirname,'..','public','index.html'));});
app.use((err,_req,res,_next)=>{ console.error(err); res.status(500).json({error:'Internal server error'}); });
app.listen(port,()=>console.log(`Deena Studio API listening on ${port}`));
