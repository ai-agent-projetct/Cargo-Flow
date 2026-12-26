import axios from 'axios';
import toast from 'react-hot-toast';

const BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8000/api';

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// Request interceptor - attach token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // The header's company switcher writes the selection here. Send it so the
    // server can narrow results to those companies — without this the switcher
    // changes the label and nothing else. The server intersects it with what
    // the user is entitled to, so it can only ever narrow.
    try {
      const active = JSON.parse(localStorage.getItem('active_company_ids') || '[]');
      if (Array.isArray(active) && active.length) {
        config.headers['X-Active-Companies'] = active.join(',');
      }
    } catch { /* a corrupt selection just means no company filter */ }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor - handle errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      const refreshToken = localStorage.getItem('refresh_token');

      if (refreshToken) {
        try {
          const response = await axios.post(`${BASE_URL}/auth/refresh`, {
            refreshToken,
          });
          const { accessToken } = response.data.data;
          localStorage.setItem('access_token', accessToken);
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return api(originalRequest);
        } catch (refreshError) {
          localStorage.removeItem('access_token');
          localStorage.removeItem('refresh_token');
          localStorage.removeItem('user');
          window.location.href = '/login';
          return Promise.reject(refreshError);
        }
      } else {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }

    const message = error.response?.data?.detail ||
      error.response?.data?.message ||
      (typeof error.response?.data === 'string' ? error.response.data : null) ||
      error.message ||
      'An error occurred';

    if (error.response?.status !== 401) {
      toast.error(message);
    }

    return Promise.reject(error);
  }
);

// ─── Auth ────────────────────────────────────────────────────────────────────
export const authAPI = {
  forgotPassword: (data) => api.post('/auth/forgot-password', data),
  resetPassword: (data) => api.post('/auth/reset-password', data),
  login: (credentials) => api.post('/auth/login', credentials),
  logout: (data) => api.post('/auth/logout', data),
  getProfile: () => api.get('/auth/profile'),
  updateProfile: (data) => api.put('/auth/profile', data),
  changePassword: (data) => api.put('/auth/change-password', data),
  refreshToken: (data) => api.post('/auth/refresh', data),
};

// ─── Dashboard ───────────────────────────────────────────────────────────────
export const dashboardAPI = {
  getAdminStats: () => api.get('/dashboard/admin-stats/'),
  getUserStats: () => api.get('/dashboard/user-stats/'),
  getShipmentDashboard: () => api.get('/dashboard/shipment-dashboard/'),
  getCarrierBookingDashboard: () => api.get('/dashboard/carrier-booking-dashboard/'),
  getActivityDashboard: () => api.get('/dashboard/activity-dashboard/'),
  getCreditLimitOverdue: () => api.get('/dashboard/credit-limit-overdue/'),
};

// ─── Quotations ──────────────────────────────────────────────────────────────
export const quotationsAPI = {
  getAll: (params) => api.get('/quotations/', { params }),
  getById: (id) => api.get(`/quotations/${id}/`),
  create: (data) => api.post('/quotations/', data),
  update: (id, data) => api.put(`/quotations/${id}/`, data),
  approve: (id, data) => api.post(`/quotations/${id}/approve/`, data),
  reject: (id, data) => api.post(`/quotations/${id}/reject/`, data),
  cancel: (id) => api.post(`/quotations/${id}/cancel/`),
  convertToShipment: (id, data) => api.post(`/quotations/${id}/convert/`, data),
  convertToFFJob: (id) => api.post(`/quotations/${id}/convert-to-ffjob/`),
  delete: (id) => api.delete(`/quotations/${id}/`),
};

