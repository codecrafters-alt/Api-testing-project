import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import LiveAlert from "../components/LiveAlert";
import { MonitorDataProvider } from "../context/MonitorDataProvider";
import "../styles/global.css";

export default function MainLayout() {
  return (
    <MonitorDataProvider>
      <div className="app-shell">
        <Sidebar />
        <div className="main-column">
          <Topbar />
          <main className="content">
            <Outlet />
          </main>
          <LiveAlert />
        </div>
      </div>
    </MonitorDataProvider>
  );
}
