import { Route, Routes } from "react-router";
import { LoginForm, SetupForm, useLogout, useMe } from "@tr/ui";

function Home() {
  const me = useMe().data!;
  const logout = useLogout();
  return (
    <div className="auth">
      <h1>Hello,<br />{me.name}</h1>
      <div className="card" style={{ display: "grid", gap: 8 }}>
        <p>You are logged in as <b>{me.role === "admin" ? "shop admin" : me.role === "user" ? "shop user" : "owner"}</b>.</p>
        <p className="sub">Tools, customers and rentals are built in the next phases.</p>
      </div>
      <button className="soft" onClick={logout}>Log out</button>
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
          : me.data ? <Home />
          : <LoginForm title="Tool rental app" />
        }
      />
    </Routes>
  );
}
