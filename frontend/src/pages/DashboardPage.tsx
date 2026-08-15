import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <div className="page">
      <h1>Welcome, {user.name}</h1>
      <p className="muted">
        AI-powered document generation platform. Generate, review and approve documents.
      </p>
      <div className="cards">
        <div className="card">
          <h3>Role</h3>
          <p>{user.role}</p>
        </div>
        <div className="card">
          <h3>Organization</h3>
          <p>{user.org_name ?? "—"}</p>
        </div>
        <div className="card">
          <h3>Email</h3>
          <p>{user.email}</p>
        </div>
      </div>
      <div className="actions">
        <Link to="/document-types" className="btn btn-primary">
          Browse Document Types
        </Link>
      </div>
    </div>
  );
}
