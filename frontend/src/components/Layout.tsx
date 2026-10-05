import { Outlet } from "react-router-dom";
import Navbar from "./Navbar";
import PageTransition from "./PageTransition";

export default function Layout() {
  return (
    <div className="layout">
      <Navbar />
      <main className="content">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </main>
    </div>
  );
}