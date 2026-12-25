import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, FileText, Receipt, CreditCard, Briefcase, Wrench,
  Ship, TrendingUp, Anchor, DollarSign, Building, Users,
  Truck, MapPin, BarChart2, Settings, UserCog, Activity,
  FileCheck, Building2, ShoppingCart, CalendarDays, Shield, Landmark,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { usePermissions } from '../context/PermissionContext';

const userNavigation = [
  { label: 'Dashboard', href: '/user/dashboard', icon: LayoutDashboard },
  { label: 'Quotation', href: '/user/quotations', icon: FileText },
  { label: 'Invoices', href: '/user/invoices', icon: Receipt },
  { label: 'Credit Note', href: '/user/credit-notes', icon: CreditCard },
  { label: 'FF Jobs', href: '/user/ff-jobs', icon: Briefcase },
  { label: 'Service Jobs', href: '/user/service-jobs', icon: Wrench },
];

const adminNavigation = [
  { section: 'DASHBOARD' },
  { label: 'Activity Dashboard', href: '/admin/dashboard', icon: Activity },

  { label: 'Administration', href: '/admin/administration', icon: Building2 },

  { section: 'SALES & CRM' },
  // The funnel ahead of the quote: Prospect -> Lead -> Opportunity -> Quote.
  // Rate Requests, Targets and the configuration lists are in this module's
  // own submenu rather than repeated here.
  { label: 'Sales & CRM', href: '/admin/crm', icon: TrendingUp },

  { section: 'OPERATIONS' },
  { label: 'Operations', href: '/admin/house-shipments', icon: Ship },
  { label: 'Freight Booking', href: '/admin/freight-bookings', icon: Anchor },
  // NVOCC / liner agency: pre-booking, sea export/import jobs, manifests,
  // container tracking, EDI, maintenance & repair.
  { label: 'Liner Agency', href: '/admin/agency', icon: Ship },
  // Exact clone of the CargoFlo Agency instance, rendered from its views.
  { label: 'Agency ERP', href: '/admin/agency-erp', icon: Anchor },
  // Exact clone of the CargoFlo Event Logistics.
  { label: 'Event Logistics ERP', href: '/admin/cargoflo-erp', icon: Ship },

  { section: 'TMS' },
  { label: 'TMS Requests', href: '/admin/tms', icon: Truck },

  { section: 'CALENDAR' },
  { label: 'Calendar', href: '/admin/calendar', icon: CalendarDays },

  { section: 'PROCUREMENT' },
  { label: 'Purchase', href: '/admin/procurement/purchase-orders', icon: ShoppingCart },

  { section: 'ACCOUNTING' },
  { label: 'Accounting', href: '/admin/accounting', icon: Landmark },
  { label: 'Invoices', href: '/admin/invoices', icon: Receipt },
  { label: 'Credit Notes', href: '/admin/credit-notes', icon: CreditCard },
  { label: 'Vendor Bills', href: '/admin/vendor-bills', icon: FileCheck },
  { label: 'Payments', href: '/admin/payments', icon: DollarSign },

  { section: 'ORGANIZATIONS' },
  { label: 'Organizations', href: '/admin/organizations', icon: Building },
  { label: 'Customers', href: '/admin/customers', icon: Users },

  { section: 'RATE MANAGEMENT' },
  { label: 'RMS', href: '/admin/rms/tariffs', icon: DollarSign },
  { label: 'Rate Management', href: '/admin/rates', icon: DollarSign },

  { section: 'ADMINISTRATION' },
  { label: 'ETL', href: '/admin/etl', icon: FileCheck },
  { label: 'Carriers', href: '/admin/carriers', icon: Truck },
  { label: 'Ports', href: '/admin/ports', icon: MapPin },
  { label: 'Reports', href: '/admin/reports', icon: BarChart2 },
  { label: 'Users', href: '/admin/users', icon: UserCog },
  { label: 'Access Rights', href: '/admin/access-rights', icon: Shield },
  { label: 'Settings', href: '/admin/settings', icon: Settings },
];

// Section names read as words; short acronyms stay as they are.
const sectionLabel = (s) => s.split(' ').map((w) => (['TMS', 'CRM', '&'].includes(w) ? w : w[0] + w.slice(1).toLowerCase())).join(' ');

