// api/data/harvest-list — all harvest weighings for the Inventory (المخزون)
// view, oldest first so the dashboard can accumulate them. Any authenticated
// user may read. Optional ?variety=albion|festival narrows the list.

const { requireAuth } = require('../auth');
const { supaGet } = require('../supa');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAuth(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    console.error('Supabase env vars not configured');
    return res.status(500).json({ error: 'Server configuration error' });
  }

  const q = req.query || {};
  const cols = 'id,created_at,harvest_date,entry_type,destination,punnets,line,variety,gross_kg,rejected_kg,sample_g,note,photo_urls,author';
  let path = `/rest/v1/harvest_logs?select=${cols}&order=harvest_date.asc,created_at.asc&limit=5000`;
  if (q.variety === 'albion' || q.variety === 'festival') path += `&variety=eq.${q.variety}`;

  try {
    const r = await supaGet(path);
    if (!Array.isArray(r.json)) return res.status(502).json({ error: 'Could not load the harvest log.' });
    return res.status(200).json(r.json);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
