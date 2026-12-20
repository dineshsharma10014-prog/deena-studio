import {registerWithEmail,loginWithEmail,loginWithGoogle,googleRedirectReady,observeAuth,logout,resetPassword} from "./firebase-client.js";
const $=id=>document.getElementById(id);let mode="login",user=null,lastScript="";
function msg(id,text){const el=$(id);if(el)el.textContent=text}
function friendlyError(error){const code=String(error?.code||"");const s=String(error?.message||error||"");const authErrors={"auth/invalid-email":"ईमेल का फॉर्मेट सही नहीं है।","auth/user-not-found":"इस ईमेल से अकाउंट नहीं मिला। पहले नया अकाउंट बनाएं।","auth/wrong-password":"पासवर्ड सही नहीं है।","auth/invalid-credential":"ईमेल या पासवर्ड सही नहीं है।","auth/email-already-in-use":"इस ईमेल से पहले से अकाउंट बना हुआ है। Login करें।","auth/weak-password":"पासवर्ड कम से कम 6 अक्षरों का रखें।","auth/too-many-requests":"कई बार कोशिश हो चुकी है। कुछ समय बाद दोबारा प्रयास करें।","auth/network-request-failed":"इंटरनेट कनेक्शन जाँचें और दोबारा प्रयास करें।","auth/popup-closed-by-user":"Google Login विंडो बंद हो गई। दोबारा कोशिश करें।","auth/unauthorized-domain":"यह वेबसाइट Firebase में Authorized Domains में जोड़नी होगी।","auth/operation-not-allowed":"Firebase Console में यह Login तरीका चालू करें।","auth/user-disabled":"यह अकाउंट बंद है। सहायता से संपर्क करें।","auth/missing-email":"कृपया ईमेल लिखें।"};if(authErrors[code])return authErrors[code];if(!navigator.onLine)return "इंटरनेट कनेक्शन नहीं है। इंटरनेट चालू करके दोबारा कोशिश करें।";if(/permission-denied|Missing or insufficient permissions/i.test(s))return "Firebase Firestore अनुमति नहीं मिली। Firestore Rules और Firebase कनेक्शन जाँचें।";if(/Failed to fetch|NetworkError|Load failed/i.test(s))return "सर्वर से कनेक्शन नहीं हो पाया। कुछ देर बाद दोबारा कोशिश करें।";if(/401|Invalid or expired|Firebase sign-in required/i.test(s))return "आपका Login समाप्त हो गया है। कृपया दोबारा Login करें।";if(/403/i.test(s))return "इस काम की अनुमति नहीं मिली। Firebase सेटिंग जाँचें।";if(/429|rate limit/i.test(s))return "अभी बहुत अधिक अनुरोध हैं। एक मिनट बाद कोशिश करें।";if(/API key|api key|billing|quota|insufficient_quota/i.test(s))return "AI सेवा की API Key, अनुमति या बिलिंग सेटिंग जाँचनी होगी।";return s||"कुछ गड़बड़ हुई। कृपया दोबारा कोशिश करें।"}
function setMode(next){mode=next;$("loginTab").classList.toggle("active",mode==="login");$("registerTab").classList.toggle("active",mode==="register");$("nameWrap").classList.toggle("hidden",mode!=="register");$("authSubmit").textContent=mode==="login"?"Login":"अकाउंट बनाएं"}
$("loginTab").onclick=()=>setMode("login");$("registerTab").onclick=()=>setMode("register");
$("authForm").onsubmit=async e=>{e.preventDefault();$("authSubmit").disabled=true;msg("authMessage","कृपया प्रतीक्षा करें…");try{if(mode==="register")await registerWithEmail($("email").value,$("password").value,$("name").value);else await loginWithEmail($("email").value,$("password").value);msg("authMessage","Login सफल है। आपका अकाउंट तैयार है।");}catch(err){msg("authMessage",friendlyError(err))}finally{$("authSubmit").disabled=false}};
$("googleBtn").onclick=async()=>{$("googleBtn").disabled=true;msg("authMessage","Google Login खोला जा रहा है…");try{await loginWithGoogle();msg("authMessage","Google Login के लिए आगे बढ़ें…")}catch(e){msg("authMessage",friendlyError(e))}finally{$("googleBtn").disabled=false}};
$("resetPasswordBtn").onclick=async()=>{$("resetPasswordBtn").disabled=true;try{await resetPassword($("email").value);msg("authMessage","यदि इस ईमेल से अकाउंट मौजूद है, तो पासवर्ड रीसेट लिंक भेज दिया जाएगा। Inbox और Spam दोनों जाँचें।")}catch(e){msg("authMessage",friendlyError(e))}finally{$("resetPasswordBtn").disabled=false}};
$("logoutBtn").onclick=()=>logout();
googleRedirectReady.catch(error=>msg("authMessage",friendlyError(error)));
observeAuth(async current=>{user=current;if(user)await loadVoiceOptions();$("authPanel").classList.toggle("hidden",!!user);$("workspace").classList.toggle("hidden",!user);$("logoutBtn").classList.toggle("hidden",!user);$("authState").textContent=user?(user.displayName||user.email):"Sign in required";if(user){await loadProjects();await loadUsage();await loadAdminDashboard();await loadWallet()}});
async function token(){if(!user)throw Error("पहले login करें");return user.getIdToken()}
async function loadWallet(){
 try{
  const data=await api("/api/wallets",undefined,"GET");
  const points=Number(data.videoPoints||0);
  $("walletPoints").textContent=points.toLocaleString("en-IN")+" पॉइंट";
  $("videoCapacity").textContent="अधिकतम "+Math.floor(points)+" सेकंड";
  if($("designWalletMessage"))$("designWalletMessage").textContent="आपके बचे हुए Shopkeeper डिजाइन क्रेडिट: "+Number(data.designCredits||0);
  if($("subscriptionStatus")){
   try{
    const sub=await api("/api/subscription/me",undefined,"GET");
    const active=sub.activeSubscription;
    $("subscriptionStatus").textContent=active
     ? "सक्रिय प्लान: "+active.planName+" · समाप्ति: "+(active.endsAt?new Date(active.endsAt).toLocaleDateString("en-IN"):"तय नहीं")+" · स्रोत: "+(active.source==="admin_manual"?"Admin द्वारा दिया गया":"रिकॉर्ड में दर्ज")
     : "अभी आपके खाते में कोई सक्रिय subscription नहीं है।";
   }catch(subscriptionError){$("subscriptionStatus").textContent="Subscription स्थिति उपलब्ध नहीं: "+friendlyError(subscriptionError);}
  }
  return points;
 }catch(e){
  $("walletPoints").textContent="उपलब्ध नहीं";
  msg("walletMessage",friendlyError(e));
  if($("designWalletMessage"))$("designWalletMessage").textContent=friendlyError(e);
  if($("subscriptionStatus"))$("subscriptionStatus").textContent="Subscription स्थिति लोड नहीं हो सकी।";
  return 0;
 }
}
$("checkVideoPoints").onclick=async()=>{
 const requestedSeconds=Number($("requestedVideoSeconds").value);
 if(!Number.isInteger(requestedSeconds)||requestedSeconds<1||requestedSeconds>600){msg("walletMessage","1 से 600 सेकंड के बीच अवधि चुनें।");return;}
 $("checkVideoPoints").disabled=true;msg("walletMessage","आपके पॉइंट जाँचे जा रहे हैं…");
 try{const data=await api("/api/video/quote",{requestedSeconds});$("walletPoints").textContent=data.balance+" पॉइंट";$("videoCapacity").textContent="बन सकेंगे "+data.allowedSeconds+" सेकंड";msg("walletMessage",data.allowedSeconds>0?(data.limitedByBalance?"आपके पॉइंट के अनुसार वीडियो "+data.allowedSeconds+" सेकंड तक सीमित होगी।":"आपके पॉइंट पर्याप्त हैं।"):"आपके पास पॉइंट नहीं हैं। पहले रिचार्ज करें।");}
 catch(e){msg("walletMessage",friendlyError(e));}
 finally{$("checkVideoPoints").disabled=false;}
};

