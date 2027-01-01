"use strict";
const discussionKey="livable-telluride-discussion-v1";
const blankDiscussion=()=>({agreements:{},disagreements:{}});
function readDiscussion(){try{const d=JSON.parse(localStorage.getItem(discussionKey)||"null");return d&&d.agreements?{agreements:d.agreements,disagreements:d.disagreements||{}}:blankDiscussion()}catch{return blankDiscussion()}}
let discussionDb=readDiscussion(),discussionSaved=true,openReply=null;
function saveDiscussion(){try{localStorage.setItem(discussionKey,JSON.stringify(discussionDb));discussionSaved=true}catch{discussionSaved=false}}
// Shared comments live behind the site Worker. Every comment and reply is
// confirmed from an email that quotes it; nothing posts from this page directly.
const PC_API="https://livabletelluride-rss-proxy.morgan-8f0.workers.dev";
const emailKey="livable-telluride-comment-email";
let remotePosts=[],remoteReplies={},remoteLoaded=false,remoteFailed=false;
function rememberedEmail(){try{return localStorage.getItem(emailKey)||""}catch{return ""}}
function rememberEmail(v){try{localStorage.setItem(emailKey,v)}catch{}}
const nameKey="livable-telluride-comment-name";
function rememberedName(){try{return localStorage.getItem(nameKey)||""}catch{return ""}}
function rememberName(v){try{localStorage.setItem(nameKey,v)}catch{}}
const livesKey="livable-telluride-comment-lives";
const LIVES=["Telluride","Mountain Village","Lawson Hill","Deep Creek and Down Valley","San Miguel County","Other"];
function rememberedLives(){try{const v=localStorage.getItem(livesKey)||"";return LIVES.includes(v)?v:""}catch{return ""}}
function rememberLives(v){try{localStorage.setItem(livesKey,v)}catch{}}
const livesLabel=c=>!c.lives?"":c.lives==="Other"?"Lives elsewhere":"Lives in "+c.lives;
const whoName=c=>c.example?"Example comment":(c.name||"Community member");
const whoInitials=c=>c.example?"EX":c.name?c.name.split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase():"CM";
async function loadRemoteComments(){
 try{const r=await fetch(PC_API+"/plan-comments",{cache:"no-store"}),j=await r.json();if(!j.ok)throw 0;
  const tops=[],reps={};for(const c of j.posts||[]){if(c.parentId)(reps[c.parentId]=reps[c.parentId]||[]).push(c);else tops.push({...c,example:false})}
  Object.values(reps).forEach(a=>a.sort((x,y)=>(x.createdAt||0)-(y.createdAt||0)));remotePosts=tops;remoteReplies=reps;remoteFailed=false}
 catch{remoteFailed=true}
 remoteLoaded=true;syncDiscussion();
 if(location.hash.startsWith("#thread-"))document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({block:"center"});
}
async function sendComment(obj){
 try{const r=await fetch(PC_API+"/plan-comment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(obj)}),j=await r.json().catch(()=>({}));
  if(j.ok){rememberEmail(obj.email);rememberName(obj.name||"");rememberLives(obj.lives||"");return {ok:true,flagged:!!j.flagged}}
  return {ok:false,msg:j.msg||"We couldn't send that. Please try again."}}
 catch{return {ok:false,msg:"We couldn't reach the server. Check your connection and try again."}}
}
// Moderator: a sign-in as info@livabletelluride.org shows a trash icon on every
// comment and reply. The Worker checks the sign-in again before removing anything.
const MOD_EMAIL="info@livabletelluride.org",modKey="livable-telluride-plan-mod",FB_KEY="AIzaSyCyAjB0RA_LtoETyRqxVJor0lRB4NRyXF0";
function modToken(){try{const m=JSON.parse(sessionStorage.getItem(modKey)||"null");return m&&m.exp>Date.now()?m.token:""}catch{return ""}}
async function modSignIn(password){
 try{const r=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="+FB_KEY,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:MOD_EMAIL,password,returnSecureToken:true})}),j=await r.json();
  if(!j.idToken)return false;sessionStorage.setItem(modKey,JSON.stringify({token:j.idToken,exp:Date.now()+(Number(j.expiresIn)||3600)*1000-60000}));return true}catch{return false}
}
function modSignOut(){try{sessionStorage.removeItem(modKey)}catch{}}
const trashIcon='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>';
const modDelete=c=>modToken()&&!c.example?`<button class="mod-del" data-mod-del="${esc(c.id)}" aria-label="Remove this ${c.parentId?"reply":"comment"}" title="Remove (moderator)">${trashIcon}</button>`:"";
const sentMessage=kind=>`Check your email. We sent your ${kind} to you to confirm, and it posts once you approve it.`;
const siteNames={shandoka:"Shandoka Lot L",carhenge:"Carhenge",both:"Both sites"};
const fp=new URLSearchParams(location.search);
const forumState={site:["shandoka","carhenge","both"].includes(fp.get("site"))?fp.get("site"):"all",topic:fp.get("topic")||"all",proposal:"all",stance:"all",source:"all",sort:"recent",query:""};
const forumDescriptions={housing:"Housing design, neighborhood scale, parks and public space.",parking:"Capacity, traffic, ramps and pedestrian access.",cost:"Costs, funding, affordability and financial trade-offs.",schedule:"Construction duration, phasing and disruption.",engineering:"Groundwater, excavation, foundations and feasibility.",contract:"Recorded restrictions, permitted uses and Backman Village agreements.",general:"Overall priorities, ideas and questions."};
function allDiscussionPosts(){return [...remotePosts,...illustrative.map((c,i)=>({...c,id:"example-"+i,createdAt:0}))]}
function discussionReplies(id){return remoteReplies[id]||[]}
function discussionForumUrl(site,topic,id){let q=new URLSearchParams;if(site&&site!=="all")q.set("site",site);if(topic&&topic!=="all")q.set("topic",topic);return "discussion.html"+(q.size?"?"+q:"")+(id?"#thread-"+encodeURIComponent(id):"")}
function sourceForPost(c){if(c.site==="both")return null;return (c.site==="shandoka"?"shandoka.html":"carhenge.html")+(c.feature?"#gallery":({housing:c.site==="shandoka"?"#gallery":"#overview",parking:c.site==="shandoka"?"#site-views":"#cost-engineering",cost:c.site==="shandoka"?"#site-views":"#cost-engineering",schedule:c.site==="shandoka"?"#site-views":"#cost-engineering",engineering:c.site==="shandoka"?"#site-views":"#cost-engineering",contract:c.site==="shandoka"?"#site-views":"#overview",general:c.site==="shandoka"?"#site-views":"#overview"}[c.topic]||"#site-views"))}
function dateLabel(t){if(!t)return "";try{return new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(t))}catch{return ""}}
function agreementHtml(c){
 const q=c.stance==="Question",active=!!discussionDb.agreements[c.id],n=Math.max(c.agrees||0,active?1:0),dis=!!discussionDb.disagreements[c.id],dn=Math.max(c.disagrees||0,dis?1:0),id=esc(c.id);
 const yes=q?`<button class="thread-action agree-action" data-disc-agree="${id}" aria-pressed="${active}"><span aria-hidden="true">?</span> Same question${n?" · "+n:""}</button>`:`<button class="thread-action agree-action" data-disc-agree="${id}" aria-pressed="${active}"><span aria-hidden="true">${active?"♥":"♡"}</span> ${active?"Agreed":"Agree"}${n?" · "+n:""}</button>`;
 return yes+(q?"":`<button class="thread-action disagree-action" data-disc-disagree="${id}" aria-pressed="${dis}"><span aria-hidden="true">${dis?"✕":"✕"}</span> ${dis?"Disagreed":"Disagree"}${dn?" · "+dn:""}</button>`);
}
function discussionPost(c,compact=false){
 const replies=discussionReplies(c.id),src=sourceForPost(c),id=esc(c.id),hasReply=openReply===c.id;
 if(compact)return `<article class="comment"><div class="avatar" aria-hidden="true">${esc(whoInitials(c))}</div><div><div class="comment-head"><span>${esc(whoName(c))}</span><span class="stance ${esc(c.stance.toLowerCase())}">${esc(c.stance)}</span><span class="meta">${c.lives?esc(livesLabel(c))+" · ":""}${esc(c.proposal)}${c.feature?" · "+esc(c.feature):""}</span></div><p class="discussion-body">${esc(c.body)}</p><div class="preview-actions">${agreementHtml(c)}<a class="thread-action" href="${discussionForumUrl(c.site,c.topic,c.id)}">${replies.length?replies.length+" "+(replies.length===1?"reply":"replies"):"Open discussion"}</a></div></div></article>`;
 return `<article class="thread-card" id="thread-${id}">
 <div class="thread-person"><div class="thread-avatar ${c.example?"example":""}" aria-hidden="true">${esc(whoInitials(c))}</div><div class="thread-person-info"><b>${esc(whoName(c))}</b><small>${c.example?"Illustrative prompt · not a real submission":esc([livesLabel(c),dateLabel(c.createdAt)].filter(Boolean).join(" · "))}</small></div><span class="stance ${esc(c.stance.toLowerCase())}">${esc(c.stance)}</span>${modDelete(c)}</div>
 <div class="thread-tags"><span class="thread-site ${esc(c.site)}">${esc(siteNames[c.site]||"Both sites")}</span><span class="thread-proposal">${esc(c.proposal)}</span></div>
 ${c.feature?`<div class="thread-feature">Regarding: <b>${esc(c.feature)}</b></div>`:""}
 <p class="thread-body">${esc(c.body)}</p>
 ${src?`<a class="thread-source" href="${src}">View ${c.site==="carhenge"?"Carhenge":"Shandoka"} comparison</a>`:""}
 <div class="thread-actions">${agreementHtml(c)}${c.example?"":`<button class="thread-action" data-disc-reply="${id}" aria-expanded="${hasReply}">${talk} Reply${replies.length?" ("+replies.length+")":""}</button>`}</div>
 ${replies.length?`<div class="thread-replies">${replies.map(r=>`<div class="thread-reply"><span class="reply-avatar" aria-hidden="true">${esc(whoInitials(r))}</span><div><div class="reply-by"><b>${esc(whoName(r))}</b><small>${esc([livesLabel(r),dateLabel(r.createdAt)].filter(Boolean).join(" · "))}</small>${modDelete(r)}</div><p>${esc(r.body)}</p></div></div>`).join("")}</div>`:""}
 ${hasReply?`<form class="reply-form" data-reply-form="${id}"><label class="sr-only" for="reply-${id}">Your reply</label><textarea id="reply-${id}" name="body" rows="2" maxlength="900" placeholder="Write a reply…" required></textarea><label class="reply-email">Name to show<input type="text" name="name" autocomplete="nickname" maxlength="60" placeholder="Your name" value="${esc(rememberedName())}" required></label><label class="reply-email">Where you live<select name="lives" required><option value="">Choose one…</option>${LIVES.map(v=>`<option ${v===rememberedLives()?"selected":""}>${esc(v)}</option>`).join("")}</select></label><label class="reply-email">Your email <small class="req">(required)</small><input type="email" name="email" autocomplete="email" placeholder="you@example.com" value="${esc(rememberedEmail())}" required></label><input class="hp-field" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><p class="reply-note">We email your reply back to you. It posts once you confirm. Your email address is never shown.</p><div><button type="button" class="secondary" data-disc-cancel>Cancel</button><button class="primary" type="submit">Send confirmation email</button></div></form>`:""}
 </article>`
}
function forumFiltered(ignoreTopic=false){
 const q=forumState.query.trim().toLowerCase();
 return allDiscussionPosts().filter(c=>(forumState.site==="all"||c.site===forumState.site)&&(ignoreTopic||forumState.topic==="all"||c.topic===forumState.topic)&&(forumState.proposal==="all"||c.proposal===forumState.proposal)&&(forumState.stance==="all"||c.stance===forumState.stance)&&(forumState.source==="all"||(forumState.source==="examples")===!!c.example)&&(!q||[c.body,c.feature,siteNames[c.site],c.proposal,topicLabels[c.topic],c.stance,...discussionReplies(c.id).map(r=>r.body)].join(" ").toLowerCase().includes(q)))
}
function forumSelectedSite(){return forumState.site==="all"?"both":forumState.site}
function topicButton(key,label,count){return `<button class="forum-topic ${forumState.topic===key?"active":""}" data-forum-topic="${key}" aria-pressed="${forumState.topic===key}"><span>${esc(label)}</span><span class="forum-count">${count}</span></button>`}
function options(items,value){return items.map(([v,label])=>`<option value="${esc(v)}" ${v===value?"selected":""}>${esc(label)}</option>`).join("")}
function discussionPage(){return `<section class="forum-intro"><div><h1>Community Discussion</h1><p>Share your thoughts on the Shandoka and Carhenge proposals, ask questions and respond to others by topic.</p></div><button class="primary forum-start" data-comment="general">${talk} Start a discussion</button></section>
 <div class="forum-demo"><b>How commenting works</b><span>Enter your email with your comment. We email the comment back to you, and it posts once you confirm. Add a name to show and choose where you live. No account is needed, and your email address is never shown.</span></div>
 <div class="forum-layout"><aside class="forum-sidebar"><h2>Topics</h2><div class="forum-topic-list" id="forum-topics"></div><div class="forum-project-links"><h3>Explore the proposals</h3><a href="shandoka.html">Shandoka comparison</a><a href="carhenge.html">Carhenge comparison</a></div></aside>
 <section class="forum-main" aria-label="Discussion feed"><div class="forum-controls"><div class="forum-site-chips" role="group" aria-label="Filter by project">${[["all","All projects"],["shandoka","Shandoka"],["carhenge","Carhenge"],["both","Both sites"]].map(([id,label])=>`<button data-forum-site="${id}" aria-pressed="${forumState.site===id}" class="${forumState.site===id?"active":""}">${label}</button>`).join("")}</div>
 <label class="forum-search"><span class="sr-only">Search discussions</span><span class="search-icon" aria-hidden="true"></span><input id="forum-query" placeholder="Search comments and replies…" type="search"></label>
 <div class="forum-filter-grid"><label>Proposal<select data-forum-filter="proposal">${options([["all","All proposals"],["Livable Telluride","Livable Telluride"],["Town’s plans","Town’s plans"],["Both proposals","Both proposals"]],forumState.proposal)}</select></label><label>Perspective<select data-forum-filter="stance">${options([["all","All perspectives"],["Like","Likes"],["Concern","Concerns"],["Suggestion","Suggestions"],["Question","Questions"]],forumState.stance)}</select></label><label>Sort<select data-forum-filter="sort">${options([["recent","Newest first"],["activity","Most replies"]],forumState.sort)}</select></label></div>
 </div><div class="forum-results" id="forum-summary" aria-live="polite"></div><div id="forum-feed"></div></section></div>`}
