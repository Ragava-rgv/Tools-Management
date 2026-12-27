import { NavLink, Route, Routes } from "react-router";
import { LoginForm, useLogout, useMe } from "@tr/ui";
import { ToastHost } from "./hooks";
import { Overview, Payments, Plans, SettingsPage, Shops } from "./pages";

const ICON: Record<string, string> = {
  "/": '<path d="M3 11l9-8 9 8v9H3z"/>',
  "/shops": '<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-6h4v6"/>',
  "/payments": '<path d="M3 6h18v12H3zM3 10h18M7 15h3"/>',
  "/plans": '<path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3"/>',
  "/settings": '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
};
const TABS: [string, string][] = [["/", "Overview"], ["/shops", "Shops"], ["/payments", "Payments"], ["/plans", "Plans"], ["/settings", "Settings"]];

export function App() {
  const me = useMe();
  const logout = useLogout();
  if (me.isLoading) return <p style={{ padding: 40 }}>Opening…</p>;
  if (me.isError) return <p style={{ padding: 40 }} className="err">Could not reach the server. Is it running?</p>;
  if (!me.data) return <LoginForm title="Owner panel" ownerMode />;
  if (me.data.role !== "owner")
    return (
      <div className="auth">
        <h1>Owner panel</h1>
        <p className="card">This panel is only for the product owner. Shop staff use the rental app.</p>
        <button className="soft" onClick={logout}>Log out</button>
      </div>
    );
  return (
    <ToastHost>
      <div id="app">
        <nav>
          <b>Owner panel</b>
          {TABS.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"} aria-current={undefined} className={({ isActive }) => (isActive ? "navb on" : "navb")}>
              <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON[to]! }} />
              {label}
            </NavLink>
          ))}
        </nav>
        <main>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/shops" element={<Shops />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/plans" element={<Plans />} />
            <Route path="/settings" element={<SettingsPage onLogout={logout} />} />
            <Route path="*" element={<Overview />} />
          </Routes>
        </main>
      </div>
    </ToastHost>
  );
}