async function api(path,body,method="POST"){const t=await token();let r;try{r=await fetch(path,{method,headers:{"Content-Type":"application/json",Authorization:"Bearer "+t},...(body===undefined?{}:{body:JSON.stringify(body)})});}catch(e){throw Error(friendlyError(e))}let data={};try{data=await r.json()}catch{}if(!r.ok)throw Error(friendlyError(data.error||("Server error "+r.status)));return data}
$("generateBtn").onclick=async()=>{const prompt=$("prompt").value.trim();if(prompt.length<5){msg("scriptMessage","कम से कम 5 अक्षर का विषय लिखें।");return}$("generateBtn").disabled=true;msg("scriptMessage","AI स्क्रिप्ट तैयार कर रहा है…");$("scriptOutput").textContent="";try{const d=await api("/api/script/generate",{prompt,language:$("language").value,style:$("style").value,duration:$("duration").value});lastScript=d.script;$("scriptOutput").textContent=lastScript;$("copyScript").classList.remove("hidden");$("saveScript").classList.remove("hidden");msg("scriptMessage","स्क्रिप्ट तैयार है।")}catch(e){msg("scriptMessage",friendlyError(e))}finally{$("generateBtn").disabled=false}};
$("copyScript").onclick=async()=>{await navigator.clipboard.writeText(lastScript);msg("scriptMessage","कॉपी हो गई।")};
$("saveScript").onclick=async()=>{try{await api("/api/projects",{name:$("prompt").value.slice(0,80),type:"script",prompt:$("prompt").value,script:lastScript});msg("scriptMessage","प्रोजेक्ट सेव हो गया।");await loadProjects()}catch(e){msg("scriptMessage",e.message)}};
async function loadVoiceOptions(){
 const languageCode=$("voiceLanguage").value;const select=$("voiceName");select.innerHTML='<option value="">Voice लोड हो रही हैं…</option>';
 try{const t=await token();const response=await fetch("/api/voice/voices?languageCode="+encodeURIComponent(languageCode),{headers:{Authorization:"Bearer "+t}});const data=await response.json();if(!response.ok)throw Error(data.error||"Voice list unavailable");select.innerHTML="";(data.voices||[]).forEach(v=>{const option=document.createElement("option");option.value=v.name;option.textContent=v.name+" · "+v.ssmlGender;select.appendChild(option)});if(!select.options.length)select.innerHTML='<option value="">इस भाषा में Voice उपलब्ध नहीं</option>';msg("voiceMessage",select.options.length?"इस भाषा की उपलब्ध Voices लोड हो गई हैं।":"इस भाषा में Voice उपलब्ध नहीं है।");}
 catch(e){select.innerHTML='<option value="">Voice लोड नहीं हुई</option>';msg("voiceMessage",friendlyError(e));}
}
$("voiceLanguage").addEventListener("change",loadVoiceOptions);
$("voiceBtn").onclick=async()=>{const text=$("voiceText").value.trim();const languageCode=$("voiceLanguage").value;const voiceName=$("voiceName").value;if(!text){msg("voiceMessage","पहले टेक्स्ट लिखें।");return}if(!voiceName){msg("voiceMessage","पहले उपलब्ध Voice चुनें।");return}$("voiceBtn").disabled=true;msg("voiceMessage","वॉइस बन रही है और Project में सेव हो रही है…");try{const d=await api("/api/voice/synthesize",{text,languageCode,voiceName});$("audioPlayer").src=d.audioUrl;$("audioPlayer").classList.remove("hidden");msg("voiceMessage","Audio तैयार है और My Projects में स्थायी रूप से सेव हो गया है।");await loadProjects()}catch(e){msg("voiceMessage",friendlyError(e))}finally{$("voiceBtn").disabled=false}};


