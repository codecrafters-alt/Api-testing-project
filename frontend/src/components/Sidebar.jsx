import { NavLink } from "react-router-dom";

export default function Sidebar() {
  return (
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand">Reliability Sentinel</div>
      <nav>
        <ul>
          <li>
            <NavLink to="/" end>
              Overview
            </NavLink>
          </li>
          <li>
            <NavLink to="/apis">APIs</NavLink>
          </li>
          <li>
            <NavLink to="/incidents">Incidents</NavLink>
          </li>
          <li>
            <NavLink to="/telemetry">Telemetry</NavLink>
          </li>
          <li>
            <NavLink to="/alerts">Alerts</NavLink>
          </li>
          <li>
            <NavLink to="/reports">Reports</NavLink>
          </li>
          <li>
            <NavLink to="/settings">Settings</NavLink>
          </li>
        </ul>
      </nav>
    </aside>
  );
}
