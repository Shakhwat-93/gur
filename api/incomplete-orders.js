import { requireAdminAuth } from './_lib/adminAuthGuard.js';
import {
  listIncompleteOrders,
  upsertIncompleteOrder,
  removeIncompleteOrder
} from './_lib/incompleteOrdersService.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Token');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // POST: Public storefront capture (strictly gated on valid 11-digit BD phone)
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch {
          body = {};
        }
      }
      const result = await upsertIncompleteOrder(body || {}, req);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      console.error('[API /api/incomplete-orders POST] Error:', err.message);
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // GET & DELETE require Admin authentication
  if (!requireAdminAuth(req, res)) return;

  if (req.method === 'GET') {
    try {
      const records = await listIncompleteOrders();
      return res.status(200).json({
        success: true,
        count: records.length,
        records
      });
    } catch (err) {
      console.error('[API /api/incomplete-orders GET] Error:', err.message);
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (req.method === 'DELETE') {
    try {
      const query = req.query || {};
      const body = req.body || {};
      const id = query.id || body.id || null;
      const ids = body.ids || null;
      const phone = query.phone || body.phone || null;

      const result = await removeIncompleteOrder({ id, ids, phone });
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      console.error('[API /api/incomplete-orders DELETE] Error:', err.message);
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}