let businessScript="",storyScript="";
$("bizGenerate").onclick=async()=>{const name=$("bizName").value.trim(),product=$("bizProduct").value.trim();if(!name||!product){msg("bizMessage","दुकान का नाम और प्रोडक्ट / सर्विस की जानकारी भरें।");return}const prompt="एक प्रभावशाली, सच्चा और ग्राहक-केंद्रित विज्ञापन तैयार करें। दुकान/बिजनेस: "+name+". श्रेणी: "+$("bizCategory").value+". भाषा: "+$("bizLanguage").value+". प्रोडक्ट/सर्विस: "+product+". कीमत/ऑफर: "+$("bizOffer").value+". संपर्क: "+$("bizContact").value+". अवधि: "+$("bizDuration").value+". आउटपुट में आकर्षक शुरुआत, बोलने योग्य voice-over narration, scene-by-scene visual prompts, स्क्रीन पर दिखने वाला टेक्स्ट और स्पष्ट CTA दें। कोई झूठा दावा या मनगढ़ंत ऑफर न जोड़ें.";const b=$("bizGenerate");b.disabled=true;msg("bizMessage","आपका विज्ञापन तैयार हो रहा है…");try{const d=await api("/api/script/generate",{prompt,language:$("bizLanguage").value,style:"business advertisement",duration:$("bizDuration").value});businessScript=d.script;$("bizOutput").textContent=businessScript;$("bizCopy").classList.remove("hidden");$("bizUseVideo").classList.remove("hidden");msg("bizMessage","विज्ञापन स्क्रिप्ट और सीन प्लान तैयार हैं।")}catch(e){msg("bizMessage",friendlyError(e))}finally{b.disabled=false}};
$("bizCopy").onclick=async()=>{await navigator.clipboard.writeText(businessScript);msg("bizMessage","विज्ञापन कॉपी हो गया।")};
$("bizUseVideo").onclick=()=>{$("videoPrompt").value=businessScript;document.getElementById("videoPrompt").scrollIntoView({behavior:"smooth",block:"center"});msg("videoMessage","विज्ञापन स्क्रिप्ट वीडियो स्टूडियो में भेज दी गई।")};
$("storyGenerate").onclick=async()=>{const idea=$("storyIdea").value.trim();if(idea.length<5){msg("storyMessage","कहानी का विचार कम से कम 5 अक्षरों में लिखें।");return}const prompt="एक मौलिक "+$("storyType").value+" तैयार करें। विचार/कहानी: "+idea+". भाषा: "+$("storyLanguage").value+". अवधि: "+$("storyDuration").value+". सीन-दर-सीन वीडियो स्क्रिप्ट दें जिसमें हर सीन का दृश्य, पात्र, कैमरा निर्देश, narration/संवाद, voice-over और transition शामिल हो। शुरुआत में hook और अंत में संतोषजनक ending दें।";const b=$("storyGenerate");b.disabled=true;msg("storyMessage","कहानी के सीन तैयार हो रहे हैं…");try{const d=await api("/api/script/generate",{prompt,language:$("storyLanguage").value,style:"storytelling storyboard",duration:$("storyDuration").value});storyScript=d.script;$("storyOutput").textContent=storyScript;$("storyCopy").classList.remove("hidden");$("storyUseVideo").classList.remove("hidden");msg("storyMessage","कहानी की वीडियो स्क्रिप्ट तैयार है।")}catch(e){msg("storyMessage",friendlyError(e))}finally{b.disabled=false}};
$("storyCopy").onclick=async()=>{await navigator.clipboard.writeText(storyScript);msg("storyMessage","कहानी कॉपी हो गई।")};
$("storyUseVideo").onclick=()=>{$("videoPrompt").value=storyScript;document.getElementById("videoPrompt").scrollIntoView({behavior:"smooth",block:"center"});msg("videoMessage","कहानी वीडियो स्टूडियो में भेज दी गई।")};

