// api/data/harvest-save — records one Inventory (المخزون) movement:
//   • entry_type 'harvest' (default): date, line, variety, total and rejected
//     weight, optional 10-berry sample weight.
//   • entry_type 'out': fruit leaving stock — variety, weight, destination
//     (grove | direct | personal | waste), optional punnet count.
//   • entry_type 'count': a fridge stock count — variety and punnets found
//     (weight optional, defaults to punnets × 250 g).
// Both take a note and up to 6 photos (public `plant-photos` bucket under
// harvest/). Any authenticated user may log.

const { requireAuth } = require('../auth');
const { supaPost, supaUpload, supaPublicUrl, readJson } = require('../supa');

const BUCKET = 'plant-photos';
const MAX_PHOTOS = 6;
const MAX_BYTES = 3 * 1024 * 1024;
const VARIETIES = ['albion', 'festival'];
const DESTINATIONS = ['grove', 'direct', 'personal', 'waste'];

const clip = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '');

function num(v, min, max) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(v);
  if (!isFinite(n) || n < min || n > max) return null;
  return n;
}

function decodeImage(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
  if (!m) return null;
  let buffer;
  try { buffer = Buffer.from(m[2], 'base64'); } catch { return null; }
  if (!buffer.length || buffer.length > MAX_BYTES) return null;
  const t = m[1].toLowerCase();
  const ext = t === 'jpeg' || t === 'jpg' ? 'jpg' : t;
  return { buffer, ext, contentType: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAuth(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    console.error('Supabase env vars not configured');
    return res.status(500).json({ error: 'Server configuration error' });
  }

  const body = await readJson(req);
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Invalid body' });

  const variety = VARIETIES.includes(body.variety) ? body.variety : null;
  if (!variety) return res.status(400).json({ error: 'Choose the variety (Albion or Festival).' });

  const entry_type = ['out', 'count'].includes(body.entry_type) ? body.entry_type : 'harvest';
  const destination = entry_type === 'out' ? (DESTINATIONS.includes(body.destination) ? body.destination : null) : null;
  if (entry_type === 'out' && !destination) return res.status(400).json({ error: 'Choose where the fruit went (Grove, direct sale, personal use or waste).' });

  // A fridge count (جرد الثلاجة) records the punnets physically found; the
  // weight is optional and defaults to punnets × 250 g.
  const punnetsN = entry_type === 'harvest' ? null : num(body.punnets, 0, 100000);
  if (entry_type === 'count' && punnetsN == null) return res.status(400).json({ error: 'Enter the number of punnets counted in the fridge.' });

  let gross_kg = num(body.gross_kg, entry_type === 'count' ? 0 : 0.01, 1000);
  if (gross_kg == null && entry_type === 'count') gross_kg = Math.round(punnetsN) * 0.25;
  if (gross_kg == null) return res.status(400).json({ error: 'Enter the weight.' });

  const rejected_kg = entry_type === 'harvest' ? (num(body.rejected_kg, 0, 1000) ?? 0) : 0;
  if (rejected_kg > gross_kg) return res.status(400).json({ error: 'Rejected weight cannot exceed the total weight.' });

  const lineN = num(body.line, 1, 99);
  const sample_g = num(body.sample_g, 1, 2000);
  const harvest_date = /^\d{4}-\d{2}-\d{2}$/.test(body.harvest_date) ? body.harvest_date : new Date().toISOString().slice(0, 10);
  const photos = Array.isArray(body.photos) ? body.photos.slice(0, MAX_PHOTOS) : [];

  const row = {
    harvest_date, entry_type, destination, variety, gross_kg, rejected_kg,
    sample_g: entry_type === 'harvest' ? sample_g : null,
    punnets: punnetsN == null ? null : Math.round(punnetsN),
    line: entry_type !== 'harvest' || lineN == null ? null : Math.round(lineN),
    note: clip(body.note, 1000) || null,
    author: clip(req.user && (req.user.user || req.user.email), 120) || 'unknown',
  };

  try {
    const photo_urls = [];
    for (let i = 0; i < photos.length; i++) {
      const img = decodeImage(photos[i]);
      if (!img) return res.status(400).json({ error: 'A photo was invalid or too large (max 3MB each).' });
      const rand = Math.random().toString(36).slice(2, 10);
      const objectPath = `harvest/${harvest_date.replace(/-/g, '/')}/${Date.now()}-${i}-${rand}.${img.ext}`;
      const up = await supaUpload(BUCKET, objectPath, img.buffer, img.contentType);
      if (up.status >= 300) {
        console.error('Harvest photo upload failed', up.status, up.text);
        return res.status(502).json({ error: 'Photo upload failed.' });
      }
      photo_urls.push(supaPublicUrl(BUCKET, objectPath));
    }
    row.photo_urls = photo_urls;

    const ins = await supaPost('/rest/v1/harvest_logs', row);
    if (ins.status >= 300) {
      console.error('harvest_logs insert failed', ins.status, ins.text);
      return res.status(502).json({ error: 'Could not save the harvest entry.' });
    }
    const saved = Array.isArray(ins.json) ? ins.json[0] : ins.json;
    return res.status(200).json({ success: true, entry: saved });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
