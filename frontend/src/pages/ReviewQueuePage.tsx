import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiErrorMessage } from "../api/client";
import { approveDocument, getReviewQueue, rejectDocument } from "../api/documents";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { Check, Clock, Eye, Inbox, Search, X } from "../components/icons";
import { Modal, SearchInput } from "../components/ui/Controls";
import { EmptyState, SkeletonRowList } from "../components/ui/Primitives";
import type { ReviewQueueItem } from "../types";
import { formatRelative } from "../utils/date";
import { statusMeta } from "../utils/documents";

export default function ReviewQueuePage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const isAdmin = user?.role === "admin";

  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [approveTarget, setApproveTarget] = useState<ReviewQueueItem | null>(null);
  const [approveRemarks, setApproveRemarks] = useState("");
  const [approveError, setApproveError] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ReviewQueueItem | null>(null);
  const [rejectRemarks, setRejectRemarks] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setItems(await getReviewQueue());
    } catch (err) {
      const message = apiErrorMessage(err);
      setItems([]);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(term) ||
        (item.document_type_name ?? "").toLowerCase().includes(term) ||
        (item.owner_name ?? "").toLowerCase().includes(term) ||
        (item.owner_email ?? "").toLowerCase().includes(term),
    );
  }, [items, search]);

  function openApprove(item: ReviewQueueItem) {
    setApproveTarget(item);
    setApproveRemarks("");
    setApproveError(null);
  }

  async function handleApprove() {
    if (!approveTarget || busyId) return;
    const target = approveTarget;
    setBusyId(target.id);
    try {
      await approveDocument(target.id, approveRemarks);
      setItems((prev) => prev.filter((item) => item.id !== target.id));
      setApproveTarget(null);
      setApproveRemarks("");
      setApproveError(null);
      toast.success(`Approved "${target.title}".`);
    } catch (err) {
      const message = apiErrorMessage(err);
      setApproveError(message);
      toast.error(message);
    } finally {
      setBusyId(null);
    }
  }

  function openReject(item: ReviewQueueItem) {
    setRejectTarget(item);
    setRejectRemarks("");
    setRejectError(null);
  }

  async function handleReject() {
    if (!rejectTarget || busyId) return;
    const remarks = rejectRemarks.trim();
    if (!remarks) {
      setRejectError("Please explain what needs to change.");
      return;
    }
    const target = rejectTarget;
    setBusyId(target.id);
    try {
      await rejectDocument(target.id, remarks);
      setItems((prev) => prev.filter((item) => item.id !== target.id));
      setRejectTarget(null);
      toast.success(`Rejected "${target.title}" and returned it to the owner.`);
    } catch (err) {
      const message = apiErrorMessage(err);
      setRejectError(message);
      toast.error(message);
    } finally {
      setBusyId(null);
    }
  }

  if (!isAdmin) {
    return (
      <div className="page">
        <div className="alert alert-error">
          Only admins can access the review queue.
        </div>
        <Link to="/" className="btn">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Review Queue</h1>
          <p className="muted">Submitted documents awaiting your approval.</p>
        </div>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>

      {!loading && !error && items.length > 0 && (
        <div className="filter-bar">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by title, owner or type..."
            label="Search review queue"
          />
          <p className="result-count">
            {visible.length} of {items.length} awaiting review
          </p>
        </div>
      )}

      {loading ? (
        <SkeletonRowList count={6} />
      ) : error ? (
        <EmptyState
          icon={Inbox}
          title="Could not load the review queue"
          message={error}
          action={
            <button type="button" className="btn" onClick={load}>
              Try again
            </button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Check}
          title="All caught up"
          message="No documents are waiting for review right now."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching documents"
          message="Try a different search term."
          action={
            <button type="button" className="btn" onClick={() => setSearch("")}>
              Clear search
            </button>
          }
        />
      ) : (
        <div className="doc-rows">
          {visible.map((item) => {
            const meta = statusMeta(item.status);
            return (
              <article className="doc-row queue-row" key={item.id}>
                <span className="doc-row-icon" aria-hidden="true">
                  <Clock size={17} />
                </span>
                <div className="doc-row-main">
                  <Link to={`/documents/${item.id}`} className="doc-row-title">
                    {item.title}
                  </Link>
                  <span className="doc-row-meta">
                    {item.document_type_name ?? "Unknown type"} &middot;{" "}
                    {item.owner_name ?? item.owner_email ?? "Unknown owner"}
                  </span>
                </div>
                <span className={`badge badge-status ${meta.className}`}>
                  {meta.label}
                </span>
                <span className="doc-row-date">
                  {item.submitted_at
                    ? `Submitted ${formatRelative(item.submitted_at)}`
                    : formatRelative(item.created_at)}
                </span>
                <div className="queue-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => navigate(`/documents/${item.id}`)}
                  >
                    <Eye size={15} />
                    View
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => openApprove(item)}
                    disabled={busyId === item.id}
                  >
                    <Check size={15} />
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => openReject(item)}
                    disabled={busyId === item.id}
                  >
                    <X size={15} />
                    Reject
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={!!approveTarget}
        title="Approve document"
        message={
          approveTarget
            ? `Approve "${approveTarget.title}"? The owner will see it as approved and it becomes read-only.`
            : undefined
        }
        onClose={() => setApproveTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => setApproveTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleApprove}
              disabled={!!busyId}
            >
              {busyId ? "Approving..." : "Approve"}
            </button>
          </>
        }
      >
        <label className="field">
          <span>Approval notes (optional)</span>
          <textarea
            rows={4}
            maxLength={2000}
            value={approveRemarks}
            onChange={(event) => {
              setApproveRemarks(event.target.value);
              setApproveError(null);
            }}
            placeholder="Add any context for the approval history..."
          />
        </label>
        {approveError && <div className="alert alert-error">{approveError}</div>}
        <p className="field-hint">{approveRemarks.trim().length}/2000 characters</p>
      </Modal>

      <Modal
        open={!!rejectTarget}
        title="Reject document"
        message={
          rejectTarget
            ? `Return "${rejectTarget.title}" to its owner with feedback.`
            : undefined
        }
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => setRejectTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleReject}
              disabled={!rejectRemarks.trim() || !!busyId}
            >
              {busyId ? "Rejecting..." : "Reject"}
            </button>
          </>
        }
      >
        <label className="field">
          <span>Feedback for the owner</span>
          <textarea
            rows={4}
            maxLength={2000}
            value={rejectRemarks}
            onChange={(e) => {
              setRejectRemarks(e.target.value);
              setRejectError(null);
            }}
            placeholder="Explain what needs to change before this can be approved..."
          />
        </label>
        {rejectError && <div className="alert alert-error">{rejectError}</div>}
        <p className="field-hint">{rejectRemarks.trim().length}/2000 characters</p>
      </Modal>
    </div>
  );
}
