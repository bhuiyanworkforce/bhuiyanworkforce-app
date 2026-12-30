import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import {
  LayoutDashboard, FileText, Stamp, Users,
  Wallet, LogOut, Menu, X, UserCircle,
  Settings, BarChart2, TrendingDown, Building2,
  CreditCard, DollarSign, RotateCcw,
  ClipboardList, Briefcase, Shield, Globe, Handshake, Target, Hourglass, PiggyBank, Trash2, PhoneCall
} from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import NotificationBell from '../components/NotificationBell';
import GlobalSearch from '../components/GlobalSearch';
import { APP_BOOKS_LABEL } from '../lib/constants';

const NAV = [
  { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'core' },
  { to: 'passports', label: 'Passports', icon: Stamp, group: 'core' },
  { to: 'visa', label: 'Visa', icon: FileText, group: 'core' },
  { to: 'candidates', label: 'Candidates', icon: Users, group: 'core' },
  { to: 'stuck', label: 'Stuck', icon: Hourglass, group: 'core' },
  { to: 'follow-ups', label: 'Follow-ups', icon: PhoneCall, group: 'core' },
  { to: 'job-match', label: 'Job Matching', icon: Target, group: 'core' },
  { to: 'job-categories', label: 'Job Categories', icon: Briefcase, group: 'core' },
  { to: 'checklists', label: 'Checklists', icon: ClipboardList, group: 'core' },
  { to: 'sub-agents', label: 'Sub Agents', icon: UserCircle, group: 'core' },
  // Owner-only: international intermediary partners and direct employers.
  // Hidden from managers/assistants/sub-agents here in the UI, and enforced
  // for real by RLS (auth.is_owner()) on the agents/employers tables —
  // this nav filter is a convenience, not the security boundary.
  { to: 'agents', label: 'Agents', icon: Globe, group: 'core', ownerOnly: true },
  { to: 'employers', label: 'Employers', icon: Handshake, group: 'core' },
  { to: 'employer-leads', label: 'Employer Leads', icon: Target, group: 'core' },
  { to: 'employees', label: 'Employees', icon: Briefcase, group: 'core', ownerOnly: true },
  { to: 'users', label: 'Users', icon: Shield, group: 'core', ownerOnly: true },
  { to: 'accounts', label: 'Accounts', icon: Wallet, group: 'finance' },
  { to: 'expenses', label: 'Expenses', icon: TrendingDown, group: 'finance' },
  { to: 'vendors', label: 'Vendors', icon: Building2, group: 'finance' },
  { to: 'receipts', label: 'Receipts', icon: ClipboardList, group: 'finance', ownerOnly: true },
  { to: 'payroll', label: 'Payroll', icon: CreditCard, group: 'finance', ownerOnly: true },
  { to: 'cheques', label: 'Cheques', icon: DollarSign, group: 'finance' },
  { to: 'refunds', label: 'Refunds', icon: RotateCcw, group: 'finance' },
  { to: 'profit', label: 'Profit', icon: PiggyBank, group: 'finance', ownerOnly: true },
  { to: 'reports', label: 'Reports', icon: BarChart2, group: 'analytics', ownerOnly: true },
  { to: 'audit-log', label: 'Audit Log', icon: ClipboardList, group: 'analytics', ownerOnly: true },
  { to: 'recycle-bin', label: 'Recycle Bin', icon: Trash2, group: 'analytics', ownerOnly: true },
];