const Sidebar = () => {
  const { user, isAdmin } = useAuth();
  const { sidebarCollapsed, toggleSidebar } = useApp();
  const location = useLocation();

  const { groups = [], portal, loading, can } = usePermissions();

  // Portal logins see their documents, job roles the ERP, other staff both the
  // ERP and the pages they had.
  const staffNavigation = [
    { label: 'Event Logistics ERP', href: '/admin/cargoflo-erp', icon: Ship },
    ...(can('app.settings', 'write') ? [{ label: 'Users', href: '/admin/users', icon: UserCog }, { label: 'Access Rights', href: '/admin/access-rights', icon: Shield }] : []),
  ];
  const roleOnly = groups.some((g) => String(g.fullName || g).startsWith('Role / '));
  const nav = isAdmin() ? adminNavigation
    : loading ? []
      : portal ? [{ label: 'My Documents', href: '/user/portal', icon: FileText }]
        : groups.length ? [...staffNavigation, ...(roleOnly ? [] : userNavigation)] : userNavigation;

  return (
    <aside
      className={`bg-background h-full flex flex-col overflow-hidden transition-[width] duration-300 ${sidebarCollapsed ? 'w-16' : 'w-60 max-md:fixed max-md:z-50 max-md:shadow-xl'}`}
    >
      {/* Logo */}
      <div className={`flex items-center gap-3 px-4 h-14 flex-shrink-0 ${sidebarCollapsed ? 'justify-center' : ''}`}>
        <div className="w-8 h-8 bg-primary-600 rounded-lg shadow-sm flex items-center justify-center flex-shrink-0">
          <Ship className="w-5 h-5 text-white" />
        </div>
        {!sidebarCollapsed && (
          <div>
            <h1 className="text-slate-900 font-extrabold text-[17px] tracking-tight leading-none">CargoFlo</h1>
            <p className="text-slate-500 text-[11px] mt-0.5">Freight ERP</p>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        {nav.map((item, idx) => {
          if (item.section) {
            if (sidebarCollapsed) {
              return <div key={idx} className="my-2 mx-2 border-t border-slate-300" />;
            }
            return (
              <div key={idx} className="px-3 pt-4 pb-1">
                <p className="text-[12px] font-semibold text-slate-500">
                  {sectionLabel(item.section)}
                </p>
              </div>
            );
          }

          const Icon = item.icon;
          const OPERATIONS_PATHS = [
            '/admin/house-shipments', '/admin/master-shipments', '/admin/cfs-receipts',
            '/admin/cfs-deliveries', '/admin/consolidations', '/admin/shipment-sharings',
            '/admin/ocr-documents', '/admin/container-numbers', '/admin/service-jobs',
            '/admin/quotations', '/admin/opportunities', '/admin/reports',
          ];
          const isActive =
            item.label === 'Operations'
              ? OPERATIONS_PATHS.some((p) => location.pathname.startsWith(p))
              : location.pathname === item.href ||
                (item.href !== '/admin/dashboard' &&
                  item.href !== '/user/dashboard' &&
                  !item.href.includes('/dashboard/') &&
                  location.pathname.startsWith(`${item.href}/`));

          return (
            <NavLink
              key={item.href}
              to={item.href}
              onClick={() => { if (!sidebarCollapsed && window.innerWidth < 768) toggleSidebar(); }}
              title={sidebarCollapsed ? item.label : undefined}
              className={`flex items-center gap-3 px-3 py-[7px] rounded-lg transition-colors text-[13.5px]
                ${isActive
                  ? 'bg-white text-slate-900 font-semibold shadow-sm'
                  : 'text-slate-600 font-medium hover:bg-slate-200 hover:text-slate-900'
                }
                ${sidebarCollapsed ? 'justify-center' : ''}`}
            >
              <Icon size={16} className={`flex-shrink-0 ${isActive ? 'text-signal' : ''}`} />
              {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* User info at bottom */}
      {!sidebarCollapsed ? (
        <div className="p-3 border-t border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
              {(user?.name || user?.email || 'U')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-slate-900 text-xs font-semibold truncate">
                {user?.name || user?.email}
              </p>
              <p className="text-slate-500 text-xs truncate">{user?.email}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-3 border-t border-slate-200 flex justify-center">
          <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white text-xs font-bold">
            {(user?.name || user?.email || 'U')[0].toUpperCase()}
          </div>
        </div>
      )}
    </aside>
  );
};

export default Sidebar;
