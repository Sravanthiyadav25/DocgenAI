import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getAnalytics } from "../api/analytics";
import { apiErrorMessage } from "../api/client";
import { Clock, FileText, RotateCcw, Users } from "../components/icons";
import { useToast } from "../components/Toast";
import { EmptyState, SkeletonRowList } from "../components/ui/Primitives";
import StatCard from "../components/ui/StatCard";
import type { AnalyticsData } from "../types";
import { CATEGORY_LABELS, categoryIcon, statusMeta } from "../utils/documents";

function maxCount(values: number[]): number {
  return values.length > 0 ? Math.max(1, ...values) : 1;
}

export default function AnalyticsPage() {
  const toast = useToast();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getAnalytics());
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const monthMax = maxCount((data?.documents_per_month ?? []).map((item) => item.count));
  const typeMax = maxCount((data?.documents_by_type ?? []).map((item) => item.count));
  const categoryMax = maxCount(
    (data?.documents_by_category ?? []).map((item) => item.count),
  );
  const statusTotal = data
    ? data.documents_by_status.draft +
      data.documents_by_status.submitted +
      data.documents_by_status.approved
    : 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Analytics</h1>
          <p className="muted">Platform-wide document activity at a glance.</p>
        </div>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      {loading ? (
        <>
          <div className="stat-grid">
            {[0, 1, 2, 3].map((key) => (
              <StatCard
                key={key}
                label="Loading"
                value={0}
                icon={FileText}
                loading
              />
            ))}
          </div>
          <div className="analytics-grid">
            <section className="card analytics-card analytics-card-wide">
              <SkeletonRowList count={4} />
            </section>
            <section className="card analytics-card">
              <SkeletonRowList count={4} />
            </section>
            <section className="card analytics-card">
              <SkeletonRowList count={4} />
            </section>
          </div>
        </>
      ) : error ? (
        <EmptyState
          icon={FileText}
          title="Could not load analytics"
          message={error}
          action={
            <button type="button" className="btn" onClick={load}>
              Try again
            </button>
          }
        />
      ) : !data ? null : (
        <>
          <div className="stat-grid">
            <StatCard
              label="Total users"
              value={data.totals.users}
              icon={Users}
              tone="primary"
              hint="all accounts"
            />
            <StatCard
              label="Documents"
              value={data.totals.documents}
              icon={FileText}
              tone="info"
              hint="all time"
            />
            <StatCard
              label="Versions"
              value={data.totals.versions}
              icon={RotateCcw}
              tone="neutral"
              hint={`${data.average_versions_per_document} per document`}
            />
            <StatCard
              label="Avg approval"
              value={data.average_approval_hours ?? 0}
              icon={Clock}
              tone="warn"
              animated={false}
              hint={
                data.average_approval_hours === null
                  ? "no approvals yet"
                  : "hours to approve"
              }
            />
          </div>

          {data.totals.documents === 0 ? (
            <EmptyState
              icon={FileText}
              title="No document activity yet"
              message="Once documents are generated, charts and breakdowns will appear here."
              action={
                <Link to="/document-types" className="btn btn-primary">
                  Browse document types
                </Link>
              }
            />
          ) : (
            <div className="analytics-grid">
              <section className="card analytics-card analytics-card-wide">
                <div className="panel-head">
                  <h2 className="panel-title">Documents per month</h2>
                  <span className="muted">Last 6 months</span>
                </div>
                <div className="bar-chart" role="img" aria-label="Documents created per month over the last six months">
                  {data.documents_per_month.map((item) => {
                    const height =
                      item.count === 0
                        ? 2
                        : Math.max(10, Math.round((item.count / monthMax) * 100));
                    return (
                      <div className="bar-col" key={item.month} title={`${item.month}: ${item.count}`}>
                        <span className="bar-value">{item.count}</span>
                        <div className="bar-track">
                          <span className="bar-fill" style={{ height: `${height}%` }} />
                        </div>
                        <span className="bar-label">{item.month.slice(2)}</span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="card analytics-card">
                <div className="panel-head">
                  <h2 className="panel-title">Top document types</h2>
                  <span className="muted">Top 8</span>
                </div>
                {data.documents_by_type.length === 0 ? (
                  <p className="muted">No document types in use.</p>
                ) : (
                  <ul className="breakdown-list">
                    {data.documents_by_type.map((item) => {
                      const category = item.category ?? "custom";
                      const Icon = categoryIcon(category);
                      return (
                        <li className="breakdown-row" key={item.name}>
                          <span className={`cat-icon cat-${category}`} aria-hidden="true">
                            <Icon size={14} />
                          </span>
                          <span className="breakdown-name">{item.name}</span>
                          <span className="breakdown-track">
                            <span
                              className={`breakdown-fill cat-${category}`}
                              style={{ width: `${(item.count / typeMax) * 100}%` }}
                            />
                          </span>
                          <span className="breakdown-count">{item.count}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="card analytics-card">
                <div className="panel-head">
                  <h2 className="panel-title">Status breakdown</h2>
                  <span className="muted">{statusTotal} documents</span>
                </div>
                <ul className="breakdown-list">
                  {(["draft", "submitted", "approved"] as const).map((key) => {
                    const meta = statusMeta(key);
                    const count = data.documents_by_status[key];
                    const width = statusTotal ? (count / statusTotal) * 100 : 0;
                    return (
                      <li className="breakdown-row" key={key}>
                        <span className={`badge badge-status ${meta.className}`}>
                          {meta.label}
                        </span>
                        <span className="breakdown-track">
                          <span
                            className={`status-fill ${meta.className}`}
                            style={{ width: `${width}%` }}
                          />
                        </span>
                        <span className="breakdown-count">{count}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="card analytics-card analytics-card-wide">
                <div className="panel-head">
                  <h2 className="panel-title">Documents by category</h2>
                  <span className="muted">All categories</span>
                </div>
                <ul className="category-chips">
                  {data.documents_by_category.map((item) => {
                    const Icon = categoryIcon(item.category);
                    return (
                      <li
                        className={`category-chip cat-${item.category}`}
                        key={item.category}
                        title={`${item.count} ${CATEGORY_LABELS[item.category]} document${item.count === 1 ? "" : "s"}`}
                      >
                        <Icon size={16} />
                        <span>{CATEGORY_LABELS[item.category]}</span>
                        <strong>{item.count}</strong>
                        <span className="category-chip-bar" aria-hidden="true">
                          <span
                            style={{ width: `${(item.count / categoryMax) * 100}%` }}
                          />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
