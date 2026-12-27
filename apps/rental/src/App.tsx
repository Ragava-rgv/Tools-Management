import { NavLink, Route, Routes } from "react-router";
import { LoginForm, SetupForm, useLogout, useMe } from "@tr/ui";
import { clearDeviceData, useOnline } from "./hooks";
import { CustomersPage, Home, ToolsPage } from "./pages";

const ICON: Record<string, string> = {
  "/": '<path d="M3 11l9-8 9 8v9H3z"/>',
  "/tools": '<path d="M3 8h18v12H3zM8 8V4h8v4M3 13h18"/>',
  "/customers": '<circle cx="12" cy="8" r="4"/><path d="M4 21q0-7 8-7t8 7"/>',
  out: '<path d="M14 4H4v16h10M9 12h12M17 8l4 4-4 4"/>',
};

function Shell() {
  const me = useMe().data!;
  const rawLogout = useLogout();
  const online = useOnline();
  const admin = me.role === "admin";
  const logout = async () => { clearDeviceData(); await rawLogout(); }; // nothing of the shop stays on the device
  const tabs: [string, string][] = [["/", admin ? "Dashboard" : "Home"], ["/tools", admin ? "Inventory" : "Tools"], ["/customers", "Customers"]];
  return (
    <div id="app" className="rental">
      <nav>
        <b>Tool rental</b>
        {tabs.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "navb on" : "navb")}>
            <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON[to]! }} />{label}
          </NavLink>
        ))}
        <button className="navb end" style={{ background: "none", border: 0, marginTop: "auto" }} onClick={logout}>
          <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON.out! }} />Log out
        </button>
      </nav>
      <main>
        {!online && <p className="offline" role="status">No internet. You are seeing the last loaded data. You can’t save changes until it is back.</p>}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/customers" element={<CustomersPage />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const me = useMe();
  return (
    <Routes>
      <Route path="/setup" element={<SetupForm title="Set your password" />} />
      <Route
        path="*"
        element={
          me.isLoading ? <p style={{ padding: 40 }}>Opening…</p>
          : me.isError ? <p style={{ padding: 40 }} className="err">Could not reach the server. Is it running?</p>
          : me.data?.role === "owner" ? <p className="auth card">The owner uses the Owner panel, not this app.</p>
          : me.data ? <Shell />
          : <LoginForm title="Tool rental app" />
        }
      />
    </Routes>
  );
}
