import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Welcome from "./pages/Welcome";
import Write from "./pages/Write";
import Result from "./pages/Result";
import Usability from "./pages/Usability";
import Compare from "./pages/Compare";
import Diary from "./pages/Diary";
import Done from "./pages/Done";
import Analysis from "./pages/Analysis";
import Videos from "./pages/Videos";
import { SHOW_DIARY } from "./lib/features";

// HashRouter: GitHub Pages has no server-side routing, so URLs look like /#/write.
export default function App() {
  return (
    <HashRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Welcome />} />
          <Route path="/write" element={<Write />} />
          <Route path="/result" element={<Result />} />
          <Route path="/usability" element={<Usability />} />
          <Route path="/compare" element={<Compare />} />
          {SHOW_DIARY && <Route path="/diary" element={<Diary />} />}
          <Route path="/done" element={<Done />} />
          <Route path="/analysis" element={<Analysis />} />
          <Route path="/videos" element={<Videos />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </HashRouter>
  );
}
