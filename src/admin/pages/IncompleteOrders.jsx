import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Phone,
  MapPin,
  Trash2,
  Copy,
  Check,
  RotateCw,
  ShieldCheck,
  CheckCircle,
  Clock,
  ChevronLeft,
  ChevronRight,
  Package,
  AlertCircle
} from 'lucide-react';
import { useCms } from '../../context/CmsContext';
import { getAdminAuthHeaders } from '../authService';
import { normalizeBdPhone } from '../../lib/phoneNormalizer';
import { getEffectiveOrderQty, formatOrderCourierText } from '../../lib/orderHelper';

export default function IncompleteOrders({ onCountChange = null }) {
  const { createManualOrder, showToast } = useCms();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [convertingId, setConvertingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());

  // Courier checks map
  const [courierChecks, setCourierChecks] = useState({});
  const [checkingPhone, setCheckingPhone] = useState(null);

  // Pagination state (default 50, configurable 20/30/50/100)
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);

  const loadIncompleteOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/incomplete-orders', {
        headers: { ...getAdminAuthHeaders() }
      });
      const json = await res.json();
      if (res.ok && json?.success) {
        const list = Array.isArray(json.records) ? json.records : [];
        setRecords(list);
        onCountChange?.(list.length);
      }
    } catch (err) {
      console.warn('Could not load incomplete orders:', err);
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  const loadCourierChecks = useCallback(async () => {
    try {
      const res = await fetch('/api/courier-check');
      const json = await res.json();
      if (json?.checks && Array.isArray(json.checks)) {
        const map = {};
        json.checks.forEach((c) => {
          if (c.phone) {
            map[normalizeBdPhone(c.phone)] = c;
          }
        });
        setCourierChecks(map);
      }
    } catch (err) {
      console.warn('Could not load courier checks:', err);
    }
  }, []);

  useEffect(() => {
    loadIncompleteOrders();
    loadCourierChecks();
  }, [loadIncompleteOrders, loadCourierChecks]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, pageSize]);

  const handleCheckCourier = async (ord) => {
    if (!ord?.phone) return;
    const canonical = normalizeBdPhone(ord.phone);
    if (checkingPhone === canonical) return;
    setCheckingPhone(canonical);
    try {
      const res = await fetch('/api/courier-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: canonical, forceRefresh: false })
      });
      const data = await res.json();
      if (data.status === 'completed' && data.data) {
        setCourierChecks((prev) => ({
          ...prev,
          [canonical]: {
            id: data.record_id || prev[canonical]?.id,
            phone: canonical,
            status: 'completed',
            data: data.data,
            completed_at: data.data.retrieved_at || new Date().toISOString()
          }
        }));
        showToast(
          data.source === 'cache'
            ? 'Loaded saved courier ratio from database'
            : 'Courier history checked & saved'
        );
      } else {
        showToast(data.error || 'Courier check failed', 'error');
      }
      await loadCourierChecks();
    } catch {
      showToast('Error checking courier ratio', 'error');
    } finally {
      setCheckingPhone(null);
    }
  };

  const handleDelete = async (ord) => {
    if (!window.confirm(`Delete incomplete order (${ord.phone})?`)) return;
    try {
      const res = await fetch(`/api/incomplete-orders?id=${encodeURIComponent(ord.order_id)}`, {
        method: 'DELETE',
        headers: { ...getAdminAuthHeaders() }
      });
      const json = await res.json();
      if (res.ok && json?.success) {
        setRecords((prev) => {
          const next = prev.filter((r) => r.order_id !== ord.order_id);
          onCountChange?.(next.length);
          return next;
        });
        showToast('Incomplete order deleted');
      }
    } catch {
      showToast('Failed to delete incomplete order', 'error');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Delete ${selectedIds.size} selected incomplete orders?`)) return;
    try {
      const ids = Array.from(selectedIds);
      const res = await fetch('/api/incomplete-orders', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders()
        },
        body: JSON.stringify({ ids })
      });
      const json = await res.json();
      if (res.ok && json?.success) {
        setRecords((prev) => {
          const next = prev.filter((r) => !selectedIds.has(String(r.order_id)));
          onCountChange?.(next.length);
          return next;
        });
        setSelectedIds(new Set());
        showToast(`${ids.length} incomplete orders deleted`);
      }
    } catch {
      showToast('Failed to delete selected orders', 'error');
    }
  };

  const handleConvertToOrder = async (ord) => {
    setConvertingId(ord.order_id);
    try {
      const realOrderId = 'MG-C' + Date.now().toString(36).toUpperCase();
      const payload = {
        order_id: realOrderId,
        name: ord.name || 'সম্মানিত গ্রাহক',
        phone: ord.phone,
        address: ord.address || 'ফোন কলে ঠিকানা নিশ্চিত করতে হবে',
        area: ord.area || 'inside_dhaka',
        package_id: ord.package_id || 'gur-gol-khuri',
        product_name: ord.product_name || 'খাঁটি খেজুরের গুড়',
        package_name: ord.package_name || ord.product_name || 'খাঁটি খেজুরের গুড়',
        quantity: ord.quantity || 1,
        unit: ord.unit || 'কেজি',
        unit_price: ord.unit_price || ord.total_price || 0,
        subtotal: ord.subtotal || ord.total_price || 0,
        delivery_charge: ord.delivery_charge || 0,
        delivery_fee: ord.delivery_charge || 0,
        total_price: ord.total_price || 0,
        items: ord.items || [],
        status: 'confirmed',
        notes: `[Converted from Incomplete Order ${ord.order_id}]`
      };

      const res = await createManualOrder(payload);
      if (res?.success) {
        await fetch(`/api/incomplete-orders?phone=${encodeURIComponent(ord.phone)}`, {
          method: 'DELETE',
          headers: { ...getAdminAuthHeaders() }
        });
        setRecords((prev) => {
          const next = prev.filter((r) => normalizeBdPhone(r.phone) !== normalizeBdPhone(ord.phone));
          onCountChange?.(next.length);
          return next;
        });
        showToast(`অর্ডার #${realOrderId} হিসেবে কনফার্ম করা হয়েছে!`);
      }
    } catch {
      showToast('অর্ডার কনভার্ট করতে ত্রুটি হয়েছে', 'error');
    } finally {
      setConvertingId(null);
    }
  };

  const handleCopy = (ord) => {
    const txt = formatOrderCourierText(ord);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt);
    setCopiedId(ord.order_id);
    showToast('Details copied to clipboard');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const renderCourierBadge = (ord) => {
    const norm = normalizeBdPhone(ord.phone);
    const check = courierChecks[norm];

    if (!check) {
      return (
        <button
          type="button"
          className="adm-btn adm-btn-sm adm-courier-probe-btn"
          onClick={() => handleCheckCourier(ord)}
          disabled={checkingPhone === norm}
        >
          {checkingPhone === norm ? (
            <RotateCw size={12} className="easy-spinning" />
          ) : (
            <ShieldCheck size={12} />
          )}
          <span>{checkingPhone === norm ? 'Checking...' : 'Check Courier'}</span>
        </button>
      );
    }

    if (check.status === 'completed' && check.data) {
      const summary = check.data.summary || {};
      const total = Number(summary.total_parcel || 0);
      const success = Number(summary.success_parcel || 0);
      const ratio = Number(summary.success_ratio || 0);

      if (total === 0) {
        return (
          <span
            className="adm-badge"
            style={{
              background: '#f1f5f9',
              color: '#475569',
              fontSize: '11.5px',
              whiteSpace: 'nowrap',
              border: '1px solid #cbd5e1'
            }}
          >
            New (0)
          </span>
        );
      }

      const isHigh = ratio >= 80;
      const isMed = ratio >= 60 && ratio < 80;
      const bg = isHigh ? '#ecfdf5' : isMed ? '#fffbeb' : '#fff1f2';
      const col = isHigh ? '#059669' : isMed ? '#d97706' : '#e11d48';

      return (
        <span
          className="adm-badge"
          style={{
            background: bg,
            color: col,
            border: `1px solid ${col}`,
            fontWeight: 700,
            fontSize: '11.5px',
            whiteSpace: 'nowrap'
          }}
        >
          {ratio}% ({success}/{total})
        </span>
      );
    }

    return (
      <span className="adm-badge adm-badge-danger" style={{ fontSize: '11px' }}>
        Failed
      </span>
    );
  };

  const filtered = records.filter((r) => {
    const q = searchTerm.toLowerCase();
    return (
      !q ||
      String(r.order_id || '').toLowerCase().includes(q) ||
      String(r.phone || '').includes(q) ||
      String(r.name || '').toLowerCase().includes(q) ||
      String(r.address || '').toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filtered.length);
  const paginated = filtered.slice(startIndex, endIndex);

  const allPageSelected =
    paginated.length > 0 && paginated.every((r) => selectedIds.has(String(r.order_id)));

  const toggleSelectAllPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        paginated.forEach((r) => next.delete(String(r.order_id)));
      } else {
        paginated.forEach((r) => next.add(String(r.order_id)));
      }
      return next;
    });
  };

  return (
    <div className="adm-orders-page-shell">
      <div className="adm-page-header-wrap">
        <div>
          <h2 className="adm-page-main-heading">
            Incomplete Orders <span className="adm-count-pill">({records.length})</span>
          </h2>
          <p className="adm-page-sub-heading">
            ১১ ডিজিট মোবাইল নম্বর দেওয়ার পর যারা অর্ডার সম্পন্ন না করে চলে গেছেন (অর্ডার সম্পন্ন করলে এখান থেকে অটো সরে যাবে)।
          </p>
        </div>

        <button
          type="button"
          className="adm-btn"
          onClick={loadIncompleteOrders}
          disabled={loading}
        >
          <RotateCw size={15} className={loading ? 'easy-spinning' : ''} />
          <span>Refresh List</span>
        </button>
      </div>

      {/* Search Card */}
      <div className="adm-card adm-filter-card">
        <div className="adm-card-body" style={{ padding: '12px 16px' }}>
          <div className="adm-search-input-wrap" style={{ marginTop: 0 }}>
            <Search size={16} className="adm-search-icon" />
            <input
              type="text"
              className="adm-search-input"
              placeholder="Search incomplete orders by 11-digit phone, name, or address..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Content Card */}
      <div className="adm-card adm-orders-content-card">
        {loading && records.length === 0 ? (
          <div className="adm-empty-state-box">
            <RotateCw size={24} className="easy-spinning" />
            <p>Loading incomplete orders...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="adm-empty-state-box">
            <AlertCircle size={28} style={{ opacity: 0.45, marginBottom: '6px' }} />
            <p>No incomplete orders found.</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="adm-table-wrap adm-desktop-table">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th className="th-checkbox">
                      <input
                        type="checkbox"
                        className="adm-checkbox"
                        checked={allPageSelected}
                        onChange={toggleSelectAllPage}
                      />
                    </th>
                    <th className="th-order-id">Draft &amp; Time</th>
                    <th className="th-customer">Customer (11-Digit)</th>
                    <th className="th-courier">Courier</th>
                    <th className="th-product">Selected Items</th>
                    <th className="th-total">Total</th>
                    <th className="th-actions" style={{ textAlign: 'right', width: '210px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((ord) => {
                    const isSelected = selectedIds.has(String(ord.order_id));
                    return (
                      <tr key={ord.order_id} className={isSelected ? 'adm-row-selected' : ''}>
                        <td className="td-checkbox">
                          <input
                            type="checkbox"
                            className="adm-checkbox"
                            checked={isSelected}
                            onChange={() => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(ord.order_id)) next.delete(ord.order_id);
                                else next.add(ord.order_id);
                                return next;
                              });
                            }}
                          />
                        </td>
                        <td className="td-order-id">
                          <span className="adm-id-text" style={{ color: '#d97706' }}>{ord.order_id}</span>
                          <div className="adm-order-date-sub">
                            {new Date(ord.updated_at || ord.created_at).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </div>
                          <span
                            className="adm-badge"
                            style={{
                              marginTop: '3px',
                              background: '#fef3c7',
                              color: '#b45309',
                              border: '1px solid #fde68a',
                              fontSize: '10px'
                            }}
                          >
                            <Clock size={10} style={{ marginRight: '3px' }} />
                            Incomplete
                          </span>
                        </td>
                        <td className="td-customer">
                          <div className="adm-cust-name">{ord.name || 'অজানা গ্রাহক'}</div>
                          <div className="adm-cust-phone">
                            <Phone size={12} />
                            <a href={`tel:${ord.phone}`}>{ord.phone}</a>
                          </div>
                          {ord.address && (
                            <div className="adm-cust-address">{ord.address}</div>
                          )}
                        </td>
                        <td className="td-courier">{renderCourierBadge(ord)}</td>
                        <td className="td-product">
                          <div className="adm-pkg-name">{ord.product_name || 'খাঁটি খেজুরের গুড়'}</div>
                          <div className="adm-pkg-qty">Qty: {getEffectiveOrderQty(ord)}</div>
                        </td>
                        <td className="td-total">
                          <div className="adm-total-amt">৳ {ord.total_price || 0}</div>
                        </td>
                        <td className="td-actions" style={{ textAlign: 'right', width: '210px' }}>
                          <div className="adm-actions-group">
                            <button
                              type="button"
                              className="adm-btn adm-btn-sm"
                              style={{
                                background: '#059669',
                                borderColor: '#059669',
                                color: '#ffffff',
                                fontWeight: 700
                              }}
                              disabled={convertingId === ord.order_id}
                              onClick={() => handleConvertToOrder(ord)}
                              title="Convert to Confirmed Order"
                            >
                              <CheckCircle size={13} />
                              <span>{convertingId === ord.order_id ? 'Saving...' : 'Confirm'}</span>
                            </button>
                            <button
                              type="button"
                              className="adm-btn adm-btn-sm adm-btn-icon adm-btn-copy"
                              onClick={() => handleCopy(ord)}
                              title="Copy details"
                            >
                              {copiedId === ord.order_id ? <Check size={13} color="#059669" /> : <Copy size={13} />}
                            </button>
                            <button
                              type="button"
                              className="adm-btn adm-btn-sm adm-btn-icon adm-btn-danger"
                              onClick={() => handleDelete(ord)}
                              title="Delete incomplete order"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="adm-mobile-cards-list">
              {paginated.map((ord) => (
                <div key={ord.order_id} className="adm-order-card">
                  <div className="adm-card-top-row">
                    <div>
                      <div className="adm-card-order-id" style={{ color: '#d97706' }}>#{ord.order_id}</div>
                      <div className="adm-card-date">
                        {new Date(ord.updated_at || ord.created_at).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                    <span
                      className="adm-badge"
                      style={{ background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}
                    >
                      Incomplete
                    </span>
                  </div>

                  <div className="adm-card-customer-block">
                    <div className="adm-card-cust-name">{ord.name || 'অজানা গ্রাহক'}</div>
                    <div className="adm-card-phone-row">
                      <a href={`tel:${ord.phone}`} className="adm-card-phone-link">
                        <Phone size={13} />
                        <span>{ord.phone}</span>
                      </a>
                      {renderCourierBadge(ord)}
                    </div>
                    {ord.address && (
                      <div className="adm-card-address">
                        <MapPin size={12} className="adm-pin-icon" />
                        <span>{ord.address}</span>
                      </div>
                    )}
                  </div>

                  <div className="adm-card-product-summary">
                    <div className="adm-card-pkg-info">
                      <Package size={14} color="#ea580c" />
                      <div className="adm-card-pkg-text">
                        <strong>{ord.product_name || 'খাঁটি খেজুরের গুড়'}</strong>
                        <span className="adm-card-qty-badge">× {getEffectiveOrderQty(ord)}</span>
                      </div>
                    </div>
                    <div className="adm-card-price-info">
                      <div className="adm-card-price">৳ {ord.total_price || 0}</div>
                    </div>
                  </div>

                  <div className="adm-card-actions-grid" style={{ gridTemplateColumns: '1fr auto auto' }}>
                    <button
                      type="button"
                      className="adm-btn adm-card-btn"
                      style={{ background: '#059669', borderColor: '#059669', color: '#ffffff' }}
                      disabled={convertingId === ord.order_id}
                      onClick={() => handleConvertToOrder(ord)}
                    >
                      <CheckCircle size={15} />
                      <span>{convertingId === ord.order_id ? 'Saving...' : 'Confirm Order'}</span>
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-card-btn copy"
                      onClick={() => handleCopy(ord)}
                    >
                      {copiedId === ord.order_id ? <Check size={15} color="#059669" /> : <Copy size={15} />}
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-card-btn delete"
                      onClick={() => handleDelete(ord)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination Bar */}
            <div className="adm-pagination-bar">
              <div className="adm-pagination-info">
                Showing <strong>{startIndex + 1}–{endIndex}</strong> of <strong>{filtered.length}</strong> incomplete orders
              </div>
              <div className="adm-pagination-controls-wrap">
                <div className="adm-page-size-picker">
                  <span className="adm-page-size-label">Per page:</span>
                  <div className="adm-page-size-pills">
                    {[20, 30, 50, 100].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        className={`adm-page-size-pill ${pageSize === sz ? 'active' : ''}`}
                        onClick={() => setPageSize(sz)}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
                {totalPages > 1 && (
                  <div className="adm-pagination-nav">
                    <button
                      type="button"
                      className="adm-page-btn"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, padding: '0 6px' }}>
                      {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      className="adm-page-btn"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {selectedIds.size > 0 && (
        <div className="adm-bulk-toolbar">
          <div className="adm-bulk-toolbar-left">
            <span className="adm-bulk-count-badge">{selectedIds.size} Selected</span>
            <button
              type="button"
              className="adm-btn adm-btn-sm adm-bulk-clear-btn"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear
            </button>
          </div>
          <div className="adm-bulk-toolbar-right">
            <button
              type="button"
              className="adm-bulk-print-btn"
              style={{ background: '#e11d48', color: '#ffffff' }}
              onClick={handleBulkDelete}
            >
              <Trash2 size={15} />
              <span>Delete Selected</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