async function loadProjects(){try{const data=await api("/api/projects",undefined,"GET");const p=data.projects||[];$("projects").innerHTML=p.length?p.map(x=>'<div class="project" data-project-id="'+escapeHtml(x.id)+'"><b>'+escapeHtml(x.name||x.type||"Project")+'</b><div class="message">'+escapeHtml(x.type||"project")+' · '+escapeHtml(x.status||"saved")+'</div>'+(x.script?'<details><summary>स्क्रिप्ट देखें</summary><pre class="output">'+escapeHtml(x.script)+'</pre></details>':"")+(x.prompt?'<details><summary>विवरण देखें</summary><pre class="output">'+escapeHtml(x.prompt)+'</pre></details>':"")+(x.audioUrl?'<audio controls preload="none" src="'+escapeHtml(x.audioUrl)+'" style="width:100%"></audio><a class="poster-download" href="'+escapeHtml(x.audioUrl)+'" download>Audio डाउनलोड करें</a>':"")+(x.videoUrl?'<a class="poster-download" href="'+escapeHtml(x.videoUrl)+'" target="_blank" rel="noopener">वीडियो खोलें / डाउनलोड करें</a>':"")+'<div class="actions"><button class="secondary project-edit" type="button">Edit</button><button class="secondary project-delete" type="button">Delete</button></div></div>').join(""):"अभी कोई प्रोजेक्ट नहीं।"}catch(e){$("projects").textContent=friendlyError(e)}}
$("projects").addEventListener("click",async e=>{const card=e.target.closest("[data-project-id]");if(!card)return;const id=card.dataset.projectId;try{if(e.target.closest(".project-delete")){if(!confirm("क्या आप यह प्रोजेक्ट स्थायी रूप से Delete करना चाहते हैं?"))return;await api("/api/projects/"+encodeURIComponent(id),undefined,"DELETE");await loadProjects();return;}if(e.target.closest(".project-edit")){const title=card.querySelector("b")?.textContent||"";const detail=card.querySelectorAll("details pre");const currentPrompt=detail[1]?.textContent||"";const currentScript=detail[0]?.textContent||"";const name=prompt("प्रोजेक्ट का नाम बदलें:",title);if(name===null)return;const projectPrompt=prompt("प्रोजेक्ट का विषय/Prompt एडिट करें:",currentPrompt);if(projectPrompt===null)return;const script=prompt("स्क्रिप्ट/कंटेंट एडिट करें:",currentScript);if(script===null)return;await api("/api/projects/"+encodeURIComponent(id),{name,prompt:projectPrompt,script},"PUT");await loadProjects();}}catch(err){alert(friendlyError(err));}});
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function adminDate(value){if(!value)return "—";const d=new Date(value);return Number.isNaN(d.getTime())?"—":d.toLocaleString("en-IN");}
function adminRows(target,items,kind){
 const el=$(target);if(!el)return;
 if(!items?.length){el.textContent="अभी कोई रिकॉर्ड नहीं है।";return;}
 el.textContent=items.slice(0,100).map(x=>{
  const who=x.email||x.uid||"—",date=adminDate(x.createdAt);
  if(kind==="customer")return date+" · "+(x.name||"नाम नहीं")+" · "+who;
  if(kind==="subscription")return date+" · "+who+" · "+(x.planName||x.plan||"Plan") +" · "+(x.status||"unknown");
  if(kind==="payment")return date+" · "+who+" · ₹"+(Number(x.amount)||Number(x.amountPaise||0)/100).toFixed(2)+" · "+(x.status||"unknown")+" · "+(x.paymentId||x.gatewayPaymentId||x.id);
  return date+" · "+who+" · "+(x.feature||"API")+" · "+(x.units||0)+" units · $"+Number(x.estimatedCostUsd||0).toFixed(4)+" · "+(x.status||"success");
 }).join("\\n");
}
async function loadAdminDashboard(){
 try{
  const d=await api("/api/admin/dashboard",undefined,"GET");
  $("adminPanel").classList.remove("hidden");
  $("adminCustomers").textContent=d.customers??0;
  $("adminSubs").textContent=d.activeSubscriptions??0;
  $("adminPayments").textContent=d.successfulPayments??0;
  $("adminRevenue").textContent="₹"+Number(d.revenueInr||0).toLocaleString("en-IN",{maximumFractionDigits:2});
  $("adminUsage").textContent=d.usageRequests??0;
  $("adminCost").textContent="$"+Number(d.estimatedApiCostUsd||0).toFixed(4);
  adminRows("adminCustomerHistory",d.customersHistory,"customer");
  adminRows("adminSubscriptionHistory",d.subscriptionsHistory,"subscription");
  adminRows("adminPaymentHistory",d.paymentsHistory,"payment");
  adminRows("adminUsageHistory",d.usageHistory,"usage");
 }catch(e){$("adminPanel").classList.add("hidden");}
}
$("refreshAdmin").onclick=loadAdminDashboard;