const BOTTOM_NAV = [
  { to: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { to: 'passports', label: 'Passports', icon: Stamp },
  { to: 'candidates', label: 'Candidates', icon: Users },
  { to: 'visa', label: 'Visa', icon: FileText },
  { to: 'accounts', label: 'Accounts', icon: Wallet },
];

const navClass = (isActive) => `
  flex items-center gap-4 px-4 py-3.5 rounded-xl text-sm font-medium transition-colors border
  ${isActive
    ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/50'
    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border-transparent'
  }
`;

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

export default function AppLayout() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const isOwner     = profile?.role === 'owner'
  const isAgent     = profile?.role === 'agent'
  const isAssistant = profile?.role === 'assistant'
  const isRestricted = isAgent || isAssistant

  const menuPanelRef = useRef(null);

  // Sub Agent: their own Candidates only — nothing else (enforced by the database too)
  const ownerCoreNav    = NAV.filter(n => n.group === 'core')
  const managerCoreNav  = NAV.filter(n => n.group === 'core' && !n.ownerOnly)
  const agentNav        = NAV.filter(n => n.to === 'candidates')
  const assistantNav    = NAV.filter(n => ['dashboard', 'candidates', 'passports', 'visa', 'stuck', 'follow-ups', 'job-match', 'job-matching'].includes(n.to))
  const agentBottom     = BOTTOM_NAV.filter(n => n.to === 'candidates')
  const assistantBottom = BOTTOM_NAV.filter(n => ['dashboard', 'candidates', 'passports', 'visa'].includes(n.to))

  // Sub agents can only use Candidates (and their own profile): send them there
  // if they land anywhere else (e.g. the default /dashboard after login).
  useEffect(() => {
    if (!isAgent) return
    const p = location.pathname
    if (!p.startsWith('/candidates') && !p.startsWith('/profile')) {
      navigate('/candidates', { replace: true })
    }
  }, [isAgent, location.pathname, navigate])

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const closeMenu = () => setMenuOpen(false);

  const hamburgerRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;

    const panel = menuPanelRef.current;
    if (!panel) return;

    const getFocusable = () =>
      Array.from(panel.querySelectorAll(FOCUSABLE)).filter(
        el => !el.closest('[aria-hidden="true"]') && el.offsetParent !== null
      );

    const focusable = getFocusable();
    focusable[0]?.focus();

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        closeMenu();
        hamburgerRef.current?.focus();
        return;
      }

      if (e.key !== 'Tab') return;

      const els = getFocusable();
      if (els.length === 0) return;

      const first = els[0];
      const last  = els[els.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  const coreNav = isAgent ? agentNav : isAssistant ? assistantNav : isOwner ? ownerCoreNav : managerCoreNav

  return (
    <div className="min-h-screen bg-[#05030A] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[#08050F] border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="text-white font-bold text-xl">{APP_BOOKS_LABEL}</div>
        </div>

        <div className="flex items-center gap-3">
          <GlobalSearch />
          <NotificationBell />
          <button
            ref={hamburgerRef}
            onClick={() => setMenuOpen(!menuOpen)}
            className="text-slate-400 hover:text-slate-200 p-1.5"
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {/* Mobile Menu Overlay */}
      <div
        role="dialog"
        id="mobile-nav"
        aria-modal="true"
        aria-label="Navigation menu"
        className={`fixed inset-0 z-50 bg-black/80 transition-all ${menuOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={closeMenu}
      >
        <div
          ref={menuPanelRef}
          className="fixed inset-y-0 right-0 w-64 bg-[#08050F] border-l border-slate-800 p-5 overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          role="presentation"
        >
          <div className="flex justify-between items-center mb-8">
            <div className="text-white font-bold text-2xl">{APP_BOOKS_LABEL}</div>
            <button onClick={closeMenu} aria-label="Close menu">
              <X size={24} className="text-slate-400" />
            </button>
          </div>

          {/* User Profile */}
          <div className="mb-8">
            <div className="flex items-center gap-3">
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt="Avatar"
                  className="w-10 h-10 rounded-full object-cover border border-slate-700"
                />
              ) : (
                <UserCircle size={40} className="text-slate-500" aria-hidden="true" />
              )}
              <div>
                <p className="font-semibold text-white">{profile?.full_name}</p>
                <p className="text-xs text-slate-500 capitalize">{profile?.role}</p>
              </div>
            </div>
          </div>

          {/* Core Navigation */}
          <div className="mb-8">
            <div className="text-[10px] font-bold text-slate-600 uppercase tracking-widest px-4 mb-2">Core</div>
            <nav className="flex flex-col gap-1">
              {coreNav.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={closeMenu}
                  className={({ isActive }) => navClass(isActive)}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Finance & Analytics — hidden for agents and assistants */}
          {!isRestricted && (
            <>
              <div className="mb-8">
                <div className="text-[10px] font-bold text-slate-600 uppercase tracking-widest px-4 mb-2">Finance</div>
                <nav className="flex flex-col gap-1">
                  {NAV.filter(n => n.group === 'finance' && (isOwner || !n.ownerOnly)).map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      onClick={closeMenu}
                      className={({ isActive }) => navClass(isActive)}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </NavLink>
                  ))}
                </nav>
              </div>

              <div className="mb-8">
                <div className="text-[10px] font-bold text-slate-600 uppercase tracking-widest px-4 mb-2">Analytics</div>
                <nav className="flex flex-col gap-1">
                  {NAV.filter(n => n.group === 'analytics' && (isOwner || !n.ownerOnly)).map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      onClick={closeMenu}
                      className={({ isActive }) => navClass(isActive)}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </NavLink>
                  ))}
                </nav>
              </div>
            </>
          )}

          {/* Bottom Actions */}
          <div className="pt-6 border-t border-slate-800">
            <NavLink
              to="/profile"
              onClick={closeMenu}
              className="flex items-center gap-3 px-4 py-3 text-slate-400 hover:text-white rounded-xl"
            >
              <Settings size={18} />
              Profile &amp; Settings
            </NavLink>

            <button
              onClick={handleSignOut}
              className="w-full flex items-center gap-3 px-4 py-3 text-red-400 hover:bg-red-500/10 rounded-xl mt-2"
            >
              <LogOut size={18} />
              Sign Out
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 px-4 py-6 max-w-7xl mx-auto w-full pb-24">
        <Outlet />
      </main>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-[#08050F] border-t border-slate-800 px-2 py-2">
        <div className="flex justify-around">
          {(isAgent ? agentBottom : isAssistant ? assistantBottom : BOTTOM_NAV).map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `
                flex flex-col items-center gap-1 py-1 px-3 rounded-lg transition-colors text-xs
                ${isActive ? 'text-indigo-400' : 'text-slate-500'}
              `}
            >
              <Icon size={20} />
              <span className="font-medium">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
