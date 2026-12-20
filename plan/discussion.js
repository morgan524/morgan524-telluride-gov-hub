"use strict";
const discussionKey="livable-telluride-discussion-v1";
const blankDiscussion=()=>({posts:[],replies:{},agreements:{}});
function readDiscussion(){try{const d=JSON.parse(localStorage.getItem(discussionKey)||"null");return d&&Array.isArray(d.posts)&&d.replies&&d.agreements?d:blankDiscussion()}catch{return blankDiscussion()}}
let discussionDb=readDiscussion(),discussionSaved=true,openReply=null;
function saveDiscussion(){try{localStorage.setItem(discussionKey,JSON.stringify(discussionDb));discussionSaved=true}catch{discussionSaved=false}}
function newDiscussionId(){return globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+"-"+Math.random().toString(36).slice(2)}
const siteNames={shandoka:"Shandoka Lot L",carhenge:"Carhenge",both:"Both sites"};
const fp=new URLSearchParams(location.search);
const forumState={site:["shandoka","carhenge","both"].includes(fp.get("site"))?fp.get("site"):"all",topic:fp.get("topic")||"all",proposal:"all",stance:"all",source:"all",sort:"recent",query:""};
const forumDescriptions={housing:"Housing design, neighborhood scale, parks and public space.",parking:"Capacity, traffic, ramps and pedestrian access.",cost:"Costs, funding, affordability and financial trade-offs.",schedule:"Construction duration, phasing and disruption.",engineering:"Groundwater, excavation, foundations and feasibility.",contract:"Recorded restrictions, permitted uses and Backman Village agreements.",general:"Overall priorities, ideas and questions."};
function allDiscussionPosts(){return [...discussionDb.posts,...illustrative.map((c,i)=>({...c,id:"example-"+i,createdAt:0}))]}
function discussionReplies(id){return Array.isArray(discussionDb.replies[id])?discussionDb.replies[id]:[]}
function discussionForumUrl(site,topic,id){let q=new URLSearchParams;if(site&&site!=="all")q.set("site",site);if(topic&&topic!=="all")q.set("topic",topic);return "discussion.html"+(q.size?"?"+q:"")+(id?"#thread-"+encodeURIComponent(id):"")}
function sourceForPost(c){if(c.site==="both")return null;return (c.site==="shandoka"?"index.html":"carhenge.html")+(c.feature?"#gallery":({housing:"#overview",parking:"#numbers",cost:"#cost-engineering",schedule:"#topics",engineering:"#cost-engineering",contract:"#contract",general:"#overview"}[c.topic]||"#overview"))}
function dateLabel(t){if(!t)return "";try{return new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(t))}catch{return ""}}
function agreementHtml(c){let active=!!discussionDb.agreements[c.id];return `<button class="thread-action agree-action" data-disc-agree="${esc(c.id)}" aria-pressed="${active}"><span aria-hidden="true">${active?"♥":"♡"}</span> ${active?"Agreed":"Agree"}</button>`}
function discussionPost(c,compact=false){
 const replies=discussionReplies(c.id),src=sourceForPost(c),id=esc(c.id),hasReply=openReply===c.id;
 if(compact)return `<article class="comment"><div class="avatar" aria-hidden="true">${c.example?"EX":"YOU"}</div><div><div class="comment-head"><span>${c.example?"Example comment":"Your comment · local"}</span><span class="stance ${esc(c.stance.toLowerCase())}">${esc(c.stance)}</span><span class="meta">${esc(c.proposal)}${c.feature?" · "+esc(c.feature):""}</span></div><p class="discussion-body">${esc(c.body)}</p><div class="preview-actions">${agreementHtml(c)}<a class="thread-action" href="${discussionForumUrl(c.site,c.topic,c.id)}">${replies.length?replies.length+" "+(replies.length===1?"reply":"replies"):"Open discussion"}</a></div></div></article>`;
 return `<article class="thread-card" id="thread-${id}">
 <div class="thread-person"><div class="thread-avatar ${c.example?"example":""}" aria-hidden="true">${c.example?"EX":"Y"}</div><div class="thread-person-info"><b>${c.example?"Example comment":"Your comment"}</b><small>${c.example?"Illustrative prompt · not a real submission":esc(dateLabel(c.createdAt))+" · saved in this browser"}</small></div><span class="stance ${esc(c.stance.toLowerCase())}">${esc(c.stance)}</span></div>
 <div class="thread-tags"><span class="thread-site ${esc(c.site)}">${esc(siteNames[c.site]||"Both sites")}</span><span class="thread-proposal">${esc(c.proposal)}</span></div>
 ${c.feature?`<div class="thread-feature">Regarding: <b>${esc(c.feature)}</b></div>`:""}
 <p class="thread-body">${esc(c.body)}</p>
 ${src?`<a class="thread-source" href="${src}">View ${c.site==="carhenge"?"Carhenge":"Shandoka"} comparison</a>`:""}
 <div class="thread-actions">${agreementHtml(c)}<button class="thread-action" data-disc-reply="${id}" aria-expanded="${hasReply}">${talk} Reply${replies.length?" ("+replies.length+")":""}</button></div>
 ${replies.length?`<div class="thread-replies">${replies.map(r=>`<div class="thread-reply"><span class="reply-avatar" aria-hidden="true">Y</span><div><div class="reply-by"><b>You</b><small>${esc(dateLabel(r.createdAt))} · local preview</small></div><p>${esc(r.body)}</p></div></div>`).join("")}</div>`:""}
 ${hasReply?`<form class="reply-form" data-reply-form="${id}"><label class="sr-only" for="reply-${id}">Your reply</label><textarea id="reply-${id}" name="body" rows="2" maxlength="900" placeholder="Write a reply…" required></textarea><div><button type="button" class="secondary" data-disc-cancel>Cancel</button><button class="primary" type="submit">Add reply</button></div></form>`:""}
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
 <div class="forum-demo"><b>Design preview</b><span>Example comments are illustrative. Your comments, replies and agreements are saved only in this browser; nothing is sent or shared.</span></div>
 <div class="forum-layout"><aside class="forum-sidebar"><h2>Topics</h2><div class="forum-topic-list" id="forum-topics"></div><div class="forum-project-links"><h3>Explore the proposals</h3><a href="index.html">Shandoka comparison</a><a href="carhenge.html">Carhenge comparison</a></div></aside>
 <section class="forum-main" aria-label="Discussion feed"><div class="forum-controls"><div class="forum-site-chips" role="group" aria-label="Filter by project">${[["all","All projects"],["shandoka","Shandoka"],["carhenge","Carhenge"],["both","Both sites"]].map(([id,label])=>`<button data-forum-site="${id}" aria-pressed="${forumState.site===id}" class="${forumState.site===id?"active":""}">${label}</button>`).join("")}</div>
 <label class="forum-search"><span class="sr-only">Search discussions</span><span class="search-icon" aria-hidden="true"></span><input id="forum-query" placeholder="Search comments and replies…" type="search"></label>
 <div class="forum-filter-grid"><label>Proposal<select data-forum-filter="proposal">${options([["all","All proposals"],["Livable Telluride","Livable Telluride"],["Town’s plans","Town’s plans"],["Both proposals","Both proposals"]],forumState.proposal)}</select></label><label>Perspective<select data-forum-filter="stance">${options([["all","All perspectives"],["Like","Likes"],["Concern","Concerns"],["Suggestion","Suggestions"],["Question","Questions"]],forumState.stance)}</select></label><label>Comments<select data-forum-filter="source">${options([["all","All comments"],["mine","My local comments"],["examples","Examples"]],forumState.source)}</select></label><label>Sort<select data-forum-filter="sort">${options([["recent","Newest first"],["activity","Most replies"]],forumState.sort)}</select></label></div>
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
 }).join("")||`<div class="forum-empty"><h3>No matching comments</h3><p>Try another topic or change your filters.</p><button class="secondary" data-forum-reset>Reset filters</button></div>`;
}
function updateForumUrl(){const q=new URLSearchParams;if(forumState.site!=="all")q.set("site",forumState.site);if(forumState.topic!=="all")q.set("topic",forumState.topic);history.replaceState(null,"",location.pathname+(q.size?"?"+q:""))}
function syncDiscussion(){if(page==="discussion")forumRender();else renderComments()}
function addDiscussionPost(obj){const post={...obj,id:newDiscussionId(),createdAt:Date.now(),example:false,origin:page==="discussion"?"discussion":currentSite};discussionDb.posts.unshift(post);saveDiscussion();return post}
function revealForumPost(post){Object.assign(forumState,{site:post.site,topic:post.topic,proposal:"all",stance:"all",source:"all",query:"",sort:"recent"});$("#forum-query").value="";$$("[data-forum-filter]").forEach(s=>s.value=forumState[s.dataset.forumFilter]);updateForumUrl();forumRender();document.getElementById("thread-"+post.id)?.scrollIntoView({block:"center"})}
document.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
 if(b.dataset.discAgree){const id=b.dataset.discAgree;discussionDb.agreements[id]=!discussionDb.agreements[id];saveDiscussion();syncDiscussion();$$("[data-disc-agree]").find(x=>x.dataset.discAgree===id)?.focus({preventScroll:true});return}
 if(b.dataset.forumTopic){forumState.topic=b.dataset.forumTopic;openReply=null;updateForumUrl();forumRender();return}
 if(b.dataset.forumSite){forumState.site=b.dataset.forumSite;openReply=null;updateForumUrl();forumRender();return}
 if(b.dataset.forumReset!==undefined){Object.assign(forumState,{site:"all",topic:"all",proposal:"all",stance:"all",source:"all",sort:"recent",query:""});$("#forum-query").value="";$$("[data-forum-filter]").forEach(s=>s.value=forumState[s.dataset.forumFilter]);updateForumUrl();forumRender();return}
 if(b.dataset.discReply){openReply=openReply===b.dataset.discReply?null:b.dataset.discReply;forumRender();if(openReply)document.getElementById("reply-"+openReply)?.focus();return}
 if(b.dataset.discCancel!==undefined){openReply=null;forumRender();return}
});
document.addEventListener("input",e=>{if(e.target.id==="forum-query"){forumState.query=e.target.value;forumRender()}});
document.addEventListener("change",e=>{if(e.target.dataset.forumFilter){forumState[e.target.dataset.forumFilter]=e.target.value;forumRender()}});
document.addEventListener("submit",e=>{const f=e.target;if(!f.dataset.replyForm)return;e.preventDefault();const id=f.dataset.replyForm,body=new FormData(f).get("body").trim();if(!body)return;discussionDb.replies[id]=[...discussionReplies(id),{id:newDiscussionId(),body,createdAt:Date.now()}];saveDiscussion();openReply=null;forumRender();document.getElementById("thread-"+id)?.scrollIntoView({block:"center"});showToast(discussionSaved?"Reply saved in this browser.":"Reply added for this visit; browser storage is unavailable.")});
window.addEventListener("storage",e=>{if(e.key===discussionKey){discussionDb=readDiscussion();syncDiscussion()}});