$("adminWalletAdjust").onclick=async()=>{
 const button=$("adminWalletAdjust"),uid=$("adminTargetUid").value.trim(),wallet=$("adminWalletType").value,amount=Number($("adminWalletAmount").value),reason=$("adminWalletReason").value.trim();
 if(!uid||!Number.isSafeInteger(amount)||amount===0||!reason){msg("adminWalletMessage","UID, शून्य से अलग पूर्णांक क्रेडिट और कारण भरें।");return;}
 button.disabled=true;msg("adminWalletMessage","सुरक्षित रूप से Wallet अपडेट हो रहा है…");
 try{const result=await api("/api/admin/wallet-adjust",{uid,wallet,amount,reason});msg("adminWalletMessage","Wallet अपडेट हुआ। नया बैलेंस: "+result.balance);await loadAdminDashboard();if(uid===user?.uid)await loadWallet();}
 catch(error){msg("adminWalletMessage",friendlyError(error));}
 finally{button.disabled=false;}
};
$("adminActivatePlan").onclick=async()=>{
 const button=$("adminActivatePlan"),uid=$("adminTargetUid").value.trim(),planName=$("adminPlanName").value.trim(),days=Number($("adminPlanDays").value),videoPoints=Number($("adminPlanPoints").value||0),designCredits=Number($("adminPlanCredits").value||0),reason=$("adminPlanReason").value.trim();
 if(!uid||!planName||!Number.isInteger(days)||days<1||!Number.isSafeInteger(videoPoints)||videoPoints<0||!Number.isSafeInteger(designCredits)||designCredits<0||!reason){msg("adminPlanMessage","UID, प्लान, वैध अवधि, क्रेडिट और कारण भरें।");return;}
 button.disabled=true;msg("adminPlanMessage","Subscription रिकॉर्ड बनाया जा रहा है…");
 try{const result=await api("/api/admin/subscriptions/manual",{uid,planName,days,videoPoints,designCredits,reason});msg("adminPlanMessage","Subscription सक्रिय हुआ। समाप्ति: "+new Date(result.endsAt).toLocaleDateString("en-IN"));await loadAdminDashboard();if(uid===user?.uid)await loadWallet();}
 catch(error){msg("adminPlanMessage",friendlyError(error));}
 finally{button.disabled=false;}
};

