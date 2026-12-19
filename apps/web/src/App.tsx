import { NavLink, Route, Routes } from "react-router-dom";

import { ApiError } from "./api/client";
import { useAuth, useUser } from "./auth";
import { DevSwitcher } from "./DevSwitcher";
import { NAV, ROLE_LABEL } from "./nav";

function Message({ title, children }: { title: string; children: string }) {
  return (
    <main className="center">
      <h1>{title}</h1>
      <p>{children}</p>
    </main>
  );
}

function Placeholder({ title }: { title: string }) {
  return (
    <section>
      <h2>{title}</h2>
      <p className="muted">この画面は、これから作ります。</p>
    </section>
  );
}

function Shell() {
  const user = useUser();
  const items = NAV[user.role];
  return (
    <>
      <header className="header">
        <strong>juku-scheduler</strong>
        <span className="who">
          {user.name}（{ROLE_LABEL[user.role]}）
        </span>
      </header>
      <nav className="nav" aria-label="メニュー">
        {items.map((item) => (
          <NavLink key={item.to} to={item.to} end>
            {item.label}
          </NavLink>
        ))}
      </nav>
      <main className="content">
        <Routes>
          {items.map(({ to, label, page: Page }) => (
            <Route key={to} path={to} element={Page ? <Page /> : <Placeholder title={label} />} />
          ))}
          <Route path="*" element={<Placeholder title="ページが見つかりません" />} />
        </Routes>
      </main>
    </>
  );
}

export function App() {
  const auth = useAuth();
  let body;
  if (auth.status === "loading") {
    body = <p className="center muted">読み込み中…</p>;
  } else if (auth.status === "error") {
    const status = auth.error instanceof ApiError ? auth.error.status : 0;
    if (status === 401) {
      body = (
        <Message title="ログインが必要です">
          ページを再読み込みして、ログインしてください。
        </Message>
      );
    } else if (status === 403) {
      body = (
        <Message title="このアカウントは使えません">
          登録されていないか、無効になっています。塾の管理者に連絡してください。
        </Message>
      );
    } else {
      body = (
        <Message title="接続できませんでした">
          しばらくしてから、もう一度開いてください。
        </Message>
      );
    }
  } else {
    body = <Shell />;
  }
  return (
    <>
      {body}
      <DevSwitcher />
    </>
  );
}