function forumRender(){
 if(page!=="discussion")return;
 if(forumState.topic!=="all"&&!topicLabels[forumState.topic])forumState.topic="all";
 const base=forumFiltered(true),posts=forumFiltered(),keys=forumState.topic==="all"?Object.keys(topicLabels):[forumState.topic];
 $("#forum-topics").innerHTML=topicButton("all","All topics",base.length)+Object.entries(topicLabels).map(([key,label])=>topicButton(key,label,base.filter(c=>c.topic===key).length)).join("");
 $$("[data-forum-site]").forEach(b=>{const is=b.dataset.forumSite===forumState.site;b.classList.toggle("active",is);b.setAttribute("aria-pressed",String(is))});
 $("#forum-summary").textContent=`${posts.length} ${posts.length===1?"comment":"comments"} · ${forumState.topic==="all"?"All topics":topicLabels[forumState.topic]}`;
 $("#forum-feed").innerHTML=keys.map(key=>{
 const rows=posts.filter(c=>c.topic===key).sort((a,b)=>forumState.sort==="activity"?discussionReplies(b.id).length-discussionReplies(a.id).length||(b.createdAt||0)-(a.createdAt||0):(b.createdAt||0)-(a.createdAt||0));
 if(forumState.topic==="all"&&!rows.length)return "";
 return `<section class="forum-group" id="topic-${key}"><div class="forum-group-head"><div><h2>${esc(topicLabels[key])}</h2><p>${esc(forumDescriptions[key])}</p></div><button class="secondary forum-add" data-comment="${key}" data-site="${forumSelectedSite()}">Add comment</button></div>${rows.length?rows.map(c=>discussionPost(c)).join(""):`<div class="forum-empty">No comments match these filters. Start the conversation on this topic.</div>`}</section>`
 }).join("")||(allDiscussionPosts().length?`<div class="forum-empty"><h3>No matching comments</h3><p>Try another topic or change your filters.</p><button class="secondary" data-forum-reset>Reset filters</button></div>`:`<div class="forum-empty"><h3>No comments yet</h3><p>Be the first to share your thoughts on the Shandoka and Carhenge proposals.</p><button class="primary" data-comment="general">Start a discussion</button></div>`);
}
function updateForumUrl(){const q=new URLSearchParams;if(forumState.site!=="all")q.set("site",forumState.site);if(forumState.topic!=="all")q.set("topic",forumState.topic);history.replaceState(null,"",location.pathname+(q.size?"?"+q:""))}
function syncDiscussion(){if(page==="discussion")forumRender();else renderComments()}
document.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
 if(b.dataset.discAgree||b.dataset.discDisagree){const dis=!!b.dataset.discDisagree,id=dis?b.dataset.discDisagree:b.dataset.discAgree,hit=remotePosts.find(c=>c.id===id);
  const flip=(kind,on)=>{const store=kind==="disagree"?discussionDb.disagreements:discussionDb.agreements,f=kind==="disagree"?"disagrees":"agrees";if(!!store[id]===on)return;store[id]=on;if(hit){hit[f]=Math.max(0,(hit[f]||0)+(on?1:-1));fetch(PC_API+"/plan-comment-agree",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,on,kind})}).catch(()=>{})}};
  const mine=dis?"disagree":"agree",other=dis?"agree":"disagree",on=!(dis?discussionDb.disagreements:discussionDb.agreements)[id];
  if(on)flip(other,false);flip(mine,on);saveDiscussion();syncDiscussion();$$(dis?"[data-disc-disagree]":"[data-disc-agree]").find(x=>(dis?x.dataset.discDisagree:x.dataset.discAgree)===id)?.focus({preventScroll:true});return}
 if(b.dataset.modDel){const id=b.dataset.modDel;if(!confirm("Remove this from the page? Visitors will no longer see it."))return;b.disabled=true;
  fetch(PC_API+"/plan-comment-delete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,idToken:modToken()})}).then(r=>r.json()).then(j=>{if(!j.ok){if(/sign-in/i.test(j.msg||""))modSignOut();showToast(j.msg||"Couldn't remove it.");syncDiscussion();return}remotePosts=remotePosts.filter(c=>c.id!==id);for(const k of Object.keys(remoteReplies))remoteReplies[k]=remoteReplies[k].filter(r=>r.id!==id);showToast("Removed.");syncDiscussion()}).catch(()=>{b.disabled=false;showToast("Couldn't reach the server.")});return}
 if(b.dataset.modOpen!==undefined){if(modToken()){modSignOut();showToast("Moderator signed out.");syncDiscussion();return}const f=$("#mod-form");f.reset();$("#mod-error").hidden=true;$("#mod-dialog").showModal();return}
 if(b.dataset.forumTopic){forumState.topic=b.dataset.forumTopic;openReply=null;updateForumUrl();forumRender();return}
 if(b.dataset.forumSite){forumState.site=b.dataset.forumSite;openReply=null;updateForumUrl();forumRender();return}
 if(b.dataset.forumReset!==undefined){Object.assign(forumState,{site:"all",topic:"all",proposal:"all",stance:"all",source:"all",sort:"recent",query:""});$("#forum-query").value="";$$("[data-forum-filter]").forEach(s=>s.value=forumState[s.dataset.forumFilter]);updateForumUrl();forumRender();return}
 if(b.dataset.discReply){openReply=openReply===b.dataset.discReply?null:b.dataset.discReply;forumRender();if(openReply)document.getElementById("reply-"+openReply)?.focus();return}
 if(b.dataset.discCancel!==undefined){openReply=null;forumRender();return}
});
document.addEventListener("input",e=>{if(e.target.id==="forum-query"){forumState.query=e.target.value;forumRender()}});
document.addEventListener("change",e=>{if(e.target.dataset.forumFilter){forumState[e.target.dataset.forumFilter]=e.target.value;forumRender()}});
document.addEventListener("submit",async e=>{const f=e.target;if(!f.dataset.replyForm)return;e.preventDefault();const id=f.dataset.replyForm,d=new FormData(f),body=String(d.get("body")||"").trim(),email=String(d.get("email")||"").trim();const name=String(d.get("name")||"").trim(),lives=String(d.get("lives")||"");if(!body||!email||!name||!lives)return;const btn=f.querySelector("[type=submit]");btn.disabled=true;btn.textContent="Sending…";const r=await sendComment({email,body,name,lives,parentId:id,website:d.get("website")||""});if(r.ok){openReply=null;forumRender();showToast(sentMessage("reply"))}else{btn.disabled=false;btn.textContent="Send confirmation email";showToast(r.msg)}});
document.addEventListener("submit",async e=>{const f=e.target;if(f.id!=="mod-form")return;e.preventDefault();const btn=f.querySelector("[type=submit]");btn.disabled=true;const ok=await modSignIn(f.elements.password.value);btn.disabled=false;f.elements.password.value="";if(!ok){$("#mod-error").hidden=false;return}$("#mod-dialog").close();showToast("Moderator mode is on for this tab. A trash icon appears on each comment.");syncDiscussion()});
window.addEventListener("storage",e=>{if(e.key===discussionKey){discussionDb=readDiscussion();syncDiscussion()}});
loadRemoteComments();