async function loadUsage(){
 try{const data=await api("/api/usage",undefined,"GET");const total=Number(data.estimatedCostUsd||0);$("usageSummary").textContent="पिछले 500 रिकॉर्ड में अनुमानित लागत: $"+total.toFixed(4)+" USD";$("usageDetails").textContent=Object.entries(data.totals||{}).map(([feature,v])=>feature+": "+v.requests+" requests · "+v.units+" units · $"+Number(v.estimatedCostUsd||0).toFixed(4)).join("\\n")||"अभी usage रिकॉर्ड नहीं हैं।";}
 catch(e){$("usageSummary").textContent=friendlyError(e);}
}
$("refreshUsage").onclick=loadUsage;
$("refreshProjects").onclick=loadProjects;
$("saveVideoBtn").onclick=async()=>{try{const videoUrl=$("videoDownload").getAttribute("href");if(!videoUrl||videoUrl==="#")throw Error("पहले वीडियो तैयार होने दें।");await api("/api/projects",{name:"AI Video - "+new Date().toLocaleDateString("en-IN"),type:"video",prompt:$("videoPrompt").value,videoUrl,status:"completed"});msg("videoMessage","वीडियो आपके प्रोजेक्ट में सेव हो गया।");await loadProjects()}catch(e){msg("videoMessage",friendlyError(e))}};
$("enhanceVideoPrompt").onclick=async()=>{
 const prompt=$("videoPrompt").value.trim();
 if(prompt.length<8){msg("videoMessage","पहले कम से कम 8 अक्षरों में अपना वीडियो आइडिया लिखें।");return;}
 const button=$("enhanceVideoPrompt");button.disabled=true;msg("videoMessage","AI आपके वीडियो आइडिया को बेहतर बना रहा है…");
 try{const data=await api("/api/video/enhance-prompt",{prompt,style:"cinematic",orientation:$("videoOrientation").value});$("videoPrompt").value=data.prompt;msg("videoMessage","Prompt बेहतर हो गया है। अब आप वीडियो जनरेट कर सकते हैं।");}
 catch(e){msg("videoMessage",friendlyError(e));}
 finally{button.disabled=false;}
};
let activeVideoId="";
async function pollLongVideo(id){
 for(let i=0;i<360;i++){
  const d=await api("/api/video/jobs/"+encodeURIComponent(id),undefined,"GET");
  msg("videoMessage","स्थिति: "+d.status+" · सीन तैयार: "+d.completedScenes+"/"+(d.sceneCount||"…"));
  if(d.status==="completed"&&d.videoUrl){
   $("videoPlayer").src=d.videoUrl;$("videoPlayer").classList.remove("hidden");$("videoDownload").href=d.videoUrl;$("videoDownload").classList.remove("hidden");$("saveVideoBtn").classList.add("hidden");
   msg("videoMessage","पूरी वीडियो तैयार है। सभी सीन अपने-आप जुड़ गए हैं। एक MP4 डाउनलोड करें।");await loadWallet();await loadProjects();return;
  }
  if(["failed","refund_pending"].includes(d.status)){await loadWallet();throw Error(d.error||"वीडियो तैयार नहीं हो सकी। पॉइंट रिफंड की स्थिति वॉलेट में देखें।");}
  await new Promise(resolve=>setTimeout(resolve,10000));
 }
 msg("videoMessage","वीडियो अभी सर्वर पर प्रोसेस हो रही है। यह पेज खुला रखें और बाद में प्रोजेक्ट में स्थिति देखें।");
}
$("videoBtn").onclick=async()=>{
 const script=$("videoPrompt").value.trim(),durationSeconds=Number($("requestedVideoSeconds").value);
 if(script.length<30){msg("videoMessage","पूरी स्क्रिप्ट लिखें (कम से कम 30 अक्षर)।");return;}
 if(!Number.isInteger(durationSeconds)||durationSeconds<5||durationSeconds>600){msg("videoMessage","वीडियो अवधि 5 से 600 सेकंड के बीच रखें।");return;}
 const button=$("videoBtn");button.disabled=true;$("videoPlayer").classList.add("hidden");$("videoDownload").classList.add("hidden");
 try{
  msg("videoMessage","वॉलेट जाँचा जा रहा है और वीडियो जॉब बनाई जा रही है…");
  const job=await api("/api/video/jobs",{script,durationSeconds,orientation:$("videoOrientation").value,style:"cinematic"});
  activeVideoId=job.id;msg("videoMessage","जॉब शुरू हो गई। सीन अपने-आप बनेंगे और अंत में एक MP4 तैयार होगा।");
  await pollLongVideo(activeVideoId);
 }catch(error){msg("videoMessage",friendlyError(error));await loadWallet();}
 finally{button.disabled=false;}
};

