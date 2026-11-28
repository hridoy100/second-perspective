import type { ReactNode } from "react";
import { isConfigured } from "../lib/supabase";
import Progress from "./Progress";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="app">
      <header className="site-header">
        <span className="brand">🌱 Second Perspective</span>
        <span className="tag">Research prototype</span>
      </header>
      {!isConfigured && (
        <div className="banner">Preview mode: Supabase isn't configured, so responses are mocked and nothing is saved.</div>
      )}
      <main className="container">
        <Progress />
        {children}
      </main>
      <footer className="site-footer">
        This is a university research prototype for reflection. It is not therapy and cannot help in an emergency.
        If you are in crisis, call or text <strong>988</strong> (US) or your local emergency number.
      </footer>
    </div>
  );
}
