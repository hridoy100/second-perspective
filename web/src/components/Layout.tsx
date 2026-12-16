import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { localPreview } from "../lib/api";
import { getAccess } from "../lib/studyAccess";
import StudySettings from "./StudySettings";
import { DataHandling } from "./DataHandling";
import { getParticipant, getResearcherMode, resetSession, setResearcherMode } from "../lib/session";
import Progress from "./Progress";
import ResearcherDrawer from "./ResearcherDrawer";
import { SHOW_RESEARCHER_PANEL } from "../lib/features";

export default function Layout({ children }: { children: ReactNode }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const nav = useNavigate();
  // The panel is hidden unless the flag is on or the address asks for it (?researcher=1, kept until the page reloads).
  const [researcherAllowed, setResearcherAllowed] = useState(() => SHOW_RESEARCHER_PANEL || params.get("researcher") === "1");
  const [researcherOpen, setResearcherOpen] = useState<boolean>(() => {
    return params.get("researcher") === "1" || (SHOW_RESEARCHER_PANEL && getResearcherMode());
  });
  const [confirmRestart, setConfirmRestart] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const access = getAccess();
  const participant = getParticipant();
  const hasSession = !!participant && (localPreview || access?.id === participant.id);

  useEffect(() => {
    if (!access || pathname === "/") return;
    const timer = window.setTimeout(() => nav("/", { replace: true }), Math.max(0, access.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [access?.expiresAt, pathname, nav]);

  useEffect(() => {
    setConfirmRestart(false);
    // Each step starts at the top. Without this the window keeps the previous page's scroll position, so a result
    // opened from the bottom of the long writing page would land on the videos.
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    if (params.get("researcher") === "1") {
      setResearcherAllowed(true);
      setResearcherMode(true);
      setResearcherOpen(true);
    }
  }, [params]);

  function toggleResearcher() {
    const next = !researcherOpen;
    setResearcherOpen(next);
    setResearcherMode(next);
  }

  function handleRestart() {
    resetSession();
    setSettingsOpen(false);
    setConfirmRestart(false);
    nav("/");
  }

  return (
    <div className="app">
      <header className="site-header">
        <div className="header-inner">
          <div className="header-left">
            <span className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22c4-4 6-8 6-13a6 6 0 0 0-12 0c0 5 2 9 6 13Z" />
                <path d="M12 10v12" />
              </svg>
            </span>
            <div>
              <span className="brand">Second Perspective</span>
              <span className="brand-sub">HCI Research Study</span>
            </div>
          </div>
          <div className="header-actions">
            <button type="button" className={dataOpen ? "header-btn active" : "header-btn"}
              aria-expanded={dataOpen} aria-controls="data-panel" onClick={() => setDataOpen(!dataOpen)}>
              Data Collection Disclosure
            </button>
            {(hasSession || pathname === "/") && (
              <button type="button" className={settingsOpen ? "header-btn active" : "header-btn"}
                aria-expanded={settingsOpen} aria-controls="model-settings" onClick={() => setSettingsOpen(!settingsOpen)}>
                Settings
              </button>
            )}
            {hasSession && (
              <button
                type="button"
                className={confirmRestart ? "header-btn active" : "header-btn"}
                onClick={() => setConfirmRestart((c) => !c)}
                aria-expanded={confirmRestart}
              >
                Restart session
              </button>
            )}
            {hasSession && researcherAllowed && <button
              type="button"
              className={researcherOpen ? "header-btn active" : "header-btn"}
              onClick={toggleResearcher}
              aria-expanded={researcherOpen}
              title="Toggle researcher interview probes, telemetry, and notes"
            >
              Researcher panel
            </button>}
          </div>
        </div>
      </header>

      {settingsOpen && (hasSession || pathname === "/") && (
        <StudySettings key={hasSession ? participant!.id : "new"} access={access} participant={hasSession ? participant : null} />
      )}

      {dataOpen && (
        <div className="data-panel" id="data-panel">
          <div className="data-panel-inner">
            <div className="row between">
              <h2>Data Collection Disclosure</h2>
              <button type="button" className="secondary btn-sm" onClick={() => setDataOpen(false)}>Close</button>
            </div>
            <DataHandling />
          </div>
        </div>
      )}

      {hasSession && confirmRestart && (
        <div className="restart-bar" role="alert">
          <div className="restart-bar-inner">
            <span>Restart this session and return to the start page? Unsaved progress in this tab will be cleared.</span>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="danger btn-sm" onClick={handleRestart}>
                Yes, restart
              </button>
              <button type="button" className="secondary btn-sm" onClick={() => setConfirmRestart(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {localPreview && (
        <div className="banner">
          <strong>Preview mode:</strong> Supabase is not configured — responses are simulated locally and not saved to a remote database.
        </div>
      )}

      {hasSession && researcherAllowed && <ResearcherDrawer open={researcherOpen} onClose={toggleResearcher} />}

      {pathname === "/analysis" || pathname === "/videos" ? (
        // Researcher page: no participant session needed (the admin token guards the data), no study sidebar.
        <div className="workspace workspace-full">
          <main className="main-content">{children}</main>
        </div>
      ) : (
        <div className="workspace">
          <aside className="sidebar" aria-label="Study navigation and information">
            <Progress />
          </aside>

          <main className="main-content">{pathname !== "/" && !hasSession ? <Navigate to="/" replace /> : children}</main>
        </div>
      )}
    </div>
  );
}
