import { supabaseAdmin } from './supabaseAdmin.js';
import { normalizeBdPhone, isValidBdPhone } from '../../src/lib/phoneNormalizer.js';
import { getClientIp } from './duplicateProtectionService.js';

const STORE_KEY = 'incomplete_orders_store';
const MAX_INCOMPLETE_ORDERS = 1000;

async function readStore() {
  const { data, error } = await supabaseAdmin
    .from('site_settings')
    .select('data')
    .eq('id', STORE_KEY)
    .maybeSingle();

  if (error || !data || !Array.isArray(data.data)) {
    return [];
  }
  return data.data;
}

async function writeStore(list) {
  const trimmed = Array.isArray(list) ? list.slice(0, MAX_INCOMPLETE_ORDERS) : [];
  const { error } = await supabaseAdmin
    .from('site_settings')
    .upsert({
      id: STORE_KEY,
      data: trimmed,
      updated_at: new Date().toISOString()
    });
  if (error) throw error;
  return trimmed;
}

/**
 * List all incomplete orders sorted newest-updated first.
 */
export async function listIncompleteOrders() {
  const list = await readStore();
  return [...list].sort(
    (a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0)
  );
}

/**
 * Save or update an incomplete checkout draft.
 * Strictly requires a valid 11-digit Bangladeshi phone number (01XXXXXXXXX).
 * Automatically skips if a real order with the same phone was placed recently (prevents race duplicates).
 */
export async function upsertIncompleteOrder(payload = {}, req = null) {
  const normalizedPhone = normalizeBdPhone(payload.phone);
  if (!isValidBdPhone(normalizedPhone)) {
    return {
      saved: false,
      skipped: true,
      reason: 'Valid 11-digit Bangladeshi phone number (01XXXXXXXXX) is required.'
    };
  }

  // Guard against race conditions where pagehide/sendBeacon fires right after order submission:
  // If a real order was submitted for this phone within the last 30 minutes, do NOT save as incomplete.
  try {
    const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { data: recentOrders } = await supabaseAdmin
      .from('orders')
      .select('order_id, created_at')
      .eq('phone', normalizedPhone)
      .gte('created_at', thirtyMinsAgo)
      .limit(1);

    if (recentOrders && recentOrders.length > 0) {
      await removeIncompleteOrder({ phone: normalizedPhone });
      return {
        saved: false,
        skipped: true,
        reason: 'Recent completed order already exists for this phone.'
      };
    }
  } catch (err) {
    console.warn('[IncompleteOrders] Recent order guard notice:', err.message);
  }

  const now = new Date().toISOString();
  const list = await readStore();

  // Deduplicate by normalized 11-digit phone number
  const existingIdx = list.findIndex(
    (item) => normalizeBdPhone(item.phone) === normalizedPhone
  );
  const existing = existingIdx >= 0 ? list[existingIdx] : null;

  const clientIp = req ? getClientIp(req) : payload.ip_address || existing?.ip_address || '';

  const entry = {
    order_id:
      existing?.order_id ||
      payload.draft_id ||
      'INC-' + Date.now().toString(36).toUpperCase(),
    name: String(payload.name || existing?.name || '').trim() || 'অজানা গ্রাহক',
    has_real_name: Boolean(String(payload.name || '').trim()) || Boolean(existing?.has_real_name),
    phone: normalizedPhone,
    address: String(payload.address || existing?.address || '').trim(),
    area: payload.area || existing?.area || 'inside_dhaka',
    package_id: payload.package_id || existing?.package_id || 'gur-gol-khuri',
    product_name: String(payload.product_name || existing?.product_name || 'খাঁটি খেজুরের গুড়').trim(),
    package_name: String(payload.package_name || payload.product_name || existing?.package_name || 'খাঁটি খেজুরের গুড়').trim(),
    quantity: Number(payload.quantity || existing?.quantity || 1),
    unit: payload.unit || existing?.unit || 'কেজি',
    unit_price: Number(payload.unit_price ?? existing?.unit_price ?? 0),
    subtotal: Number(payload.subtotal ?? existing?.subtotal ?? 0),
    delivery_charge: Number(payload.delivery_charge ?? existing?.delivery_charge ?? 0),
    total_price: Number(payload.total_price ?? existing?.total_price ?? 0),
    items: Array.isArray(payload.items) && payload.items.length > 0 ? payload.items : existing?.items || [],
    ip_address: clientIp,
    source: payload.source || existing?.source || 'checkout_abandoned',
    status: 'incomplete',
    created_at: existing?.created_at || now,
    updated_at: now
  };

  const nextList = existingIdx >= 0
    ? [entry, ...list.filter((_, i) => i !== existingIdx)]
    : [entry, ...list];

  await writeStore(nextList);

  return {
    saved: true,
    updated: existingIdx >= 0,
    record: entry
  };
}

/**
 * Remove incomplete order(s) by id, ids array, or normalized phone number.
 */
export async function removeIncompleteOrder({ id = null, ids = null, phone = null } = {}) {
  const list = await readStore();
  if (!list.length) return { removed: 0 };

  const normPhone = phone ? normalizeBdPhone(phone) : '';
  const idSet = new Set(
    [id, ...(Array.isArray(ids) ? ids : [])].filter(Boolean).map((v) => String(v))
  );

  const filtered = list.filter((item) => {
    if (normPhone && normalizeBdPhone(item.phone) === normPhone) return false;
    if (idSet.size > 0 && idSet.has(String(item.order_id || item.id))) return false;
    return true;
  });

  const removedCount = list.length - filtered.length;
  if (removedCount > 0) {
    await writeStore(filtered);
  }
  return { removed: removedCount };
}

export default {
  listIncompleteOrders,
  upsertIncompleteOrder,
  removeIncompleteOrder
};