// Razorpay Checkout. The backend fixes all plan amounts and credits.
let razorpayLoader=null;
function loadRazorpay(){
 if(window.Razorpay)return Promise.resolve();
 if(!razorpayLoader)razorpayLoader=new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="https://checkout.razorpay.com/v1/checkout.js";s.onload=resolve;s.onerror=()=>reject(Error("Razorpay Checkout लोड नहीं हो पाया।"));document.head.appendChild(s)});
 return razorpayLoader;
}
async function buyPlan(button,messageId){
 const planId=button.dataset.planId;if(!planId)throw Error("Plan configuration missing.");
 button.disabled=true;msg(messageId,"सुरक्षित भुगतान विंडो तैयार हो रही है…");
 try{
  await loadRazorpay();
  const order=await api("/api/payments/order",{planId});
  const checkout=new window.Razorpay({key:order.keyId,amount:order.amount,currency:order.currency, name:"Deena Studio",description:order.planName,order_id:order.orderId,prefill:{email:user?.email||""},theme:{color:"#5141A5"},
   handler:async response=>{
    msg(messageId,"भुगतान सत्यापित किया जा रहा है…");
    try{const result=await api("/api/payments/verify",response);msg(messageId,result.message||"भुगतान सत्यापित हुआ।");await loadWallet();}
    catch(error){msg(messageId,"भुगतान हो गया हो सकता है, लेकिन सत्यापन पूरा नहीं हुआ। दोबारा लॉगिन करके सहायता से संपर्क करें। "+friendlyError(error));}
   },
   modal:{ondismiss:()=>msg(messageId,"भुगतान विंडो बंद हुई। कोई क्रेडिट तब तक नहीं जुड़ेंगे जब तक भुगतान सत्यापित न हो।")}
  });
  checkout.on("payment.failed",response=>msg(messageId,"भुगतान असफल: "+(response.error?.description||"कृपया दोबारा प्रयास करें।")));
  checkout.open();
 }catch(error){msg(messageId,friendlyError(error));}
 finally{button.disabled=false;}
}
document.querySelectorAll(".video-select").forEach(button=>button.addEventListener("click",()=>buyPlan(button,"videoPlanMessage")));
document.querySelectorAll(".shop-select").forEach(button=>button.addEventListener("click",()=>buyPlan(button,"shopPlanMessage")));

async function reserveDesignCredit(kind,requestId){await api("/api/design/consume",{kind,requestId});}
async function refundDesignCredit(requestId){try{await api("/api/design/refund",{requestId});}catch(error){console.error("Design credit refund failed:",error);}}
function newRequestId(){return (crypto.randomUUID?crypto.randomUUID():("ds"+Date.now()+Math.random().toString(16).slice(2)));}

