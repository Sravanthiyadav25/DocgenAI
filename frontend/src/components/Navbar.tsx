import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useDismissable } from "../hooks/useDismissable";
import { useUserLogo } from "../hooks/useUserLogo";
import { useTheme } from "../theme/ThemeContext";
import { LogOut, Menu, Moon, Settings, Sun, X } from "./icons";
import { useToast } from "./Toast";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/document-types", label: "Document Types", end: false },
  { to: "/documents/custom", label: "Custom Document", end: false },
  { to: "/documents", label: "My Documents", end: false },
  { to: "/scan", label: "Document Scanner", end: false },
] as const;

function initials(name?: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function Navbar() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const logoUrl = useUserLogo(user?.letterhead_logo_url);

  const [drawerOpen, setDrawerOpen] = useState(false);

  function isItemActive(to: string): boolean {
    const path = location.pathname;
    if (to === "/documents/custom") return path === to;
    if (to === "/documents") {
      return (
        path === to ||
        (path.startsWith("/documents/") && !path.startsWith("/documents/custom"))
      );
    }
    if (to === "/") return path === "/";
    return path.startsWith(to);
  }

  const navItems =

    user?.role === "admin"
      ? [
          ...NAV_ITEMS,
          { to: "/admin/review-queue", label: "Review Queue", end: false },
          { to: "/admin/analytics", label: "Analytics", end: false },
        ]
      : [...NAV_ITEMS];
  const {
    ref: menuRef,
    open: menuOpen,
    setOpen: setMenuOpen,
    toggle: toggleMenu,
  } = useDismissable<HTMLDivElement>();

  useEffect(() => {
    setDrawerOpen(false);
    setMenuOpen(false);
  }, [location.pathname, setMenuOpen]);

  useEffect(() => {
    document.body.style.overflow = drawerOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  function handleLogout() {
    setDrawerOpen(false);
    logout();
    toast.success("You have been logged out.");
    navigate("/login", { replace: true });
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <NavLink to="/" className="brand" aria-label="DocuMind AI home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
              <path
                d="M6 4.5h7.5L18 9v10.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-14a1 1 0 0 1 1-1z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
              <path
                d="M13.2 4.6V9H18M8.5 13h7M8.5 16.4h4.5"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="brand-text">DocuMind AI</span>
        </NavLink>

        <nav className="nav" aria-label="Primary">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              aria-current={isItemActive(item.to) ? "page" : false}
              className={`nav-link${isItemActive(item.to) ? " is-active" : ""}`}
            >
              {() => (
                <>
                  {isItemActive(item.to) && (

                    <motion.span
                      layoutId="nav-active-indicator"
                      className="nav-indicator"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  )}
                  <span className="nav-link-label">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ opacity: 0, rotate: -35, scale: 0.7 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 35, scale: 0.7 }}
                transition={{ duration: 0.18 }}
                className="icon-btn-glyph"
              >
                {theme === "dark" ? <Sun /> : <Moon />}
              </motion.span>
            </AnimatePresence>
          </button>

          <div className="user-menu" ref={menuRef}>
            <button
              type="button"
              className="avatar-btn"
              onClick={toggleMenu}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Account menu"
            >
              <span
                className={`avatar${logoUrl ? " avatar-logo" : ""}`}
                aria-hidden="true"
              >
                {logoUrl ? <img src={logoUrl} alt="" /> : initials(user?.name)}
              </span>
            </button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  className="user-dropdown"
                  role="menu"
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                >
                  <div className="user-dropdown-head">
                    <div className="user-dropdown-identity">
                      {logoUrl ? (
                        <img
                          className="user-dropdown-logo"
                          src={logoUrl}
                          alt=""
                        />
                      ) : (
                        <span className="avatar" aria-hidden="true">
                          {initials(user?.name)}
                        </span>
                      )}
                      <div className="user-dropdown-meta">
                        <p className="user-dropdown-name">
                          {user?.name ?? "Signed in"}
                        </p>
                        <p className="user-dropdown-email">{user?.email}</p>
                        {user?.org_name && (
                          <p className="user-dropdown-org">{user.org_name}</p>
                        )}
                        <span className="badge">{user?.role}</span>
                      </div>
                    </div>
                  </div>
                  <div className="user-dropdown-sep" />
                  <button
                    type="button"
                    className="user-dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate("/settings");
                    }}
                  >
                    <Settings size={16} />
                    Branding settings
                  </button>
                  <button
                    type="button"
                    className="user-dropdown-item user-dropdown-danger"
                    role="menuitem"
                    onClick={handleLogout}
                  >
                    <LogOut size={16} />
                    Log out
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            className="icon-btn hamburger"
            onClick={() => setDrawerOpen((open) => !open)}
            aria-label={drawerOpen ? "Close menu" : "Open menu"}
            aria-expanded={drawerOpen}
          >
            {drawerOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div
              className="drawer-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setDrawerOpen(false)}
            />
            <motion.aside
              className="drawer"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              aria-label="Mobile navigation"
            >
              <div className="drawer-head">
                <span className="drawer-title">Menu</span>
                <button
                  type="button"
                  className="drawer-close"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
              <nav className="drawer-nav">
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    aria-current={isItemActive(item.to) ? "page" : false}
                    className={`drawer-link${isItemActive(item.to) ? " is-active" : ""}`}
                  >
                    {item.label}
                  </NavLink>
                ))}
                <NavLink
                  to="/settings"
                  className={({ isActive }) =>
                    `drawer-link${isActive ? " is-active" : ""}`
                  }
                >
                  Branding settings
                </NavLink>
              </nav>
              <div className="drawer-foot">
                {logoUrl && (
                  <img className="drawer-user-logo" src={logoUrl} alt="" />
                )}
                <p className="drawer-user-name">{user?.name}</p>
                <p className="drawer-user-email">{user?.email}</p>
                {user?.org_name && (
                  <p className="drawer-user-org">{user.org_name}</p>
                )}
                <span className="badge">{user?.role}</span>
                <button
                  type="button"
                  className="btn btn-block drawer-logout"
                  onClick={handleLogout}
                >
                  Log out
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </header>
  );
}