// ─── Shipments ───────────────────────────────────────────────────────────────
export const shipmentsAPI = {
  getAll: (params) => api.get('/shipments/', { params }),
  getById: (id) => api.get(`/shipments/${id}/`),
  create: (data) => api.post('/shipments/', data),
  update: (id, data) => api.put(`/shipments/${id}/`, data),
  updateStatus: (id, data) => api.patch(`/shipments/${id}/status`, data),
  delete: (id) => api.delete(`/shipments/${id}/`),
  getDocuments: (id) => api.get(`/shipments/${id}/documents/`),
  uploadDocument: (id, data) => api.post(`/shipments/${id}/documents/`, data, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
};

// ─── Jobs ─────────────────────────────────────────────────────────────────────
export const jobsAPI = {
  getAll: (params) => api.get('/jobs/', { params }),
  getById: (id) => api.get(`/jobs/${id}/`),
  create: (data) => api.post('/jobs/', data),
  update: (id, data) => api.put(`/jobs/${id}/`, data),
  delete: (id) => api.delete(`/jobs/${id}/`),
};

// ─── Invoices ────────────────────────────────────────────────────────────────
export const invoicesAPI = {
  getAll: (params) => api.get('/invoices/', { params }),
  getById: (id) => api.get(`/invoices/${id}/`),
  create: (data) => api.post('/invoices/', data),
  update: (id, data) => api.put(`/invoices/${id}/`, data),
  delete: (id) => api.delete(`/invoices/${id}/`),
  getPaymentSummary: () => api.get('/invoices/payment-summary/'),
  markPaid: (id, data) => api.post(`/invoices/${id}/payment`, data),
  sendToCustomer: (id) => api.post(`/invoices/${id}/send/`),
};

// ─── Customers ───────────────────────────────────────────────────────────────
export const customersAPI = {
  getAll: (params) => api.get('/customers/', { params }),
  getById: (id) => api.get(`/customers/${id}/`),
  create: (data) => api.post('/customers/', data),
  update: (id, data) => api.put(`/customers/${id}/`, data),
  delete: (id) => api.delete(`/customers/${id}/`),
  getShipments: (id) => api.get(`/customers/${id}/shipments/`),
  getInvoices: (id) => api.get(`/customers/${id}/invoices/`),
};

// ─── Companies (Administration) ──────────────────────────────────────────────
export const companiesAPI = {
  getAll: (params) => api.get('/companies/', { params }),
  getById: (id) => api.get(`/companies/${id}/`),
  create: (data) => api.post('/companies/', data),
  update: (id, data) => api.put(`/companies/${id}/`, data),
  delete: (id) => api.delete(`/companies/${id}/`),
};

// ─── Organizations (partner master) ──────────────────────────────────────────
export const organizationsAPI = {
  getAll: (params) => api.get('/organizations', { params }),
  getById: (id) => api.get(`/organizations/${id}`),
  create: (data) => api.post('/organizations', data),
  update: (id, data) => api.put(`/organizations/${id}`, data),
  syncPartner: (id) => api.post(`/organizations/${id}/sync-partner`),
  workflow: (id) => api.get(`/organizations/${id}/workflow`),
  related: (id, type) => api.get(`/organizations/${id}/related/${type}`),
  addActivity: (id, data) => api.post(`/organizations/${id}/activity`, data),
  addAddress: (id, data) => api.post(`/organizations/${id}/addresses`, data),
  delete: (id) => api.delete(`/organizations/${id}`),
};

// ─── AI assistant, insights, and document extraction ─────────────────────────
export const aiAPI = {
  status: () => api.get('/ai/status'),
  chat: (data) => api.post('/ai/chat', data),
  insights: () => api.get('/ai/insights'),
  insightsByType: (type) => api.get(`/ai/insights/${type}`),
  extractDocument: (data) => api.post('/ai/extract-document', data),
};

// ─── RMS (rate management) ───────────────────────────────────────────────────
export const rmsTariffsAPI = {
  getAll: (params) => api.get('/rms/tariffs', { params }),
  getById: (id) => api.get(`/rms/tariffs/${id}`),
  create: (data) => api.post('/rms/tariffs', data),
  update: (id, data) => api.put(`/rms/tariffs/${id}`, data),
  duplicate: (id) => api.post(`/rms/tariffs/${id}/duplicate`),
  addActivity: (id, data) => api.post(`/rms/tariffs/${id}/activity`, data),
  importRows: (rows) => api.post('/rms/tariffs/import', { rows }),
  delete: (id) => api.delete(`/rms/tariffs/${id}`),
};

// ─── Procurement ─────────────────────────────────────────────────────────────
const PO = '/procurement/purchase-orders';
export const purchaseOrdersAPI = {
  getAll: (params) => api.get(PO, { params }),
  getById: (id) => api.get(`${PO}/${id}`),
  create: (data) => api.post(PO, data),
  update: (id, data) => api.put(`${PO}/${id}`, data),
  delete: (id) => api.delete(`${PO}/${id}`),
  duplicate: (id) => api.post(`${PO}/${id}/duplicate`),
  setPriority: (id, priority) => api.post(`${PO}/${id}/priority`, { priority }),
  addActivity: (id, data) => api.post(`${PO}/${id}/activity`, data),
  sendForApproval: (id, data) => api.post(`${PO}/${id}/send-for-approval`, data || {}),
  approve: (id) => api.post(`${PO}/${id}/approve`),
  reject: (id, data) => api.post(`${PO}/${id}/reject`, data || {}),
  cancel: (id, data) => api.post(`${PO}/${id}/cancel`, data || {}),
  createVendorBill: (id) => api.post(`${PO}/${id}/vendor-bill`),
  getBills: (id) => api.get(`${PO}/${id}/bills`),
};

// ─── Accounting ──────────────────────────────────────────────────────────────
const MV = '/accounting/moves';
const PAY = '/accounting/payments';
const PF = '/accounting/pro-formas';
const PROD = '/accounting/products';
export const accountingAPI = {
  // Reports — the backend returns column definitions with the rows
  runReport: (id, params) => api.get(`/accounting/reports/${id}`, { params }),
  reportList: () => api.get('/accounting/reports'),

  // Configuration — one generic endpoint behind every Configuration leaf
  getConfig: (id, params) => api.get(`/accounting/config/${id}`, { params }),
  createConfig: (id, data) => api.post(`/accounting/config/${id}`, data),
  updateConfig: (id, recordId, data) => api.put(`/accounting/config/${id}/${recordId}`, data),
  deleteConfig: (id, recordId) => api.delete(`/accounting/config/${id}/${recordId}`),

  // Assets / deferred revenue / deferred expenses
  assets: (params) => api.get('/accounting/assets', { params }),
  asset: (id) => api.get(`/accounting/assets/${id}`),
  createAsset: (data, menu) => api.post('/accounting/assets', data, { params: { menu } }),
  updateAsset: (id, data) => api.put(`/accounting/assets/${id}`, data),
  deleteAsset: (id) => api.delete(`/accounting/assets/${id}`),
  assetAction: (id, action) => api.post(`/accounting/assets/${id}/${action}`),

  // Dashboard
  dashboard: () => api.get('/accounting/journals/dashboard'),
  journals: (params) => api.get('/accounting/journals', { params }),
  connectJournal: (id) => api.post(`/accounting/journals/${id}/connect`),
  reconcileJournal: (id) => api.post(`/accounting/journals/${id}/reconcile`),

  // Moves — invoices, credit notes, debit notes, bills, refunds, entries
  list: (params) => api.get(MV, { params }),
  getById: (id) => api.get(`${MV}/${id}`),
  create: (data, menu) => api.post(MV, data, { params: { menu } }),
  update: (id, data) => api.put(`${MV}/${id}`, data),
  delete: (id) => api.delete(`${MV}/${id}`),
  confirm: (id, data) => api.post(`${MV}/${id}/confirm`, data || {}),
  cancel: (id) => api.post(`${MV}/${id}/cancel`),
  resetToDraft: (id) => api.post(`${MV}/${id}/reset-to-draft`),
  pullCharges: (id, kind, refs) => api.post(`${MV}/${id}/pull-charges`, { kind, refs }),
  sources: (kind) => api.get(`${MV}/sources`, { params: { kind } }),
  facets: (menu) => api.get(`${MV}/facets`, { params: { menu } }),
  addActivity: (id, data) => api.post(`${MV}/${id}/activity`, data),

  // Payments — the same table backs the customer and vendor menus
  payments: (params) => api.get(PAY, { params }),
  payment: (id) => api.get(`${PAY}/${id}`),
  createPayment: (data, menu) => api.post(PAY, data, { params: { menu } }),
  updatePayment: (id, data) => api.put(`${PAY}/${id}`, data),
  deletePayment: (id) => api.delete(`${PAY}/${id}`),
  confirmPayment: (id) => api.post(`${PAY}/${id}/confirm`),
  cancelPayment: (id) => api.post(`${PAY}/${id}/cancel`),
  resetPayment: (id) => api.post(`${PAY}/${id}/reset-to-draft`),
  paymentFacets: (menu) => api.get(`${PAY}/facets`, { params: { menu } }),
  addPaymentActivity: (id, data) => api.post(`${PAY}/${id}/activity`, data),

  // Pro forma invoices
  proFormas: (params) => api.get(PF, { params }),
  proForma: (id) => api.get(`${PF}/${id}`),
  createProForma: (data) => api.post(PF, data),
  updateProForma: (id, data) => api.put(`${PF}/${id}`, data),
  deleteProForma: (id) => api.delete(`${PF}/${id}`),
  approveProForma: (id) => api.post(`${PF}/${id}/approve`),
  proFormaCreateInvoice: (id) => api.post(`${PF}/${id}/create-invoice`),
  cancelProForma: (id) => api.post(`${PF}/${id}/cancel`),
  resetProForma: (id) => api.post(`${PF}/${id}/reset-to-draft`),
  proFormaFacets: () => api.get(`${PF}/facets`),
  addProFormaActivity: (id, data) => api.post(`${PF}/${id}/activity`, data),

  // Products — the charge codes behind every invoice line
  products: (params) => api.get(PROD, { params }),
  product: (id) => api.get(`${PROD}/${id}`),
  createProduct: (data) => api.post(PROD, data),
  updateProduct: (id, data) => api.put(`${PROD}/${id}`, data),
  deleteProduct: (id) => api.delete(`${PROD}/${id}`),
  productLookup: (q) => api.get(`${PROD}/lookup`, { params: { q } }),
};

// ─── TMS ─────────────────────────────────────────────────────────────────────
// The model is system-written: read endpoints only, by design.
export const tmsAPI = {
  getAll: (params) => api.get('/tms/requests', { params }),
  getById: (id) => api.get(`/tms/requests/${id}`),
  getFacets: () => api.get('/tms/requests/facets'),
  resolveDocument: (id) => api.get(`/tms/requests/${id}/document`),
};

// ─── Access control ──────────────────────────────────────────────────────────
export const accessAPI = {
  me: () => api.get('/access/me'),
  groups: () => api.get('/access/groups'),
  matrix: () => api.get('/access/matrix'),
  updateRule: (id, data) => api.put(`/access/rules/${id}`, data),
  users: () => api.get('/access/users'),
  userGroups: (userId) => api.get(`/access/users/${userId}/groups`),
  // portalPartnerId: the contact a portal login stands for; undefined keeps it.
  setUserGroups: (userId, groupIds, portalPartnerId) => api.put(`/access/users/${userId}/groups`, { groupIds, portalPartnerId }),
  contacts: (text) => api.post('/odoo-dpw/call', { model: 'res.partner', method: 'name_search', args: [text], kwargs: { limit: 20 } }),
};

// ─── Freight Booking ─────────────────────────────────────────────────────────
const FB = '/freightbookings';
export const freightBookingsAPI = {
  getAll: (params) => api.get(FB, { params }),
  getById: (id) => api.get(`${FB}/${id}`),
  create: (data) => api.post(FB, data),
  update: (id, data) => api.put(`${FB}/${id}`, data),
  delete: (id) => api.delete(`${FB}/${id}`),
  getFacets: () => api.get(`${FB}/facets`),
  addActivity: (id, data) => api.post(`${FB}/${id}/activity`, data),
  // AIR
  directBook: (id) => api.post(`${FB}/${id}/direct-book`),
  bookNow: (id) => api.post(`${FB}/${id}/book-now`),
  checkStatus: (id) => api.post(`${FB}/${id}/check-status`),
  cancel: (id, data) => api.post(`${FB}/${id}/cancel`, data || {}),
  createHouseShipment: (id) => api.post(`${FB}/${id}/house-shipment`),
  createMasterShipment: (id) => api.post(`${FB}/${id}/master-shipment`),
  // SEA
  book: (id) => api.post(`${FB}/${id}/book`),
  checkStatusSea: (id) => api.post(`${FB}/${id}/check-status-sea`),
  updateBooking: (id, data) => api.post(`${FB}/${id}/update-booking`, data || {}),
  cancelSea: (id, data) => api.post(`${FB}/${id}/cancel-sea`, data || {}),
  amend: (id, data) => api.post(`${FB}/${id}/amend`, data || {}),
  // Rates
  searchFreight: (id) => api.post(`${FB}/${id}/search-freight`),
  selectFlight: (id, index) => api.post(`${FB}/${id}/select-flight`, { index }),
};

// ─── Calendar ────────────────────────────────────────────────────────────────
const CAL = '/calendar/events';
export const calendarAPI = {
  getRange: (from, to) => api.get(CAL, { params: { from, to } }),
  getAll: (params) => api.get(CAL, { params }),
  getById: (id) => api.get(`${CAL}/${id}`),
  create: (data) => api.post(CAL, data),
  update: (id, data) => api.put(`${CAL}/${id}`, data),
  delete: (id) => api.delete(`${CAL}/${id}`),
  reschedule: (id, data) => api.post(`${CAL}/${id}/reschedule`, data),
  duplicate: (id) => api.post(`${CAL}/${id}/duplicate`),
  sendInvitations: (id) => api.post(`${CAL}/${id}/invitations`),
  setAttendeeStatus: (id, data) => api.post(`${CAL}/${id}/attendee-status`, data),
  addActivity: (id, data) => api.post(`${CAL}/${id}/activity`, data),
  resolveDocument: (id) => api.get(`${CAL}/${id}/document`),
  getPicklists: () => api.get(`${CAL}/picklists`),
  getPeople: () => api.get(`${CAL}/people`),
  searchAttendees: (params) => api.get(`${CAL}/attendees/search`, { params }),
};

// ─── Departments (Administration) ────────────────────────────────────────────
export const departmentsAPI = {
  getAll: (params) => api.get('/departments/', { params }),
  getById: (id) => api.get(`/departments/${id}/`),
  create: (data) => api.post('/departments/', data),
  update: (id, data) => api.put(`/departments/${id}/`, data),
  delete: (id) => api.delete(`/departments/${id}/`),
};

// ─── Groups (Administration) ─────────────────────────────────────────────────
export const groupsAPI = {
  getAll: (params) => api.get('/groups/', { params }),
  getById: (id) => api.get(`/groups/${id}/`),
  create: (data) => api.post('/groups/', data),
  update: (id, data) => api.put(`/groups/${id}/`, data),
  delete: (id) => api.delete(`/groups/${id}/`),
};

// ─── Incoterms (Administration) ──────────────────────────────────────────────
export const incotermsAPI = {
  getAll: (params) => api.get('/incoterms/', { params }),
  getById: (id) => api.get(`/incoterms/${id}/`),
  create: (data) => api.post('/incoterms/', data),
  update: (id, data) => api.put(`/incoterms/${id}/`, data),
  delete: (id) => api.delete(`/incoterms/${id}/`),
};

// ─── Tariffs (Administration > Tariff: Sell/Buy) ──────────────────────────────
export const tariffsAPI = {
  getAll: (params) => api.get('/tariffs/', { params }),
  getById: (id) => api.get(`/tariffs/${id}/`),
  create: (data) => api.post('/tariffs/', data),
  update: (id, data) => api.put(`/tariffs/${id}/`, data),
  delete: (id) => api.delete(`/tariffs/${id}/`),
  removeAllCharges: (id) => api.post(`/tariffs/${id}/charges/remove-all`),
  uploadCharges: (id, charges) => api.post(`/tariffs/${id}/charges/upload`, { charges }),
};

// ─── CFS Tariff (Administration > CFS Tariff > Charges Tariff) ────────────────
export const cfsTariffsAPI = {
  getAll: (params) => api.get('/cfs-tariffs/', { params }),
  getById: (id) => api.get(`/cfs-tariffs/${id}/`),
  create: (data) => api.post('/cfs-tariffs/', data),
  update: (id, data) => api.put(`/cfs-tariffs/${id}/`, data),
  delete: (id) => api.delete(`/cfs-tariffs/${id}/`),
};

// ─── Rates ───────────────────────────────────────────────────────────────────
export const ratesAPI = {
  getAll: (params) => api.get('/rates/', { params }),
  getById: (id) => api.get(`/rates/${id}/`),
  create: (data) => api.post('/rates/', data),
  update: (id, data) => api.put(`/rates/${id}/`, data),
  delete: (id) => api.delete(`/rates/${id}/`),
  search: (params) => api.get('/rates/search/', { params }),
};

// ─── Carriers ────────────────────────────────────────────────────────────────
export const carriersAPI = {
  getAll: (params) => api.get('/carriers/', { params }),
  getById: (id) => api.get(`/carriers/${id}/`),
  create: (data) => api.post('/carriers/', data),
  update: (id, data) => api.put(`/carriers/${id}/`, data),
};

// ─── Ports ───────────────────────────────────────────────────────────────────
export const portsAPI = {
  getAll: (params) => api.get('/ports/', { params }),
  search: (query) => api.get('/ports/search/', { params: { q: query } }),
};

// ─── Tracking ────────────────────────────────────────────────────────────────
export const trackingAPI = {
  getByShipment: (shipmentId) => api.get(`/tracking/shipment/${shipmentId}`),
  addEvent: (shipmentId, data) => api.post(`/tracking/shipment/${shipmentId}`, data),
  getByTrackingNumber: (trackingNumber) => api.get(`/tracking/public/${trackingNumber}`),
  // CargoFlo clone jobs: booking, HBL or container number.
  getDpw: (ref) => api.get(`/odoo-dpw/track/${encodeURIComponent(ref)}`),
};

// ─── Schedules ───────────────────────────────────────────────────────────────
export const schedulesAPI = {
  getAll: (params) => api.get('/schedules/', { params }),
  getById: (id) => api.get(`/schedules/${id}/`),
  search: (params) => api.get('/schedules/search/', { params }),
};

// ─── Users ───────────────────────────────────────────────────────────────────
export const usersAPI = {
  getAll: (params) => api.get('/users/', { params }),
  getById: (id) => api.get(`/users/${id}/`),
  create: (data) => api.post('/users/', data),
  update: (id, data) => api.put(`/users/${id}/`, data),
  delete: (id) => api.delete(`/users/${id}/`),
  resetPassword: (id) => api.post(`/users/${id}/reset-password/`),
};

// ─── Reports ─────────────────────────────────────────────────────────────────
export const reportsAPI = {
  getShipmentStats: (params) => api.get('/reports/shipments/', { params }),
  getRevenueStats: (params) => api.get('/reports/revenue/', { params }),
  getQuotationStats: (params) => api.get('/reports/quotations/', { params }),
  getCustomerStats: (params) => api.get('/reports/customers/', { params }),
  getCarrierPerformance: (params) => api.get('/reports/carrier-performance/', { params }),
  getOperationsStats: (params) => api.get('/reports/operations/', { params }),
  getAgingReport: (params) => api.get('/reports/aging/', { params }),
};

// ─── Credit Notes ────────────────────────────────────────────────────────────
export const creditNotesAPI = {
  getAll: (params) => api.get('/creditnotes/', { params }),
  getById: (id) => api.get(`/creditnotes/${id}/`),
  create: (data) => api.post('/creditnotes/', data),
  update: (id, data) => api.put(`/creditnotes/${id}/`, data),
  post: (id) => api.post(`/creditnotes/${id}/post/`),
  cancel: (id) => api.post(`/creditnotes/${id}/cancel/`),
  delete: (id) => api.delete(`/creditnotes/${id}/`),
  getStats: () => api.get('/creditnotes/stats/'),
};

// ─── FF Jobs ──────────────────────────────────────────────────────────────────
export const ffJobsAPI = {
  getAll: (params) => api.get('/ffjobs/', { params }),
  getById: (id) => api.get(`/ffjobs/${id}/`),
  getUserJobs: (params) => api.get('/ffjobs/user/', { params }),
  create: (data) => api.post('/ffjobs/', data),
  update: (id, data) => api.put(`/ffjobs/${id}/`, data),
  updateStatus: (id, status) => api.patch(`/ffjobs/${id}/status/`, { status }),
  addTracking: (id, event) => api.post(`/ffjobs/${id}/tracking/`, event),
  getTracking: (id) => api.get(`/ffjobs/${id}/tracking/`),
  getStats: () => api.get('/ffjobs/stats/'),
  delete: (id) => api.delete(`/ffjobs/${id}/`),
};

// ─── Generic Master Data (Administration > Manage) ───────────────────────────
export const masterDataAPI = {
  getAll: (category, params) => api.get(`/master-data/${category}/`, { params }),
  create: (category, data) => api.post(`/master-data/${category}/`, data),
  update: (category, id, data) => api.put(`/master-data/${category}/${id}/`, data),
  delete: (category, id) => api.delete(`/master-data/${category}/${id}/`),
};

// ─── Master Shipments (Console) ──────────────────────────────────────────────
export const masterShipmentsAPI = {
  getAll: (params) => api.get('/master-shipments/', { params }),
  getById: (id) => api.get(`/master-shipments/${id}/`),
  create: (data) => api.post('/master-shipments/', data),
  update: (id, data) => api.put(`/master-shipments/${id}/`, data),
  updateStatus: (id, status, remarks) => api.patch(`/master-shipments/${id}/status/`, { status, remarks }),
  getStats: () => api.get('/master-shipments/stats/'),
  delete: (id) => api.delete(`/master-shipments/${id}/`),
  getHouses: (id) => api.get(`/master-shipments/${id}/houses/`),
  getAvailableHouses: (id, params) => api.get(`/master-shipments/${id}/available-houses/`, { params }),
  attachHouses: (id, houseIds) => api.post(`/master-shipments/${id}/attach-houses/`, { houseIds }),
};

// ─── CFS Receive Entry ────────────────────────────────────────────────────────
export const cfsReceiptsAPI = {
  getAll: (params) => api.get('/cfs-receipts/', { params }),
  getById: (id) => api.get(`/cfs-receipts/${id}/`),
  create: (data) => api.post('/cfs-receipts/', data),
  update: (id, data) => api.put(`/cfs-receipts/${id}/`, data),
  updateStatus: (id, status) => api.patch(`/cfs-receipts/${id}/status/`, { status }),
  delete: (id) => api.delete(`/cfs-receipts/${id}/`),
};

// ─── CFS Delivery Entry ───────────────────────────────────────────────────────
export const cfsDeliveriesAPI = {
  getAll: (params) => api.get('/cfs-deliveries/', { params }),
  getById: (id) => api.get(`/cfs-deliveries/${id}/`),
  create: (data) => api.post('/cfs-deliveries/', data),
  update: (id, data) => api.put(`/cfs-deliveries/${id}/`, data),
  updateStatus: (id, status) => api.patch(`/cfs-deliveries/${id}/status/`, { status }),
  delete: (id) => api.delete(`/cfs-deliveries/${id}/`),
};

// ─── Export Console Generation (Consolidations) ──────────────────────────────
export const consolidationsAPI = {
  getAll: (params) => api.get('/consolidations/', { params }),
  getById: (id) => api.get(`/consolidations/${id}/`),
  create: (data) => api.post('/consolidations/', data),
  update: (id, data) => api.put(`/consolidations/${id}/`, data),
  updateStatus: (id, status) => api.patch(`/consolidations/${id}/status/`, { status }),
  getStats: () => api.get('/consolidations/stats/'),
  delete: (id) => api.delete(`/consolidations/${id}/`),
};

// ─── Shipment Sharing ─────────────────────────────────────────────────────────
export const shipmentSharingsAPI = {
  getAll: (params) => api.get('/shipment-sharings/', { params }),
  getById: (id) => api.get(`/shipment-sharings/${id}/`),
  create: (data) => api.post('/shipment-sharings/', data),
  update: (id, data) => api.put(`/shipment-sharings/${id}/`, data),
  updateStatus: (id, status) => api.patch(`/shipment-sharings/${id}/status/`, { status }),
  convert: (id) => api.patch(`/shipment-sharings/${id}/convert/`),
  getStats: () => api.get('/shipment-sharings/stats/'),
  delete: (id) => api.delete(`/shipment-sharings/${id}/`),
};

// ─── OCR Documents ────────────────────────────────────────────────────────────
export const ocrDocumentsAPI = {
  getAll: (params) => api.get('/ocr-documents/', { params }),
  getById: (id) => api.get(`/ocr-documents/${id}/`),
  upload: (formData) => api.post('/ocr-documents/', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id, data) => api.put(`/ocr-documents/${id}/`, data),
  delete: (id) => api.delete(`/ocr-documents/${id}/`),
};

// ─── Container Numbers ────────────────────────────────────────────────────────
export const containerNumbersAPI = {
  getAll: (params) => api.get('/container-numbers/', { params }),
  create: (data) => api.post('/container-numbers/', data),
  bulkCreate: (containerNumbers) => api.post('/container-numbers/bulk/', { containerNumbers }),
  update: (id, data) => api.put(`/container-numbers/${id}/`, data),
  delete: (id) => api.delete(`/container-numbers/${id}/`),
};

// ─── Service Jobs ─────────────────────────────────────────────────────────────
export const serviceJobsAPI = {
  getAll: (params) => api.get('/servicejobs/', { params }),
  getById: (id) => api.get(`/servicejobs/${id}/`),
  getUserJobs: (params) => api.get('/servicejobs/user/', { params }),
  create: (data) => api.post('/servicejobs/', data),
  update: (id, data) => api.put(`/servicejobs/${id}/`, data),
  updateStatus: (id, status) => api.patch(`/servicejobs/${id}/status/`, { status }),
  getStats: () => api.get('/servicejobs/stats/'),
  delete: (id) => api.delete(`/servicejobs/${id}/`),
};

// ─── Events ───────────────────────────────────────────────────────────────────
export const eventsAPI = {
  getAll: (params) => api.get('/events/', { params }),
  getUpcoming: () => api.get('/events/upcoming/'),
  getPast: () => api.get('/events/past/'),
  getById: (id) => api.get(`/events/${id}/`),
  create: (data) => api.post('/events/', data),
  update: (id, data) => api.put(`/events/${id}/`, data),
  delete: (id) => api.delete(`/events/${id}/`),
};

// ─── Opportunities ────────────────────────────────────────────────────────────
export const opportunitiesAPI = {
  getAll: (params) => api.get('/opportunities/', { params }),
  getKanban: () => api.get('/opportunities/kanban/'),
  getById: (id) => api.get(`/opportunities/${id}/`),
  create: (data) => api.post('/opportunities/', data),
  update: (id, data) => api.put(`/opportunities/${id}/`, data),
  updateStage: (id, stage) => api.patch(`/opportunities/${id}/stage/`, { stage }),
  delete: (id) => api.delete(`/opportunities/${id}/`),
};

// (freightBookingsAPI lives with the other Freight Booking calls above.)

// ─── Vendor Bills ─────────────────────────────────────────────────────────────
export const vendorBillsAPI = {
  getAll: (params) => api.get('/vendorbills/', { params }),
  getById: (id) => api.get(`/vendorbills/${id}/`),
  create: (data) => api.post('/vendorbills/', data),
  update: (id, data) => api.put(`/vendorbills/${id}/`, data),
  delete: (id) => api.delete(`/vendorbills/${id}/`),
};

// ─── Liner Agency / NVOCC ─────────────────────────────────────────────────────
// One generic API over every resource in backend/src/agency/spec.js.
export const agencyAPI = {
  meta: () => api.get('/agency/meta'),
  lookup: (ref, params) => api.get(`/agency/lookup/${encodeURIComponent(ref)}`, { params }),
  list: (resource, params) => api.get(`/agency/${resource}`, { params }),
  get: (resource, id) => api.get(`/agency/${resource}/${id}`),
  create: (resource, data) => api.post(`/agency/${resource}`, data),
  update: (resource, id, data) => api.put(`/agency/${resource}/${id}`, data),
  remove: (resource, id) => api.delete(`/agency/${resource}/${id}`),
  action: (resource, id, action, data) => api.post(`/agency/${resource}/${id}/actions/${action}`, data || {}),
  bulk: (resource, action, ids, params) => api.post(`/agency/${resource}/bulk/${action}`, { ids, params }),
  importEdi: (data) => api.post('/agency/edi/import', data),
  principals: () => api.get('/agency/principals'),
};

// ─── Sales & CRM ──────────────────────────────────────────────────────────────
// Prospect → Lead → Opportunity → Quote → Shipment. `stages` serves both the
// lead and the opportunity pipelines; pass ?kind=lead|opportunity.
export const crmAPI = {
  dashboard: (params) => api.get('/crm/dashboard', { params }),

  stages: {
    getAll: (params) => api.get('/crm/stages', { params }),
    getById: (id) => api.get(`/crm/stages/${id}`),
    create: (data) => api.post('/crm/stages', data),
    update: (id, data) => api.put(`/crm/stages/${id}`, data),
    delete: (id) => api.delete(`/crm/stages/${id}`),
  },

  teams: {
    getAll: (params) => api.get('/crm/teams', { params }),
    getById: (id) => api.get(`/crm/teams/${id}`),
    getMembers: (id) => api.get(`/crm/teams/${id}/members`),
    create: (data) => api.post('/crm/teams', data),
    update: (id, data) => api.put(`/crm/teams/${id}`, data),
    delete: (id) => api.delete(`/crm/teams/${id}`),
  },

  quoteTemplates: {
    getAll: (params) => api.get('/crm/quote-templates', { params }),
    getById: (id) => api.get(`/crm/quote-templates/${id}`),
    create: (data) => api.post('/crm/quote-templates', data),
    update: (id, data) => api.put(`/crm/quote-templates/${id}`, data),
    delete: (id) => api.delete(`/crm/quote-templates/${id}`),
  },

  targets: {
    getAll: (params) => api.get('/crm/targets', { params }),
    getById: (id) => api.get(`/crm/targets/${id}`),
    create: (data) => api.post('/crm/targets', data),
    update: (id, data) => api.put(`/crm/targets/${id}`, data),
    delete: (id) => api.delete(`/crm/targets/${id}`),
    // Measures achievement from live shipments, quotes and charge lines.
    recompute: (id) => api.post(id ? `/crm/targets/${id}/recompute` : '/crm/targets/recompute'),
  },

  prospects: {
    getAll: (params) => api.get('/crm/prospects', { params }),
    getById: (id) => api.get(`/crm/prospects/${id}`),
    create: (data) => api.post('/crm/prospects', data),
    update: (id, data) => api.put(`/crm/prospects/${id}`, data),
    delete: (id) => api.delete(`/crm/prospects/${id}`),
    // Opens a real customer account and links the prospect to it.
    convert: (id, data) => api.post(`/crm/prospects/${id}/convert`, data),
  },

  leads: {
    getAll: (params) => api.get('/crm/leads', { params }),
    kanban: (params) => api.get('/crm/leads/kanban', { params }),
    getById: (id) => api.get(`/crm/leads/${id}`),
    create: (data) => api.post('/crm/leads', data),
    update: (id, data) => api.put(`/crm/leads/${id}`, data),
    delete: (id) => api.delete(`/crm/leads/${id}`),
    setStage: (id, data) => api.post(`/crm/leads/${id}/stage`, data),
    convert: (id, data) => api.post(`/crm/leads/${id}/convert`, data),
  },
};

// ─── Charge lines ─────────────────────────────────────────────────────────────
// One endpoint behind every charge grid: quote lines, house and master
// shipment cost/revenue charges, service job charges and pro forma lines.
// Filter with ?parentType=&parentId=&side=.
export const chargeLinesAPI = {
  getAll: (params) => api.get('/charge-lines', { params }),
  getById: (id) => api.get(`/charge-lines/${id}`),
  create: (data) => api.post('/charge-lines', data),
  update: (id, data) => api.put(`/charge-lines/${id}`, data),
  delete: (id) => api.delete(`/charge-lines/${id}`),
  // Reprices every basis-driven charge after a cargo change.
  recalculate: (data) => api.post('/charge-lines/recalculate', data),
  // The selling-to-operating handover: quote charges become cost + revenue.
  copyFromQuote: (data) => api.post('/charge-lines/copy-from-quote', data),
  costSheet: (params) => api.get('/charge-lines/cost-sheet', { params }),
};

// ─── Multimodal quote legs ────────────────────────────────────────────────────
export const quoteLegsAPI = {
  getAll: (quotationId) => api.get(`/quote-legs/quotation/${quotationId}`),
  routing: (quotationId) => api.get(`/quote-legs/quotation/${quotationId}/routing`),
  create: (quotationId, data) => api.post(`/quote-legs/quotation/${quotationId}`, data),
  // Turns an existing single-mode quote into leg 1 of a multimodal one.
  enable: (quotationId) => api.post(`/quote-legs/quotation/${quotationId}/enable`),
  reorder: (quotationId, legIds) => api.post(`/quote-legs/quotation/${quotationId}/reorder`, { legIds }),
  getById: (id) => api.get(`/quote-legs/${id}`),
  update: (id, data) => api.put(`/quote-legs/${id}`, data),
  delete: (id) => api.delete(`/quote-legs/${id}`),
  attachSchedule: (id, scheduleId) => api.post(`/quote-legs/${id}/schedule`, { scheduleId }),
  convertToShipment: (id, data) => api.post(`/quote-legs/${id}/convert`, data),
};

// ─── Vendor rate requests ─────────────────────────────────────────────────────
export const rateRequestsAPI = {
  getAll: (params) => api.get('/rate-requests', { params }),
  getById: (id) => api.get(`/rate-requests/${id}`),
  create: (data) => api.post('/rate-requests', data),
  update: (id, data) => api.put(`/rate-requests/${id}`, data),
  delete: (id) => api.delete(`/rate-requests/${id}`),
  // Side-by-side vendor comparison for one quotation.
  compare: (quotationId) => api.get('/rate-requests/compare', { params: { quotationId } }),
  send: (id) => api.post(`/rate-requests/${id}/send`),
  submitRates: (id, data) => api.post(`/rate-requests/${id}/submit-rates`, data),
  renegotiate: (id, data) => api.post(`/rate-requests/${id}/renegotiate`, data),
  resolveRenegotiation: (id, accept) => api.post(`/rate-requests/${id}/renegotiate/resolve`, { accept }),
  // Awards the vendor and writes their rates onto the quote as buy rates.
  select: (id, data) => api.post(`/rate-requests/${id}/select`, data),
  unselect: (id) => api.post(`/rate-requests/${id}/unselect`),
  cancel: (id, reason) => api.post(`/rate-requests/${id}/cancel`, { reason }),
  // A signed-in vendor's own overview.
  myRequests: (params) => api.get('/rate-requests/my-requests', { params }),
};

// ─── Vendor portal (token authenticated, no login) ────────────────────────────
// A vendor opens their request from an emailed link. The token is the
// credential, so these calls carry no bearer header and the payload never
// includes our sell rates, margin or customer.
// Token pages of the event logistics ERP (onboarding form, vendor bill upload).
export const publicPageAPI = {
  get: (page, token) => api.get(`/odoo-dpw/public/${page}/${encodeURIComponent(token)}`),
  submit: (page, token, data) => api.post(`/odoo-dpw/public/${page}/${encodeURIComponent(token)}`, data),
};

// A customer's or vendor's own documents after signing in.
export const portalAPI = {
  get: () => api.get('/odoo-dpw/portal'),
  answerQuote: (id, data) => api.post(`/odoo-dpw/portal/quote/${id}`, data),
  shipment: (id) => api.get(`/odoo-dpw/portal/shipment/${id}`),
  emissions: () => api.get('/odoo-dpw/portal/emissions'),
  document: (kind, id, doc) => api.get(`/odoo-dpw/portal/document/${kind}/${id}/${doc}`),
};

export const vendorPortalAPI = {
  get: (token) => api.get(`/rate-requests/portal/${token}`),
  submit: (token, data) => api.post(`/rate-requests/portal/${token}/submit`, data),
  decline: (token, reason) => api.post(`/rate-requests/portal/${token}/decline`, { reason }),
};

// ─── Post-dated cheques ───────────────────────────────────────────────────────
export const pdcAPI = {
  getAll: (params) => api.get('/accounting/pdc', { params }),
  getById: (id) => api.get(`/accounting/pdc/${id}`),
  create: (data) => api.post('/accounting/pdc', data),
  update: (id, data) => api.put(`/accounting/pdc/${id}`, data),
  delete: (id) => api.delete(`/accounting/pdc/${id}`),
  maturity: (params) => api.get('/accounting/pdc/maturity', { params }),
  deposit: (id, data) => api.post(`/accounting/pdc/${id}/deposit`, data),
  // The only transition that posts a payment.
  clear: (id, data) => api.post(`/accounting/pdc/${id}/clear`, data),
  bounce: (id, data) => api.post(`/accounting/pdc/${id}/bounce`, data),
  markReturned: (id, data) => api.post(`/accounting/pdc/${id}/return`, data),
  reopen: (id, data) => api.post(`/accounting/pdc/${id}/reopen`, data),
};

// ─── Notifications ───────────────────────────────────────────────────────────
export const notificationsAPI = {
  getAll: (params) => api.get('/notifications/', { params }),
  markRead: (id) => api.patch(`/notifications/${id}/read`),
  markAllRead: () => api.patch('/notifications/mark-all-read'),
  getUnreadCount: () => api.get('/notifications/unread-count/'),
};

export default api;