/* Ready Template Editor: exact text preview and browser PDF export. */
const templateFields=["templateBrand","templateHeadline","templateBody","templateOffer","templateContact","templateAddress"];
function updateTemplatePreview(){
 const pairs=[["previewBrand","templateBrand","आपकी दुकान का नाम"],["previewHeadline","templateHeadline","आपका मुख्य शीर्षक"],["previewBody","templateBody","आपके प्रोडक्ट और सेवाओं का विवरण यहाँ दिखाई देगा।"],["previewOffer","templateOffer","आपका ऑफर"],["previewContact","templateContact","फोन / WhatsApp"],["previewAddress","templateAddress","दुकान का पता"]];
 pairs.forEach(([target,source,fallback])=>{const value=$(source).value.trim();$(target).textContent=value||fallback;});
 $("templatePreview").className="template-preview template-"+$("templateStyle").value;
}
templateFields.forEach(id=>$(id).addEventListener("input",updateTemplatePreview));
$("templateStyle").addEventListener("change",updateTemplatePreview);
$("templatePrint").onclick=async()=>{
 updateTemplatePreview();
 const preview=$("templatePreview").outerHTML;
 const w=window.open("","_blank");
 if(!w){msg("shopPlanMessage","PDF विंडो ब्लॉक हो गई। Browser में pop-ups अनुमति दें।");return;}
 const requestId=newRequestId();
 try{await reserveDesignCredit("template",requestId);await loadWallet();}
 catch(error){w.close();msg("shopPlanMessage",friendlyError(error));return;}
 w.document.write("<!doctype html><html lang='hi'><meta charset='utf-8'><title>Deena Studio Pamphlet</title><style>@page{size:A4;margin:14mm}body{font-family:Arial,'Noto Sans Devanagari',sans-serif;margin:0;color:#27324a}.template-preview{box-sizing:border-box;min-height:260mm;padding:22mm 16mm;text-align:center;border:5px solid #5141a5;background:#fff}.template-preview h2{font-size:34px}.template-preview h3{font-size:25px}.template-preview p{white-space:pre-wrap;line-height:1.65;font-size:18px}.template-preview strong{display:block;font-size:27px;margin:22px;color:#9a762d}.template-preview small{display:block;margin-top:24px;font-size:15px}.template-sale{border-color:#b98c35;background:#fffaf0}.template-menu{border-style:double;border-color:#5141a5}@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style><body>"+preview+"</body></html>");
 w.document.close();w.focus();setTimeout(()=>w.print(),400);
};
$("templateSave").onclick=async()=>{
 const name=$("templateBrand").value.trim()||"Digital Pamphlet";
 const content=[""+$("templateHeadline").value.trim(),$("templateBody").value.trim(),"Offer: "+$("templateOffer").value.trim(),"Contact: "+$("templateContact").value.trim(),"Address: "+$("templateAddress").value.trim()].filter(Boolean).join("\\n");
 try{await api("/api/projects",{name,type:"pamphlet",prompt:$("templateStyle").value,script:content,status:"draft"});msg("shopPlanMessage","Template Project में सेव हो गया।");await loadProjects();}catch(e){msg("shopPlanMessage",friendlyError(e));}
};
$("posterScript").addEventListener("change",()=>{if(!$("templateBody").value.trim()){$("templateBody").value=$("posterScript").value;updateTemplatePreview();}});
/* Script-to-poster generation in Shopkeeper Studio */
$("posterGenerate").onclick=async()=>{
 const script=$("posterScript").value.trim();
 if(script.length<8){msg("posterMessage","कृपया कम से कम 8 अक्षरों की स्क्रिप्ट लिखें।");return;}
 const button=$("posterGenerate");button.disabled=true;$("posterResult").classList.add("hidden");msg("posterMessage","AI आपकी स्क्रिप्ट पढ़कर पोस्टर डिजाइन कर रहा है। कृपया प्रतीक्षा करें…");
 let requestId="";
 try{
  requestId=newRequestId();
  await reserveDesignCredit("poster",requestId);
  const data=await api("/api/poster/generate",{script,language:$("posterLanguage").value,style:$("posterStyle").value,size:$("posterSize").value});
  const url=data.imageUrl;
  $("posterImage").src=url;$("posterDownload").href=url;$("posterResult").classList.remove("hidden");
  msg("posterMessage","आपकी स्क्रिप्ट के अनुसार पोस्टर तैयार है। 1 डिजाइन क्रेडिट इस्तेमाल हुआ।");
  await loadWallet();
 }catch(e){if(requestId)await refundDesignCredit(requestId);msg("posterMessage",friendlyError(e));}
 finally{button.disabled=false;}
};
