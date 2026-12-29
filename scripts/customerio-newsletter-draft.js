#!/usr/bin/env node
/*
 * Put a finished newsletter into Customer.io's Design Studio as an EDITABLE
 * draft (standard x-* components + images in the Assets library).
 *
 * It only creates a draft. It never links the email to a broadcast, picks an
 * audience or sends anything.
 *
 * This repo and its Action logs are public and drafts are not, so the content
 * travels as an AES-256-GCM bundle on a throwaway branch. The one-time key is a
 * workflow_dispatch input, read from the event file and masked. Never print
 * newsletter text or the key here.
 *
 *   node scripts/customerio-newsletter-draft.js pack   bundle.json bundle.enc   (prints nothing; writes bundle.enc.key)
 *   node scripts/customerio-newsletter-draft.js upload bundle.enc result.enc    (in Actions)
 *   node scripts/customerio-newsletter-draft.js open   result.enc result.json   (NL_KEY in env)
 *
 * bundle.json: { name, subject, preheader, html, images: [{ name, type, b64 }] }
 * In html, {{IMG:0}} is replaced by the uploaded URL of images[0].
 *
 * To replace an earlier draft add { update: { id, sha } }, where sha is the
 * SHA-256 of the html Customer.io last returned for it. If the draft has changed
 * since (someone edited it), it is left alone and a new draft is made instead.
 * { read: id } changes nothing and returns the draft as it stands now.
 */
const fs = require('fs'), crypto = require('crypto');
const API = 'https://api.customer.io';

const seal = (buf, key) => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
};
const unseal = (buf, key) => {
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
};

async function call(method, path, body) {
  const headers = { Authorization: 'Bearer ' + process.env.CUSTOMERIO_APP_API_KEY };
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  // Only reads are retried: repeating a create could leave duplicate drafts.
  for (let n = 1; ; n++) {
    const r = await fetch(API + path, { method, headers, body: form ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    if (r.ok) { const t = await r.text(); return t ? JSON.parse(t) : {}; } // updates reply with nothing
    if (method === 'GET' && r.status >= 500 && n < 3) { await new Promise(s => setTimeout(s, 10000)); continue; }
    const t = await r.text();
    let detail = ''; try { detail = (JSON.parse(t).errors || []).map(e => e.detail).join('; '); } catch (e) { /* not JSON */ }
    throw new Error(`${method} ${path.replace(/[0-9a-f-]{36}/, '<id>')} -> ${r.status} ${detail.slice(0, 200)}`);
  }
}

async function upload(inFile, outFile) {
  const input = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).inputs.key;
  console.log('::add-mask::' + input);
  const key = Buffer.from(input, 'hex');
  const b = JSON.parse(unseal(fs.readFileSync(inFile), key));

  if (b.read) {
    const saved = await call('GET', '/v1/design_studio/emails/' + b.read);
    fs.writeFileSync(outFile, seal(Buffer.from(JSON.stringify({ id: b.read, saved })), key));
    return console.log('read the draft, nothing changed');
  }

  let html = b.html;
  const have = (await call('GET', '/v1/assets?limit=10000')).assets || [];
  const images = await Promise.all(b.images.map(async (im, i) => {
    const f = new FormData();
    f.append('file', new Blob([Buffer.from(im.b64, 'base64')], { type: im.type }), im.name);
    f.append('name', im.name);
    // A rerun meets its own earlier upload: reuse it when name and size match.
    const a = have.find(h => h.name === im.name && h.size === Buffer.from(im.b64, 'base64').length)
      || (await call('POST', '/v1/assets/files', f)).asset;
    if (!/^https:\/\//.test(a.path || '')) throw new Error('image ' + i + ' came back without a web address');
    return a;
  }));
  images.forEach((a, i) => { html = html.split(`{{IMG:${i}}}`).join(a.path); });
  if (html.includes('{{IMG:')) throw new Error('an image placeholder was left unfilled');
  console.log(`${images.length} new images in place`);

  const ids = (await call('GET', '/v1/sender_identities')).sender_identities || [];
  const from = ids.find(s => /news@news\.livabletelluride\.org/i.test(s.email || s.address || ''));
  const draft = {
    name: b.name,
    content: { subject: b.subject, preheader_text: b.preheader, html },
    ...(from ? { envelope: { from_id: from.id } } : {}),
  };
  let old = null;
  if (b.update) {
    const cur = (await call('GET', '/v1/design_studio/emails/' + b.update.id)).email;
    const sha = crypto.createHash('sha256').update(cur.content.html).digest('hex');
    if ((sha === b.update.sha || cur.content.html === html) && !cur.is_linked) old = cur;
    else console.log('earlier draft was edited or is in use: leaving it alone');
  }
  if (old) await call('PUT', '/v1/design_studio/emails/' + old.id, draft);
  const email = old || (await call('POST', '/v1/design_studio/emails', draft)).email;
  console.log(old ? 'updated draft' : 'created draft', email.id, 'sender set:', !!from);

  const get = p => call('GET', `/v1/design_studio/emails/${email.id}${p}`).catch(e => ({ error: e.message }));
  const [saved, render, review] = await Promise.all([get(''), get('/render'), get('/review')]);
  fs.writeFileSync(outFile, seal(Buffer.from(JSON.stringify({ id: email.id, images, saved, render, review })), key));
}

const [cmd, a, z] = process.argv.slice(2);
(async () => {
  if (cmd === 'pack') {
    const key = crypto.randomBytes(32);
    fs.writeFileSync(z, seal(fs.readFileSync(a), key));
    fs.writeFileSync(z + '.key', key.toString('hex'), { mode: 0o600 });
  } else if (cmd === 'upload') await upload(a, z);
  else if (cmd === 'open') fs.writeFileSync(z, unseal(fs.readFileSync(a), Buffer.from(process.env.NL_KEY, 'hex')));
  else throw new Error('use pack, upload or open');
})().catch(e => { console.error('::error::' + e.message); process.exit(1); });
